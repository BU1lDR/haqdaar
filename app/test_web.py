"""The page's files and the headers every answer carries."""
import asyncio
from pathlib import Path

import pytest
from fastapi import APIRouter, FastAPI
from fastapi.responses import HTMLResponse
from fastapi.testclient import TestClient

from app import main, web
from app.main import create_app
from contract.fixtures import FIXTURES

HINDI = "\u0928\u092e\u0938\u094d\u0924\u0947"  # a Hindi greeting, in escapes: this file stays ASCII
JSON = {"content-type": "application/json"}
ALL_ON = {variable: "1" for variable in main.SWITCHES.values()}

SITE = {  # relative path -> content: the page, the other files a folder can hold, and the extras' folders
    "index.html": "<!doctype html><title>x</title>",
    "privacy.html": "<!doctype html><title>privacy</title>",
    "app.js": "export const hello = '" + HINDI + "';",
    "style.css": "body { color: #123; }",
    "icon.svg": "<svg xmlns='http://www.w3.org/2000/svg'/>",
    "notes.txt": "not a page file",
    "app.js.map": "{}",
    "data.json": "{}",
    "view.test.mjs": "not a page file",
    ".hidden.js": "x",
    "noextension": "x",
    "demo.html": "x",
    "extras/whatif/what-if-panel.js": "export {};",
    "extras/whatif/what-if-panel.css": "x { y: z }",
    "extras/whatif/demo.js": "x",
    "extras/voice/voice-input.js": "export {};",
    "extras/stray.js": "x",
    "extras/unknown_extra/a.js": "x",
    "demos.js": "export const demos = 1;",  # starts like the demo pages' name but is not one
    "a" * 64 + ".js": "export const longest = 1;",  # the longest name that is served ...
    "a" * 65 + ".js": "x",  # ... and one letter more, which is on disk and still not served
    ".js": "x",  # no name at all before the extension
}


@pytest.fixture
def site(tmp_path):
    root = tmp_path / "static"
    for name, content in SITE.items():
        (root / name).parent.mkdir(parents=True, exist_ok=True)
        (root / name).write_bytes(content.encode())
    (root / "dir.js").mkdir()  # a folder with the name of a page file
    (tmp_path / "secret.js").write_text("SECRET-OUTSIDE")  # next to the folder, with an extension that is served
    return root


def client(site, environ=None, **kw):
    return TestClient(create_app(static_dir=site, environ=environ or {}, **kw))


def raw_get(app, path):
    """GET with the path exactly as given: an HTTP client tidies `..` away before it sends anything."""
    sent = []

    async def receive():
        return {"type": "http.request", "body": b"", "more_body": False}

    async def send(message):
        sent.append(message)

    scope = {"type": "http", "asgi": {"version": "3.0"}, "http_version": "1.1", "method": "GET", "scheme": "http",
             "path": path, "raw_path": path.encode(), "query_string": b"", "root_path": "", "headers": [],
             "client": ("127.0.0.1", 1), "server": ("testserver", 80)}
    asyncio.run(app(scope, receive, send))
    return sent[0]["status"], b"".join(m.get("body", b"") for m in sent[1:])


# --- the files ---------------------------------------------------------------------------------------------------------

def test_the_page_is_the_index_file_and_the_browser_must_check_it_each_time(site):
    r = client(site).get("/")
    assert (r.status_code, r.content) == (200, SITE["index.html"].encode())
    assert r.headers["content-type"] == "text/html; charset=utf-8"
    assert r.headers["cache-control"] == "no-cache"


def test_the_privacy_page_is_its_own_file_at_its_own_address_whatever_language_it_is_asked_for_in(site):
    for path in ("/privacy", "/privacy?lang=hi", "/privacy?lang=xx"):  # the language is the page's own to read: the server sends the same file
        r = client(site).get(path)
        assert (r.status_code, r.content) == (200, SITE["privacy.html"].encode()), path
        assert r.headers["content-type"] == "text/html; charset=utf-8"
        assert r.headers["cache-control"] == "no-cache"


def test_the_real_privacy_page_is_a_shell_that_loads_its_own_script_and_says_what_it_needs():
    c = TestClient(create_app(environ={}))
    page = c.get("/privacy")
    assert page.status_code == 200
    for needle in ('<html lang="en">', "<title>Privacy and terms - Claim Navigator</title>", 'src="/static/privacy.js"', 'href="/static/style.css"',
                   '<main id="main" tabindex="-1" aria-busy="true">', "<noscript>"):
        assert needle in page.text, needle
    assert c.get("/static/privacy.js").status_code == 200


@pytest.mark.parametrize("name, type_", [
    ("index.html", "text/html; charset=utf-8"), ("app.js", "text/javascript; charset=utf-8"),
    ("style.css", "text/css; charset=utf-8"), ("icon.svg", "image/svg+xml"),
    ("demos.js", "text/javascript; charset=utf-8"), ("a" * 64 + ".js", "text/javascript; charset=utf-8")])
def test_a_file_is_served_as_it_is_with_the_type_its_extension_names_whatever_the_machine_thinks(site, name, type_):
    r = client(site).get(f"/static/{name}")
    assert (r.status_code, r.content) == (200, SITE[name].encode())
    assert r.headers["content-type"] == type_
    assert r.headers["cache-control"] == "no-cache"


def test_hindi_text_in_a_file_arrives_as_utf8(site):
    r = client(site).get("/static/app.js")
    assert HINDI in r.content.decode("utf-8") and HINDI in r.text


@pytest.mark.parametrize("name", [
    "notes.txt", "app.js.map", "data.json", "view.test.mjs", ".hidden.js", "noextension",  # not a kind of file the page uses
    "dir.js", "APP.js", "App.js", "extras/WHATIF/what-if-panel.js",  # a folder; a name only a case-blind disk would find
    "demo.html", "extras/whatif/demo.js",  # the extras' demo pages need their own demo server
    "extras/stray.js", "extras/unknown_extra/a.js",  # not inside the folder of an extra there is a switch for
    "missing.js", "", "extras", "extras/whatif", "extras/whatif/",  # nothing there, or not a file
    "a" * 65 + ".js", ".js"])  # a name one letter too long; no name at all (both are on disk)
def test_only_the_files_the_page_uses_are_served(site, name):
    r = client(site, ALL_ON).get(f"/static/{name}")
    assert (r.status_code, r.json()["error"]) == (404, "not_found")


def test_the_folder_itself_has_no_address(site):
    r = client(site).get("/static")
    assert (r.status_code, r.json()["error"]) == (404, "not_found")


@pytest.mark.parametrize("path", [
    "/static/../secret.js", "/static/extras/../../secret.js", "/static/..\\secret.js", "/static//secret.js",
    "/static/./app.js", "/static/app.js/", "/static/app.js%00.txt", "/static/app.js\x00.txt"])
def test_no_path_reaches_a_file_the_table_does_not_list(site, path):
    status, body = raw_get(create_app(static_dir=site, environ=ALL_ON), path)
    assert status == 404 and b"SECRET-OUTSIDE" not in body and b"export" not in body


@pytest.mark.parametrize("path", [
    "/.env", "/.env.example", "/.git/config", "/.git/HEAD", "/.gitignore",  # settings and history: these are on disk, in the folder the tests run from
    "/requirements.txt", "/README.md", "/pytest.ini", "/app/main.py", "/engine/texts.json", "/corpus/passages.json",  # source and data, by the folder's own path
    "/static/main.py", "/static/.env", "/static/app/main.py", "/static/app.js.map", "/static/style.css.map",  # the same, asked for under the page's folder; a source map is the page's own code laid out again
    "/admin", "/debug", "/metrics", "/health", "/server-status", "/api/admin", "/api/debug", "/api/health",  # what a probe tries first
    "/phpinfo.php", "/wp-login.php", "/actuator/env", "/backup.zip", "/dump.sql"])  # what other stacks leave lying about
def test_the_paths_a_probe_tries_find_nothing(path):
    r = TestClient(create_app(environ=ALL_ON), follow_redirects=False).get(path)  # the real page folder, every extra on
    assert (r.status_code, r.json()["error"]) == (404, "not_found")
    assert "location" not in r.headers


def test_a_folder_that_is_not_there_serves_nothing_and_does_not_stop_the_app(tmp_path):
    c = client(tmp_path / "nope")
    assert c.get("/").status_code == 404 and c.get("/static/app.js").status_code == 404
    assert c.get("/api/features").status_code == 200


def test_the_default_folder_is_the_one_at_the_top_of_the_repo():
    assert web.STATIC == Path(__file__).resolve().parent.parent / "static"


@pytest.mark.parametrize("name, path", [("whatif", "what-if-panel.js"), ("whatif", "what-if-panel.css")])  # voice needs wiring: test_mount.py
def test_an_extras_files_are_served_only_while_it_is_switched_on(site, name, path):
    url = f"/static/extras/{name}/{path}"
    assert client(site).get(url).status_code == 404
    assert client(site, {main.SWITCHES[name]: "0"}).get(url).status_code == 404
    on = client(site, {main.SWITCHES[name]: "1"}).get(url)
    assert (on.status_code, on.content) == (200, SITE[f"extras/{name}/{path}"].encode())


def test_switching_one_extra_on_does_not_open_another(site):
    c = client(site, {main.SWITCHES["whatif"]: "1"})
    assert c.get("/static/extras/whatif/what-if-panel.js").status_code == 200
    assert c.get("/static/extras/voice/voice-input.js").status_code == 404


def test_the_switches_are_read_on_every_request_so_an_extra_that_failed_to_mount_can_be_switched_off(site):
    on = {"whatif": True}  # the dict create_app shares with /api/features: flipping it must close the files at once
    app = FastAPI()
    app.include_router(web.pages(site, on))
    url = "/static/extras/whatif/what-if-panel.js"
    c = TestClient(app)
    assert c.get(url).status_code == 200
    on["whatif"] = False
    assert c.get(url).status_code == 404


@pytest.mark.parametrize("path", ["/", "/privacy", "/static/app.js"])
def test_any_method_but_get_on_a_file_is_told_which_one_is_allowed(site, path):
    r = client(site).post(path)
    assert (r.status_code, r.headers["allow"], r.json()["error"]) == (405, "GET", "method_not_allowed")


# --- the headers -------------------------------------------------------------------------------------------------------

def boom(case):
    raise RuntimeError("x")


ANSWERS = {  # one answer of each kind the app gives
    "page": lambda site: client(site).get("/"),
    "privacy page": lambda site: client(site).get("/privacy"),
    "file": lambda site: client(site).get("/static/app.js"),
    "no such file": lambda site: client(site).get("/static/missing.js"),
    "api answer": lambda site: client(site).get("/api/features"),
    "api refusal": lambda site: client(site).post("/api/route", json={}),
    "wrong method": lambda site: client(site).get("/api/route"),
    "no such address": lambda site: client(site).get("/nothing"),
    "too large, announced": lambda site: client(site).post("/api/route", content=b" " * (main.MAX_BODY + 1), headers=JSON),
    "too large, in chunks": lambda site: client(site).post("/api/route", content=(b" " * 4096 for _ in range(33)), headers=JSON),
    "breakage": lambda site: client(site, route=boom).post("/api/route", json=FIXTURES["nominee_icici"][0].model_dump(mode="json")),
}


@pytest.mark.parametrize("kind", ANSWERS)
def test_every_answer_carries_each_security_header_once(site, kind):
    r = ANSWERS[kind](site)
    for name, value in web.HEADERS.items():
        if name != "Cache-Control":  # a file's own answer says no-cache, not no-store
            assert r.headers.get_list(name) == [value], name
    assert len(r.headers.get_list("cache-control")) == 1


def test_the_policy_lets_the_page_load_only_its_own_files_and_talk_only_to_its_own_server():
    directives = dict(d.strip().split(" ", 1) for d in web.HEADERS["Content-Security-Policy"].split(";"))
    assert directives == {"default-src": "'self'", "form-action": "'self'", "frame-ancestors": "'none'",
                          "base-uri": "'none'", "object-src": "'none'"}


def test_the_simple_headers_say_what_they_should():
    h = web.HEADERS
    assert (h["X-Content-Type-Options"], h["X-Frame-Options"], h["Referrer-Policy"], h["Cache-Control"]) == (
        "nosniff", "DENY", "no-referrer", "no-store")


def test_the_microphone_stays_available_to_the_page_and_the_rest_of_what_it_never_uses_is_off():
    directives = dict(d.strip().split("=", 1) for d in web.HEADERS["Permissions-Policy"].split(","))
    assert directives == {"camera": "()", "geolocation": "()", "payment": "()", "usb": "()"}  # no `microphone`: the default holds


@pytest.mark.parametrize("kind", [k for k in ANSWERS if k not in ("page", "privacy page", "file")])
def test_an_answer_that_is_not_a_page_file_is_never_stored(site, kind):
    assert ANSWERS[kind](site).headers["cache-control"] == "no-store"


@pytest.mark.parametrize("kind", ANSWERS)
def test_no_answer_sets_a_cookie(site, kind):  # the privacy page says so
    assert "set-cookie" not in ANSWERS[kind](site).headers


def test_a_route_that_sets_its_own_header_keeps_it_and_still_gets_the_rest(site):
    app = create_app(static_dir=site, environ={})
    router = APIRouter()

    @router.get("/sheet")
    def sheet():
        return HTMLResponse("<p>x</p>", headers={"Content-Security-Policy": "default-src 'none'", "Cache-Control": "private, no-store"})

    app.include_router(router)
    r = TestClient(app).get("/sheet")
    assert r.headers.get_list("content-security-policy") == ["default-src 'none'"]
    assert r.headers.get_list("cache-control") == ["private, no-store"]
    assert r.headers["x-content-type-options"] == "nosniff" and r.headers["referrer-policy"] == "no-referrer"


def test_the_headers_leave_everything_but_http_alone():
    seen = []

    async def inner(scope, receive, send):
        seen.append((scope, receive, send))

    args = ({"type": "lifespan"}, object(), object())
    asyncio.run(web.SecurityHeaders(inner)(*args))
    assert seen == [args]  # the very same receive and send: nothing wrapped


def test_an_answer_that_names_no_headers_at_all_still_gets_them():  # ASGI lets the start message leave `headers` out
    sent = []

    async def inner(scope, receive, send):
        await send({"type": "http.response.start", "status": 204})

    async def send(message):
        sent.append(message)

    asyncio.run(web.SecurityHeaders(inner)({"type": "http"}, None, send))
    assert {k.decode() for k, _ in sent[0]["headers"]} == {n.lower() for n in web.HEADERS}


def test_the_headers_are_added_to_the_start_of_an_answer_and_nothing_else_is_touched():
    sent = []

    async def inner(scope, receive, send):
        await send({"type": "http.response.start", "status": 204, "headers": [(b"x-own", b"1")]})
        await send({"type": "http.response.body", "body": b"abc", "more_body": False})

    async def send(message):
        sent.append(message)

    asyncio.run(web.SecurityHeaders(inner)({"type": "http"}, None, send))
    start, body = sent
    assert start["status"] == 204 and dict(start["headers"])[b"x-own"] == b"1"
    assert {k.decode() for k, _ in start["headers"]} >= {n.lower() for n in web.HEADERS}
    assert body == {"type": "http.response.body", "body": b"abc", "more_body": False}

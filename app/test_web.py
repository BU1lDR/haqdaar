"""The page's files and the headers every answer carries."""
import asyncio
import json
import re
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
    "art-test.webp": "RIFF0000WEBPnot a picture, only bytes",  # a rendered picture: served as it is, not kept by the worker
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
    "big.js": "export const big = '" + "the same words again and again, so it packs small. " * 400 + "';",  # a file worth compressing (the others are under the size that is); code, because a line of only a comment is not sent
}
BIG = "big.js"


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
    for needle in ('<html lang="en">', "<title>Privacy and terms - HaqDaar</title>", 'src="/static/privacy.js"', 'href="/static/style.css"',
                   '<main id="main" tabindex="-1" aria-busy="true">', "<noscript>"):
        assert needle in page.text, needle
    assert c.get("/static/privacy.js").status_code == 200


@pytest.mark.parametrize("name, type_", [
    ("index.html", "text/html; charset=utf-8"), ("app.js", "text/javascript; charset=utf-8"),
    ("style.css", "text/css; charset=utf-8"), ("icon.svg", "image/svg+xml"), ("art-test.webp", "image/webp"),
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


# --- the weight: packed on the way, and checked with the browser's copy rather than sent again --------------------------------

def wire(r):
    """What went over the wire for this answer: the length the server said."""
    return int(r.headers["content-length"])


def test_a_large_file_goes_packed_to_a_browser_that_takes_gzip(site):
    r = client(site).get(f"/static/{BIG}", headers={"Accept-Encoding": "gzip, deflate, br"})
    assert r.headers["content-encoding"] == "gzip"
    assert "accept-encoding" in r.headers["vary"].lower()  # a cache must not hand the packed file to a browser that cannot unpack it
    assert r.content == SITE[BIG].encode()  # the client unpacks it: the file is as it was
    assert wire(r) < len(SITE[BIG]) / 10


def test_a_browser_that_does_not_take_gzip_gets_the_file_as_it_is(site):
    r = client(site).get(f"/static/{BIG}", headers={"Accept-Encoding": "identity"})
    assert "content-encoding" not in r.headers
    assert (r.content, wire(r)) == (SITE[BIG].encode(), len(SITE[BIG]))


def test_a_small_file_is_sent_as_it_is_since_packing_it_saves_nothing(site):
    assert "content-encoding" not in client(site).get("/static/app.js").headers


def test_a_large_answer_of_the_api_is_packed_too_and_still_never_stored(site):
    case = FIXTURES["two_banks_no_nominee"][0].model_dump(mode="json")  # about 50 KB of plan
    got = client(site).post("/api/route", json=case)
    plain = client(site).post("/api/route", json=case, headers={"Accept-Encoding": "identity"})
    assert got.headers["content-encoding"] == "gzip" and got.headers["cache-control"] == "no-store"
    assert got.json() == plain.json() and wire(got) < wire(plain) / 5


def test_a_file_carries_a_weak_tag_made_from_what_is_in_it(site):
    c = client(site)
    first = c.get("/static/style.css").headers["etag"]
    assert first.startswith('W/"') and first.endswith('"')
    assert c.get("/static/style.css").headers["etag"] == first  # the same file, the same tag
    assert c.get("/static/app.js").headers["etag"] != first  # another file, another tag
    (site / "style.css").write_text("body { color: #456; }")  # a new release changes the file under the running app
    now = c.get("/static/style.css", headers={"If-None-Match": first})  # a browser that holds the old copy is sent the new one
    assert (now.status_code, now.text) == (200, "body { color: #456; }") and now.headers["etag"] != first


def test_the_tag_is_the_same_whether_or_not_the_file_is_packed(site):
    c = client(site)
    packed = c.get(f"/static/{BIG}", headers={"Accept-Encoding": "gzip"})
    plain = c.get(f"/static/{BIG}", headers={"Accept-Encoding": "identity"})
    assert packed.headers["etag"] == plain.headers["etag"]  # weak: the same words, however they are packed


@pytest.mark.parametrize("path", ["/", "/privacy", "/static/style.css", f"/static/{BIG}"])
def test_a_file_the_browser_already_holds_is_not_sent_again(site, path):
    c = client(site)
    tag = c.get(path).headers["etag"]
    r = c.get(path, headers={"If-None-Match": tag})
    assert (r.status_code, r.content) == (304, b"")
    assert (r.headers["etag"], r.headers.get_list("cache-control")) == (tag, ["no-cache"])  # still checked again on the next visit
    for name, value in web.HEADERS.items():
        if name != "Cache-Control":
            assert r.headers.get_list(name) == [value], name


@pytest.mark.parametrize("sent, status", [
    ('W/"other"', 200), ('"other"', 200), ("", 200), ("garbage", 200), ("{tag}x", 200),  # not this file as it is now
    ("{tag}", 304), ("{bare}", 304),  # the tag, or the same tag said strongly: they are compared weakly
    ('"x", {tag}', 304), ('W/"x" , {tag} , "y"', 304), ("*", 304)])  # one of a list; any copy at all
def test_only_a_tag_the_file_has_now_saves_sending_it_again(site, sent, status):
    c = client(site)
    tag = c.get("/static/style.css").headers["etag"]
    r = c.get("/static/style.css", headers={"If-None-Match": sent.format(tag=tag, bare=tag[2:])})
    assert r.status_code == status
    assert r.content == (b"" if status == 304 else SITE["style.css"].encode())


def test_a_file_that_is_not_served_is_not_found_whatever_the_browser_holds(site):
    r = client(site).get("/static/extras/whatif/what-if-panel.js", headers={"If-None-Match": "*"})  # that extra is off
    assert (r.status_code, r.json()["error"]) == (404, "not_found")


@pytest.mark.parametrize("path", [
    "/static/../secret.js", "/static/extras/../../secret.js", "/static/..\\secret.js", "/static//secret.js",
    "/static/./app.js", "/static/app.js/", "/static/app.js%00.txt", "/static/app.js\x00.txt"])
def test_no_path_reaches_a_file_the_table_does_not_list(site, path):
    status, body = raw_get(create_app(static_dir=site, environ=ALL_ON), path)
    assert status == 404 and b"SECRET-OUTSIDE" not in body and b"export" not in body


@pytest.mark.parametrize("path", [
    "/.env", "/.env.example", "/.git/config", "/.git/HEAD", "/.gitignore",  # settings and history: these are on disk, in the folder the tests run from
    "/requirements.txt", "/README.md", "/pytest.ini", "/app/main.py", "/engine/texts.json", "/corpus/passages.json", "/corpus/checked-by-hand.json",  # source and data, by the folder's own path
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


@pytest.mark.parametrize("path", ["/", "/privacy", "/static/app.js", "/sw.js"])
def test_any_method_but_get_on_a_file_is_told_which_one_is_allowed(site, path):
    r = client(site).post(path)
    assert (r.status_code, r.headers["allow"], r.json()["error"]) == (405, "GET", "method_not_allowed")


@pytest.mark.parametrize("path", ["/", "/privacy", "/static/app.js", "/sw.js", "/api/features", "/api/doc-info"])
def test_head_gets_the_answer_get_gets_so_a_link_check_or_curl_i_is_not_turned_away(site, path):
    c = client(site)
    got, head = c.get(path), c.head(path)
    assert (head.status_code, got.status_code) == (200, 200)
    for name in ("content-type", "content-length", "cache-control", "etag", *map(str.lower, web.HEADERS)):  # the same head, the headers of every answer too
        assert head.headers.get(name) == got.headers.get(name), name


def test_head_on_a_route_that_is_not_for_get_is_still_turned_away_with_the_method_that_is(site):
    r = client(site).head("/api/route")
    assert (r.status_code, r.headers["allow"]) == (405, "POST")


# --- the browser's copy of the page's own files ----------------------------------------------------------------------------------

def worker(c):
    """What /sw.js says: its version, the addresses it keeps, and the rest of the script (the same file every time)."""
    r = c.get("/sw.js")
    assert r.status_code == 200, r.text[:200]
    m = re.match(r'const VERSION = ("[0-9a-f]{16}");\nconst FILES = (\[[^\n]*\]);\n', r.text)
    assert m, r.text[:200]
    return json.loads(m[1]), json.loads(m[2]), r.text[m.end():]


def test_the_worker_script_is_one_fixed_file_behind_a_version_and_a_list_and_the_browser_checks_it_each_visit(site):
    r = client(site).get("/sw.js")
    assert r.headers["content-type"] == "text/javascript; charset=utf-8"
    assert r.headers["cache-control"] == "no-cache"
    assert worker(client(site))[2] == web.WORKER.read_text(encoding="utf-8")


def test_the_worker_keeps_the_two_pages_and_the_files_they_use_and_nothing_else(site):
    assert worker(client(site))[1] == ["/", "/privacy", "/static/" + "a" * 64 + ".js", "/static/app.js", "/static/big.js", "/static/demos.js",
                                       "/static/icon.svg", "/static/style.css"]  # not the notes, the map, the data, the hidden files, the demo page, the folder, the over-long name, the rendered picture


def test_an_extras_files_are_kept_only_while_it_is_switched_on_and_its_demo_page_never(site):
    off = worker(client(site))[1]
    on = worker(client(site, {main.SWITCHES["whatif"]: "1"}))[1]
    assert not [f for f in off if "/extras/" in f]
    assert [f for f in on if f not in off] == ["/static/extras/whatif/what-if-panel.css", "/static/extras/whatif/what-if-panel.js"]


def test_the_version_is_made_from_the_names_and_the_bytes_of_what_is_kept_and_nothing_else(site):
    version = worker(client(site))[0]
    assert worker(client(site))[0] == version  # a second app over the same files
    (site / "notes.txt").write_text("changed")  # not kept
    assert worker(client(site))[0] == version
    (site / "style.css").write_text("body { color: #456; }")
    changed = worker(client(site))[0]
    assert changed != version
    (site / "later.js").write_text("export {};")
    added = worker(client(site))[0]
    assert added not in (version, changed)
    (site / "later.js").rename(site / "other.js")  # the same bytes under another name
    renamed = worker(client(site))[0]
    assert renamed != added
    assert worker(client(site, {main.SWITCHES["whatif"]: "1"}))[0] != renamed


def test_every_address_the_worker_keeps_answers_200_from_the_real_folder_with_every_extra_on():
    c = TestClient(create_app(environ=ALL_ON))
    files = worker(c)[1]
    assert files[:2] == ["/", "/privacy"]
    assert {f"/static/{p.name}" for p in web.STATIC.iterdir() if p.is_file() and p.suffix in (".js", ".css", ".svg")} <= set(files)  # every file of the page itself
    assert not [f for f in files if "/demo." in f or "/api/" in f or f.endswith(".html")]
    assert len(files) == len(set(files))
    for address in files:
        assert c.get(address).status_code == 200, address


ART = ["art-building.webp", "art-docs.webp", "art-family.webp", "art-passbook.webp"]


def test_the_four_rendered_pictures_are_real_webp_files_served_as_they_are_and_small_and_the_worker_never_keeps_them():
    # Their own ceilings, apart from the page's: at most 10,000 bytes a file and 30,000 for the four, none on a first visit and none in the worker's list.
    # 3 Dec 2026: owner chose 3D-rendered images over vector drawings (C5, question 1).
    assert sorted(p.name for p in web.STATIC.glob("*.webp")) == ART
    c = TestClient(create_app(environ=ALL_ON))
    total = 0
    for name in ART:
        r = c.get(f"/static/{name}")
        assert (r.status_code, r.headers["content-type"], r.headers["cache-control"]) == (200, "image/webp", "no-cache"), name
        assert "content-encoding" not in r.headers, f"{name} is packed again, which saves nothing on a picture"
        assert r.content == (web.STATIC / name).read_bytes(), name
        assert r.content[:4] == b"RIFF" and r.content[8:12] == b"WEBP", name
        assert len(r.content) == int.from_bytes(r.content[4:8], "little") + 8, f"{name}: the size the file states is not the size it has"
        assert len(r.content) <= 10_000, name
        total += len(r.content)
    assert total <= 30_000, total
    assert not [f for f in worker(c)[1] if f.endswith(".webp")]


def test_the_worker_script_has_no_address_of_its_own_in_the_page_folder_and_does_not_keep_itself():
    c = TestClient(create_app(environ=ALL_ON))
    assert c.get("/static/sw.js").status_code == 404
    assert not web.WORKER.resolve().is_relative_to(web.STATIC.resolve())  # the unfinished file is never served as a file
    assert "/sw.js" not in worker(c)[1]


# --- the headers -------------------------------------------------------------------------------------------------------

def boom(case):
    raise RuntimeError("x")


def unchanged(site):
    c = client(site)
    return c.get("/static/app.js", headers={"If-None-Match": c.get("/static/app.js").headers["etag"]})


FILES = ("page", "privacy page", "worker script", "file", "packed file", "file not sent again")  # the kinds that are checked again each visit, not never stored
ANSWERS = {  # one answer of each kind the app gives
    "page": lambda site: client(site).get("/"),
    "privacy page": lambda site: client(site).get("/privacy"),
    "worker script": lambda site: client(site).get("/sw.js"),
    "file": lambda site: client(site).get("/static/app.js"),
    "packed file": lambda site: client(site).get(f"/static/{BIG}"),
    "file not sent again": unchanged,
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


@pytest.mark.parametrize("kind", [k for k in ANSWERS if k not in FILES])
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

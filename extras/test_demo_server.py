"""The local demo server for the voice control, the counter sheet link, the what-if panel, the gathering list and the case
copilot: static files from an allow-list, plus the real voice, sheet and copilot routes backed by stand-ins (a fake speech
service, the fixture route function, a scripted model), so nothing leaves the machine and no spend is booked."""
import json
import tempfile
from pathlib import Path
from urllib.parse import urlencode

import pytest
import uvicorn
from fastapi.testclient import TestClient

from contract.fixtures import FIXTURES
from contract.models import Case, CaseResult
from extras import demo_server
from extras.counter_sheet.render import render_sheet
from extras.counter_sheet.routes import CSS_PATH, SHEET_CSP
from extras.demo_server import (
    COPILOT_PAGE, COPILOT_STATIC, GATHER_PAGE, GATHER_STATIC, HOST, PAGE, SAMPLES, SHEET_PAGE, SHEET_STATIC, STATIC, WHATIF_PAGE,
    WHATIF_STATIC, create_app,
)
from extras.voice.transcribe import FakeTranscriber

WAV_HEADERS = {"X-Consent": "1", "Content-Type": "audio/wav"}
FORM = {"Content-Type": "application/x-www-form-urlencoded"}
JSON = {"Content-Type": "application/json"}
PREFIXES = ["/static/extras/voice", "/static/extras/counter_sheet", "/static/extras/whatif", "/static/extras/gather", "/static/extras/copilot"]
SBI, ABOVE = "sbi-savings", "legal_heir_above_limit"
EVERY_RESPONSE = ("x-content-type-options", "referrer-policy", "cache-control", "permissions-policy", "content-security-policy")


@pytest.fixture
def folder(tmp_path):
    """A stand-in for the static folder, so these tests do not depend on the real files."""
    root = tmp_path / "static"
    root.mkdir()
    for name, body in {"a.js": "export const a = 1;", "b.css": "b {}", "c.html": "<p>c</p>", "d.png": "x", "UPPER.js": "x", "dot.min.js": "x"}.items():
        (root / name).write_text(body)
    (root / "sub").mkdir()
    (root / "sub.js").mkdir()  # a folder whose name looks like a file
    (tmp_path / "secret.js").write_text("secret")  # one level above the folder
    return root


@pytest.fixture
def client(tmp_path, folder):
    app = create_app(tmp_path / "ledger.json", static_dir=folder, sheet_static_dir=folder, whatif_static_dir=folder, gather_static_dir=folder,
                     copilot_static_dir=folder)
    with TestClient(app) as client:
        yield client


@pytest.fixture(params=PREFIXES)
def prefix(request):
    """Each test that takes this runs once for each control's own files: the voice control's, the counter sheet link's, the what-if panel's, the gathering list's and the copilot's."""
    return request.param


@pytest.mark.parametrize("name, kind", [("a.js", "text/javascript; charset=utf-8"), ("b.css", "text/css; charset=utf-8"), ("c.html", "text/html; charset=utf-8")])
def test_files_are_served_with_an_explicit_content_type(client, prefix, name, kind):
    response = client.get(f"{prefix}/{name}")
    assert response.status_code == 200
    assert response.headers["content-type"] == kind


def test_the_body_is_the_file(client, prefix):
    assert client.get(f"{prefix}/a.js").text == "export const a = 1;"


def test_each_prefix_serves_its_own_folder(tmp_path, folder):
    other, third, fourth, fifth = tmp_path / "other", tmp_path / "third", tmp_path / "fourth", tmp_path / "fifth"
    for number, where in ((2, other), (3, third), (4, fourth), (5, fifth)):
        where.mkdir()
        (where / "a.js").write_text(f"export const a = {number};")
    app = create_app(tmp_path / "ledger.json", static_dir=folder, sheet_static_dir=other, whatif_static_dir=third, gather_static_dir=fourth,
                     copilot_static_dir=fifth)
    with TestClient(app) as client:
        assert client.get("/static/extras/voice/a.js").text == "export const a = 1;"
        assert client.get("/static/extras/counter_sheet/a.js").text == "export const a = 2;"
        assert client.get("/static/extras/whatif/a.js").text == "export const a = 3;"
        assert client.get("/static/extras/gather/a.js").text == "export const a = 4;"
        assert client.get("/static/extras/copilot/a.js").text == "export const a = 5;"


@pytest.mark.parametrize("path", [
    "d.png",                 # an extension that is not on the list
    "UPPER.js",              # names are lower case only
    "dot.min.js",            # one dot only
    "missing.js",
    "sub.js",                # a folder
    "..%2fsecret.js", "%2e%2e%2fsecret.js", "..%5csecret.js", "%2e%2e/secret.js",
    "a.js%00.png", "a.js::$DATA", "a.js%20", " a.js", ".env", "a.js/",
])
def test_everything_else_is_not_found(client, prefix, path):
    assert client.get(f"{prefix}/{path}").status_code == 404


def test_the_root_goes_to_the_demo_page(client):
    response = client.get("/", follow_redirects=False)
    assert response.status_code in (302, 307)
    assert response.headers["location"] == "/static/extras/voice/demo.html"


def test_the_demo_page_is_where_the_root_points():
    assert (STATIC / "demo.html").is_file()


def test_the_sheet_demo_page_exists():
    assert (SHEET_STATIC / "demo.html").is_file()


def test_the_what_if_demo_page_exists():
    assert (WHATIF_STATIC / "demo.html").is_file()


def test_the_gather_demo_page_exists():
    assert (GATHER_STATIC / "demo.html").is_file()


def test_the_copilot_demo_page_exists():
    assert (COPILOT_STATIC / "demo.html").is_file()


@pytest.mark.parametrize("path", [
    "/static/extras/voice/a.js", "/static/extras/voice/nope.js", "/static/extras/counter_sheet/a.js", "/static/extras/counter_sheet/nope.js",
    "/static/extras/whatif/a.js", "/static/extras/whatif/nope.js", "/static/extras/gather/a.js", "/static/extras/gather/nope.js",
    "/static/extras/copilot/a.js", "/static/extras/copilot/nope.js",
    "/api/voice/status", "/api/sheet/style.css", "/api/copilot", "/demo/fixtures.json", "/nowhere",
])
def test_every_response_carries_the_security_headers(client, path):
    headers = client.get(path).headers
    assert headers["x-content-type-options"] == "nosniff"
    assert headers["referrer-policy"] == "no-referrer"
    assert headers["cache-control"] == "no-store"
    assert headers["permissions-policy"] == "microphone=(self)"
    csp = headers["content-security-policy"]
    for part in ("default-src 'none'", "script-src 'self'", "style-src 'self'", "connect-src 'self'", "base-uri 'none'", "frame-ancestors 'none'"):
        assert part in csp
    assert "unsafe" not in csp and "*" not in csp and "http" not in csp and "data:" not in csp
    for name in EVERY_RESPONSE:
        assert len(headers.get_list(name)) == 1, f"{name}: a route's own header is kept, not doubled"


def test_a_form_may_post_to_this_origin_only_from_the_sheet_demo_files(client):
    assert "form-action 'self'" in client.get("/static/extras/counter_sheet/a.js").headers["content-security-policy"]
    for path in ("/static/extras/voice/a.js", "/static/extras/whatif/a.js", "/static/extras/gather/a.js", "/static/extras/copilot/a.js", "/api/voice/status",
                 "/api/sheet/style.css", "/api/copilot", "/demo/fixtures.json", "/nowhere"):
        assert "form-action 'none'" in client.get(path).headers["content-security-policy"], path


def test_the_voice_routes_are_live(client):
    assert client.get("/api/voice/status").json() == {"enabled": True}


def post_sheet(client, case_json, lang):
    return client.post("/api/sheet", content=urlencode({"case": case_json, "lang": lang}), headers=FORM)


@pytest.mark.parametrize("lang", ["en", "hi"])
@pytest.mark.parametrize("name", sorted(FIXTURES))
def test_the_sheet_route_is_live_on_the_fixture_route_function(client, name, lang):
    case, result = FIXTURES[name]
    response = post_sheet(client, case.model_dump_json(), lang)
    assert response.status_code == 200
    assert response.text == render_sheet(result, lang)


def test_the_sheet_page_keeps_its_own_content_security_policy(client):
    case, _ = FIXTURES["two_banks_no_nominee"]
    headers = post_sheet(client, case.model_dump_json(), "en").headers
    assert headers.get_list("content-security-policy") == [SHEET_CSP]
    for name in EVERY_RESPONSE:
        assert len(headers.get_list(name)) == 1, name


def test_a_case_the_fixtures_do_not_cover_gets_the_fixed_no_sheet_answer(client):
    case, _ = FIXTURES["two_banks_no_nominee"]
    case = case.model_copy(update={"dispute": "yes"})
    response = post_sheet(client, case.model_dump_json(), "en")
    assert response.status_code == 422
    assert response.json()["error"]["code"] == "no_route"


def test_a_demo_made_with_a_daily_read_prints_the_day_each_file_was_checked_on_its_sheets(tmp_path):
    case, result = FIXTURES["two_banks_no_nominee"]
    status = {"live": {"sbi-forms": {"date": "2026-12-03", "bad": [], "unread": []}}}
    with TestClient(create_app(tmp_path / "ledger.json", sheet_status=lambda: status)) as asked:
        response = post_sheet(asked, case.model_dump_json(), "en")
    assert response.status_code == 200 and response.text == render_sheet(result, "en", status)
    assert "cite-checked" in response.text


def test_the_sheet_stylesheet_is_served(client):
    response = client.get("/api/sheet/style.css")
    assert response.status_code == 200
    assert response.headers["content-type"].startswith("text/css")
    assert response.content == CSS_PATH.read_bytes()


def test_the_demo_page_is_offered_every_fixture_case_and_its_result(client):
    response = client.get("/demo/fixtures.json")
    assert response.status_code == 200
    assert response.headers["content-type"].startswith("application/json")
    offered = response.json()
    assert set(offered) == set(FIXTURES)
    for name, (case, result) in FIXTURES.items():
        assert set(offered[name]) == {"case", "result"}
        assert Case.model_validate(offered[name]["case"]) == case
        assert CaseResult.model_validate(offered[name]["result"]) == result


@pytest.mark.parametrize("name", sorted(FIXTURES))
def test_a_case_from_the_fixtures_file_makes_the_sheet_when_posted_as_the_page_posts_it(client, name):
    offered = client.get("/demo/fixtures.json").json()[name]["case"]
    response = post_sheet(client, json.dumps(offered), "en")
    assert response.status_code == 200
    assert response.text == render_sheet(FIXTURES[name][1], "en")


def test_the_fixtures_file_takes_no_other_method(client):
    assert client.post("/demo/fixtures.json").status_code == 405


def ask_copilot(client, case, question, lang="en"):
    body = {"case": case.model_dump(mode="json"), "question": question, "lang": lang, "history": []}
    return client.post("/api/copilot", content=json.dumps(body), headers=JSON)


@pytest.mark.parametrize("question", ["What if there was a will?", "अगर वसीयत होती तो क्या बदलता?"])
def test_the_copilot_route_answers_a_will_question_from_the_stand_ins(client, question):
    case, _ = FIXTURES["two_banks_no_nominee"]
    response = ask_copilot(client, case, question)
    assert response.status_code == 200
    body = response.json()
    assert body["answered"] is True
    [scenario] = body["scenarios"]
    assert scenario["assumed"] == [{"fact": "will", "account_id": None, "from": case.model_dump(mode="json")["will"], "to": "yes"}]
    sbi = next(entry for entry in scenario["diff"]["accounts"] if entry["account_id"] == SBI)
    assert sbi["routes"]["removed"] == [ABOVE]
    assert scenario["citations"]
    assert body["explanation"] and not any(ch.isdigit() for ch in body["explanation"])


def test_a_copilot_question_that_changes_no_answer_gets_no_scenarios(client):
    case, _ = FIXTURES["two_banks_no_nominee"]
    response = ask_copilot(client, case, "How long will this take?")
    assert response.status_code == 200
    assert response.json() == {"answered": False}


def test_a_bad_copilot_request_gets_the_fixed_error(client):
    response = client.post("/api/copilot", content="{}", headers=JSON)
    assert response.status_code == 400
    assert response.json()["error"]["code"] == "bad_request"


def test_a_copilot_base_case_the_fixtures_do_not_cover_gets_the_fixed_no_route_answer(client):
    case, _ = FIXTURES["two_banks_no_nominee"]
    response = ask_copilot(client, case.model_copy(update={"dispute": "yes"}), "What if there was a will?")
    assert response.status_code == 422
    assert response.json()["error"]["code"] == "no_route"


def test_a_copilot_answer_keeps_each_security_header_once(client):
    case, _ = FIXTURES["two_banks_no_nominee"]
    headers = ask_copilot(client, case, "What if there was a will?").headers
    for name in EVERY_RESPONSE:
        assert len(headers.get_list(name)) == 1, name


def test_the_demo_lets_a_visitor_ask_far_more_than_the_default_questions_a_minute(client):
    case, _ = FIXTURES["two_banks_no_nominee"]
    assert {ask_copilot(client, case, "Which bank is faster?").status_code for _ in range(20)} == {200}


def test_a_recording_gets_the_sample_sentence_for_its_language(client, make_wav):
    for lang in ("hi", "en"):
        response = client.post(f"/api/voice/transcribe?lang={lang}", content=make_wav(1.0), headers=WAV_HEADERS)
        assert response.status_code == 200
        assert response.json()["transcript"] == SAMPLES[lang]
        assert response.json()["lang"] == lang


def test_the_samples_are_invented_text_in_the_right_script():
    assert set(SAMPLES) == {"hi", "en"}
    assert any("ऀ" <= ch <= "ॿ" for ch in SAMPLES["hi"])  # the Devanagari block
    assert all(ord(ch) < 128 for ch in SAMPLES["en"])


def test_a_transcriber_can_be_swapped_in_for_a_test(tmp_path, folder, make_wav):
    app = create_app(tmp_path / "ledger.json", static_dir=folder, transcriber=FakeTranscriber("hello"))
    with TestClient(app) as client:
        response = client.post("/api/voice/transcribe?lang=en", content=make_wav(1.0), headers=WAV_HEADERS)
    assert response.json()["transcript"] == "hello"


def test_the_ledger_lives_where_it_was_told(tmp_path, folder, make_wav):
    ledger = tmp_path / "somewhere" / "ledger.json"
    ledger.parent.mkdir()
    with TestClient(create_app(ledger, static_dir=folder)) as client:
        client.post("/api/voice/transcribe", content=make_wav(1.0), headers=WAV_HEADERS)
    assert ledger.is_file()


def test_the_demo_listens_on_this_machine_only():
    assert HOST == "127.0.0.1"
    assert demo_server.PORT > 1024


@pytest.mark.parametrize("page, where", [(PAGE, STATIC), (SHEET_PAGE, SHEET_STATIC), (WHATIF_PAGE, WHATIF_STATIC), (GATHER_PAGE, GATHER_STATIC),
                                         (COPILOT_PAGE, COPILOT_STATIC)])
def test_the_pages_the_demo_prints_are_served(tmp_path, page, where):
    with TestClient(create_app(tmp_path / "ledger.json")) as client:
        response = client.get(page)
    assert response.status_code == 200
    assert response.headers["content-type"] == "text/html; charset=utf-8"
    assert response.content == (where / "demo.html").read_bytes()


@pytest.fixture
def ran_main(monkeypatch, capsys):
    """main() with the app and the server swapped for recorders, so nothing is started and nothing listens."""
    seen = {}

    def fake_create_app(ledger_path):
        seen["ledger"] = Path(ledger_path)
        seen["folder_existed"] = Path(ledger_path).parent.is_dir()
        return "the app"

    def fake_run(app, **kwargs):
        seen["app"], seen["run"] = app, kwargs

    monkeypatch.setattr(demo_server, "create_app", fake_create_app)
    monkeypatch.setattr(uvicorn, "run", fake_run)
    demo_server.main()
    seen["printed"] = capsys.readouterr().out
    return seen


def test_main_serves_the_app_on_this_machine_only(ran_main):
    assert ran_main["app"] == "the app"
    assert ran_main["run"]["host"] == HOST
    assert ran_main["run"]["port"] == demo_server.PORT


def test_main_keeps_the_ledger_in_a_private_temporary_folder_and_removes_it_after(ran_main):
    ledger = ran_main["ledger"]
    assert ledger.name == "ledger.json"
    assert ledger.parent.name.startswith("demo-")
    assert ledger.parent.parent.resolve() == Path(tempfile.gettempdir()).resolve()
    assert ran_main["folder_existed"]
    assert not ledger.parent.exists()


def test_main_prints_every_demo_address(ran_main):
    for page in (PAGE, SHEET_PAGE, WHATIF_PAGE, GATHER_PAGE, COPILOT_PAGE):
        assert f"http://{HOST}:{demo_server.PORT}{page}" in ran_main["printed"]

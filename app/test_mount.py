"""The extras' routers on the core app. An extra is imported only when its switch is on; it is on (for /api/features and
for its static files) only when it really works; and one that cannot be loaded or built is switched off alone, with a
log line that names the type and the place and never the message. A fake transcriber and a scripted model stand in for
the paid services: nothing here reaches the network. ASCII only.
"""
import json
import logging
import socket
import struct
import subprocess
import sys
from pathlib import Path
from urllib.parse import urlencode

import pytest
from fastapi.testclient import TestClient

from app import main, web
from app.main import create_app
from app.test_app import JSON, SECRET, UNSUPPORTED, padded, pointing_at, spy
from contract.fixtures import FIXTURES
from extras.copilot import freshness, tools
from extras.copilot.model import ScriptedModel, ToolCall, Turn
from extras.voice.audio import MAX_BYTES
from extras.voice.transcribe import FakeTranscriber

FORM = {"content-type": "application/x-www-form-urlencoded"}
AUDIO = {"content-type": "audio/wav", "x-consent": "1"}
SPEECH = {"SPEECH_API_URL": "https://speech.invalid/v1", "SPEECH_MODEL": "some-model", "SPEECH_API_KEY": "KEY-FOR-THIS-TEST-1234"}
PROSE = "With a will, the legal heir route above the limit no longer applies to the SBI account."
VOICE_JS = "/static/extras/voice/voice-input.js"


@pytest.fixture(autouse=True)
def no_network(monkeypatch):
    """Looking up an address is the first step of every connection: a client built from settings may be built, never used."""
    def refuse(*args, **kwargs):
        raise AssertionError("a test tried to reach the network")
    monkeypatch.setattr(socket, "getaddrinfo", refuse)


def make(environ, **kw):
    return TestClient(create_app(environ=environ, **kw))


def features(client):
    return client.get("/api/features").json()


def nested(r, status, code):
    """The shape of an extra's own refusals: {"error": {"code", "message"}}, apart from the core's flat one."""
    assert (r.status_code, r.json()["error"]["code"]) == (status, code)


# --- nothing is imported for an extra that is off ----------------------------------------------------------------------

PROBE = """
import json, sys
from app.main import create_app
create_app(environ=json.loads(sys.argv[1]))
extras = {"voice", "copilot", "counter_sheet", "whatif", "gather"}
print(json.dumps(sorted({m.split(".")[1] for m in sys.modules if m.startswith("extras.")} & extras)))
"""
ROOT = Path(__file__).resolve().parent.parent


@pytest.mark.parametrize("environ, imported", [
    ({}, []),
    ({"FEATURE_WHATIF": "1", "FEATURE_GATHER": "1"}, []),  # no routes: they are on by their switch alone
    ({"FEATURE_COUNTER_SHEET": "1"}, ["counter_sheet"]),
    ({"FEATURE_VOICE": "1"}, ["voice"]),
    ({"FEATURE_COPILOT": "1"}, ["copilot"]),
])
def test_only_the_extras_that_are_switched_on_are_imported(environ, imported):
    # a fresh interpreter: this process has long since imported them all; run from the repo root so `app` is importable
    out = subprocess.run([sys.executable, "-c", PROBE, json.dumps(environ)], capture_output=True, text=True, timeout=120, check=True, cwd=ROOT)
    assert json.loads(out.stdout.splitlines()[-1]) == imported


# --- the counter sheet -------------------------------------------------------------------------------------------------

def sheet_form(case_json, lang="en"):
    return urlencode({"case": case_json, "lang": lang})


def test_the_counter_sheet_is_a_page_that_keeps_its_own_tighter_headers_under_the_cores():
    c = make({"FEATURE_COUNTER_SHEET": "1"})
    case, _ = FIXTURES["two_banks_no_nominee"]
    r = c.post("/api/sheet", content=sheet_form(case.model_dump_json()), headers=FORM)
    assert r.status_code == 200 and r.headers["content-type"].startswith("text/html")
    assert r.headers["content-security-policy"].startswith("default-src 'none'")  # the core's own default is 'self'
    assert "camera=()" in r.headers["permissions-policy"]  # and the core's headers are there too: it wraps the extra
    css = c.get("/api/sheet/style.css")
    assert css.status_code == 200 and css.headers["content-type"].startswith("text/css")


def test_a_case_the_rules_do_not_cover_gets_the_sheets_own_refusal_not_a_server_error():
    r = make({"FEATURE_COUNTER_SHEET": "1"}).post("/api/sheet", content=sheet_form(json.dumps(UNSUPPORTED)), headers=FORM)
    nested(r, 422, "no_route")


def test_a_sheet_request_over_the_sheets_own_cap_gets_the_sheets_own_refusal():
    big = "case=" + "a" * 40_000 + "&lang=en"  # over the sheet's 32 KB, under the core's 128 KB
    nested(make({"FEATURE_COUNTER_SHEET": "1"}).post("/api/sheet", content=big, headers=FORM), 413, "too_large")


class DailyRead:
    """What the app holds when the daily read of the sources is on: status() is what GET /api/checks sends."""

    def status(self):
        return {"live": {"sbi-forms": {"date": "2026-12-03", "bad": [], "unread": []}}, "hand": {}, "titles": {}}


def test_the_sheet_prints_the_day_each_file_was_checked_only_when_the_app_has_the_daily_read():
    case, _ = FIXTURES["two_banks_no_nominee"]
    body = sheet_form(case.model_dump_json())
    with_read = make({"FEATURE_COUNTER_SHEET": "1"}, checks=DailyRead()).post("/api/sheet", content=body, headers=FORM)
    without = make({"FEATURE_COUNTER_SHEET": "1"}).post("/api/sheet", content=body, headers=FORM)
    assert with_read.status_code == without.status_code == 200
    assert 'class="cite-checked"' in with_read.text and "Checked 2026-12-03: still in the bank" in with_read.text  # the apostrophe is escaped in the page
    assert "cite-checked" not in without.text


def test_the_sheet_uses_the_route_function_the_app_was_given():
    case, result = FIXTURES["two_banks_no_nominee"]
    route, seen = spy(result)
    r = make({"FEATURE_COUNTER_SHEET": "1"}, route=route).post("/api/sheet", content=sheet_form(case.model_dump_json()), headers=FORM)
    assert r.status_code == 200 and seen == [case]


# --- voice -------------------------------------------------------------------------------------------------------------

def voice_environ(tmp_path, **more):
    return {"FEATURE_VOICE": "1", "VOICE_LEDGER_PATH": str(tmp_path / "voice-ledger.json"), "VOICE_PER_IP_PER_MIN": "1000", **more}


def wav(seconds, rate=16000):
    """Silence in the one layout the voice route accepts: a canonical 44-byte header, mono, 16-bit."""
    data = b"\x00\x00" * (seconds * rate)
    head = struct.pack("<4sI4s4sIHHIIHH4sI", b"RIFF", 36 + len(data), b"WAVE", b"fmt ", 16, 1, 1, rate, rate * 2, 2, 16, b"data", len(data))
    return head + data


def hear(client, body):
    return client.post("/api/voice/transcribe", content=body, headers=AUDIO)


class Heard(FakeTranscriber):
    """A fake transcriber that remembers how many bytes of audio it was handed."""

    def __init__(self):
        super().__init__("namaste")
        self.sizes = []

    def transcribe(self, wav, lang):
        self.sizes.append(len(wav))
        return super().transcribe(wav, lang)


def test_a_working_voice_extra_is_on_and_answers_a_short_clip(tmp_path):
    c = make(voice_environ(tmp_path), transcriber=FakeTranscriber("namaste"))
    assert features(c)["voice"] is True
    assert c.get("/api/voice/status").json() == {"enabled": True}
    r = hear(c, wav(1))
    assert (r.status_code, r.json()) == (200, {"transcript": "namaste", "seconds": 1.0, "lang": "hi"})


@pytest.mark.parametrize("seconds, rate", [(10, 16000), (60, 24000)])  # 320 KB, and the largest clip the route accepts: 2.88 MB
def test_a_clip_the_voice_route_accepts_is_not_cut_off_by_the_cores_small_cap(tmp_path, seconds, rate):
    body = wav(seconds, rate)
    assert len(body) > main.MAX_BODY
    heard = Heard()
    r = hear(make(voice_environ(tmp_path), transcriber=heard), body)
    assert r.status_code == 200 and heard.sizes == [len(body)]


def test_an_upload_just_over_the_voice_limit_gets_the_voice_routes_own_refusal(tmp_path):
    heard = Heard()
    nested(hear(make(voice_environ(tmp_path), transcriber=heard), b"\x00" * (MAX_BYTES + 1)), 413, "too_large")
    assert heard.sizes == []


def test_an_upload_far_over_the_voice_limit_is_refused_unread(tmp_path):
    heard = Heard()
    r = hear(make(voice_environ(tmp_path), transcriber=heard), b"\x00" * (MAX_BYTES + 100_000))
    assert r.status_code == 413 and heard.sizes == []


def test_the_cores_own_routes_keep_their_small_cap_with_every_extra_on(tmp_path):
    case, result = FIXTURES["nominee_icici"]
    route, seen = spy(result)
    environ = {**voice_environ(tmp_path), "FEATURE_COUNTER_SHEET": "1", "FEATURE_COPILOT": "1"}
    c = make(environ, route=route, transcriber=FakeTranscriber(), copilot_model=ScriptedModel([]))
    assert c.post("/api/route", content=padded(case, main.MAX_BODY + 1), headers=JSON).status_code == 413
    assert seen == []
    assert c.post("/api/route", content=padded(case, main.MAX_BODY), headers=JSON).status_code == 200


def test_the_voice_files_are_served_only_while_voice_works(tmp_path):
    real = web.shrunk("js", (web.STATIC / "extras" / "voice" / "voice-input.js").read_bytes())  # what is sent: the file without its comment lines
    assert make({"FEATURE_VOICE": "1"}).get(VOICE_JS).status_code == 404  # switched on, but nothing is wired to hear
    on = make(voice_environ(tmp_path), transcriber=FakeTranscriber()).get(VOICE_JS)
    assert (on.status_code, on.content) == (200, real)


def test_voice_with_nothing_wired_stays_off_and_has_no_routes():
    c = make({"FEATURE_VOICE": "1"})
    assert features(c)["voice"] is False
    assert c.get("/api/voice/status").status_code == 404


def test_voice_with_no_ledger_path_stays_off_and_names_the_setting(caplog):
    with caplog.at_level(logging.ERROR):
        c = make({"FEATURE_VOICE": "1"}, transcriber=FakeTranscriber())
    assert features(c)["voice"] is False and "VOICE_LEDGER_PATH" in caplog.text


def test_voice_builds_its_client_from_the_settings_it_is_given_and_opens_no_connection(tmp_path, caplog):
    with caplog.at_level(logging.INFO):
        c = make({**voice_environ(tmp_path), **SPEECH})
    assert features(c)["voice"] is True and c.get("/api/voice/status").json() == {"enabled": True}
    assert SPEECH["SPEECH_API_KEY"] not in caplog.text and "speech.invalid" not in caplog.text


def test_incomplete_speech_settings_keep_voice_off_and_name_what_is_missing_without_a_value(tmp_path, caplog):
    with caplog.at_level(logging.DEBUG):  # every level: a value must not leak at any of them
        c = make({**voice_environ(tmp_path), "SPEECH_API_URL": SPEECH["SPEECH_API_URL"]})
    assert features(c)["voice"] is False
    assert "SPEECH_MODEL" in caplog.text and "speech.invalid" not in caplog.text


# Voice spends money and the ledger that counts it starts again whenever a free host's disk does, so the core adds day caps of its own
# (the extra has per-minute caps only). Addresses differ by X-Forwarded-For, which counts only while a proxy is trusted.

def hear_from(client, n, body=None):
    return client.post("/api/voice/transcribe", content=body or wav(1), headers={**AUDIO, "x-forwarded-for": f"203.0.113.{n}"})


def test_an_address_has_a_day_allowance_for_voice_and_the_status_check_does_not_use_it(tmp_path, caplog):
    heard = Heard()
    c = make(voice_environ(tmp_path, VOICE_PER_IP_PER_DAY="2"), transcriber=heard)
    assert [c.get("/api/voice/status").status_code for _ in range(5)] == [200] * 5
    assert [hear(c, wav(1)).status_code for _ in range(2)] == [200, 200]
    with caplog.at_level(logging.WARNING, logger="app"):
        r = hear(c, wav(1))
    nested(r, 429, "rate_limited")
    assert 3600 < int(r.headers["retry-after"]) <= 86400 and r.headers["cache-control"] == "no-store"
    assert len(heard.sizes) == 2  # the speech service is not called for the one that is turned away
    assert [rec.getMessage() for rec in caplog.records if rec.name == "app"] == ["turned away: voice day"]  # the limit, and nothing about the person


def test_the_whole_sites_voice_day_is_shared_by_every_address(tmp_path):
    heard = Heard()
    c = make(voice_environ(tmp_path, VOICE_PER_DAY="2", MODEL_TRUSTED_PROXY_HOPS="1"), transcriber=heard)
    assert [hear_from(c, n).status_code for n in (1, 2)] == [200, 200]
    nested(hear_from(c, 3), 429, "rate_limited")
    assert len(heard.sizes) == 2


def test_a_voice_request_the_voice_route_would_refuse_still_counts_against_the_day(tmp_path):
    c = make(voice_environ(tmp_path, VOICE_PER_IP_PER_DAY="1"), transcriber=Heard())
    nested(c.post("/api/voice/transcribe", content=wav(1), headers={"content-type": "audio/wav"}), 403, "consent_required")  # no consent given
    nested(hear(c, wav(1)), 429, "rate_limited")  # every POST is counted, valid or not, as the extra's own minute cap counts them


def test_voice_counts_addresses_behind_a_proxy_as_the_core_does(tmp_path):
    c = make(voice_environ(tmp_path, VOICE_PER_IP_PER_MIN="1", MODEL_TRUSTED_PROXY_HOPS="1"), transcriber=FakeTranscriber())
    assert [hear_from(c, n).status_code for n in (1, 2)] == [200, 200]  # the extra's own minute cap is for each address, not for the proxy
    nested(hear_from(c, 1), 429, "rate_limited")


def test_a_proxy_count_the_voice_extra_has_of_its_own_wins_over_the_cores(tmp_path):
    c = make(voice_environ(tmp_path, VOICE_PER_IP_PER_MIN="1", MODEL_TRUSTED_PROXY_HOPS="1", VOICE_TRUSTED_PROXY_HOPS="0"), transcriber=FakeTranscriber())
    assert hear_from(c, 1).status_code == 200
    nested(hear_from(c, 2), 429, "rate_limited")  # 0 proxies trusted: the header is not believed, so both are the one peer


# --- the copilot -------------------------------------------------------------------------------------------------------

def scripted():
    """The model asks the rules about a will, then writes one sentence."""
    return ScriptedModel([Turn(tool_calls=(ToolCall("call-1", tools.TOOL_NAME, {"will": "yes"}),)), Turn(text=PROSE)])


def ask(client, case):
    body = {"case": case, "question": "What if there was a will?", "lang": "en", "history": []}
    return client.post("/api/copilot", content=json.dumps(body), headers=JSON)


def test_the_copilot_is_off_while_no_model_is_wired():
    c = make({"FEATURE_COPILOT": "1"})
    assert features(c)["copilot"] is False
    assert ask(c, UNSUPPORTED).status_code == 404


def test_the_copilot_answers_through_the_core_with_the_real_rules():
    case, _ = FIXTURES["nominee_icici"]  # the one fixture whose answer the rules also have with a will
    c = make({"FEATURE_COPILOT": "1"}, copilot_model=scripted())
    assert features(c)["copilot"] is True
    r = ask(c, case.model_dump(mode="json"))
    assert r.status_code == 200
    answer = r.json()
    assert answer["answered"] is True and answer["explanation"] == PROSE
    assert [a["fact"] for a in answer["scenarios"][0]["assumed"]] == ["will"]


def test_a_case_the_rules_do_not_cover_gets_the_copilots_own_refusal_not_a_server_error():
    nested(ask(make({"FEATURE_COPILOT": "1"}, copilot_model=scripted()), UNSUPPORTED), 422, "no_route")


def test_the_copilot_lists_the_day_each_source_was_checked_only_when_the_app_is_given_its_checks():
    case, _ = FIXTURES["two_banks_no_nominee"]
    wants_the_list = lambda: ScriptedModel([Turn(tool_calls=(ToolCall("f-1", freshness.TOOL_NAME, {}),)), Turn(text=PROSE)])
    body = case.model_dump(mode="json")
    listed = ask(make({"FEATURE_COPILOT": "1"}, copilot_model=wants_the_list(), checks=DailyRead()), body).json()
    never_offered = ask(make({"FEATURE_COPILOT": "1"}, copilot_model=wants_the_list()), body).json()
    sbi = next(item for item in listed["freshness"] if item["title"].startswith("State Bank of India"))
    assert listed["answered"] is True and listed["explanation"] is None and listed["scenarios"] == []
    assert sbi["text"]["en"] == "Checked 2026-12-03: still in the bank's file."
    assert never_offered == {"answered": False}


# One copilot question can use four calls of the model's service, so it is counted with reading text and asking questions: the same
# allowances, in the copilot's own shape of refusal.

def ask_documents(client):
    return client.post("/api/ask", content=json.dumps({"question": "Can a nominee claim?"}), headers=JSON)


def test_the_copilot_shares_the_models_allowance_with_reading_text_and_asking_questions():
    case, _ = FIXTURES["nominee_icici"]
    model = scripted()
    c = make({"FEATURE_COPILOT": "1", "MODEL_PER_IP_PER_DAY": "2"}, copilot_model=model, qa_client=pointing_at())
    assert [ask_documents(c).status_code for _ in range(2)] == [200, 200]
    r = ask(c, case.model_dump(mode="json"))
    nested(r, 429, "rate_limited")
    assert 3600 < int(r.headers["retry-after"]) <= 86400
    assert model.calls == []  # turned away before the model was asked anything


def test_a_copilot_question_uses_up_the_allowance_that_asking_questions_shares():
    case, _ = FIXTURES["nominee_icici"]
    c = make({"FEATURE_COPILOT": "1", "MODEL_PER_IP_PER_DAY": "1"}, copilot_model=scripted(), qa_client=pointing_at())
    assert ask(c, case.model_dump(mode="json")).status_code == 200
    r = ask_documents(c)
    assert (r.status_code, r.json()["error"]) == (429, "daily_limit")  # the core's own routes keep the core's own shape


def test_the_copilot_counts_addresses_behind_a_proxy_as_the_core_does():
    case, _ = FIXTURES["nominee_icici"]
    c = make({"FEATURE_COPILOT": "1", "COPILOT_PER_IP_PER_MIN": "1", "MODEL_TRUSTED_PROXY_HOPS": "1"}, copilot_model=ScriptedModel([Turn(text=PROSE)] * 3))
    body = json.dumps({"case": case.model_dump(mode="json"), "question": "How long will this take?", "lang": "en", "history": []})
    post = lambda n: c.post("/api/copilot", content=body, headers={**JSON, "x-forwarded-for": f"203.0.113.{n}"})
    assert [post(1).status_code, post(2).status_code] == [200, 200]  # the extra's own minute cap is for each address, not for the proxy
    nested(post(1), 429, "rate_limited")


# --- an extra that fails is switched off alone -------------------------------------------------------------------------

def test_an_extra_that_cannot_be_loaded_is_switched_off_alone(monkeypatch, caplog):
    monkeypatch.setitem(sys.modules, "extras.counter_sheet", None)  # importing it now fails
    sheet_js = "/static/extras/counter_sheet/counter-sheet-link.js"
    with caplog.at_level(logging.ERROR):
        c = make({"FEATURE_COUNTER_SHEET": "1", "FEATURE_WHATIF": "1"})
    f = features(c)
    assert (f["counter_sheet"], f["whatif"]) == (False, True)
    assert c.get(sheet_js).status_code == 404 and c.post("/api/sheet", content="", headers=FORM).status_code == 404
    assert "counter_sheet" in caplog.text


def test_an_extra_that_fails_to_build_is_logged_by_type_and_place_and_never_by_message(monkeypatch, tmp_path, caplog):
    import extras.counter_sheet as sheet

    def broken(*args, **kwargs):
        raise RuntimeError(SECRET)

    monkeypatch.setattr(sheet, "build", broken)
    with caplog.at_level(logging.DEBUG):  # every level: the message must not leak at any of them
        c = make({**voice_environ(tmp_path), "FEATURE_COUNTER_SHEET": "1"}, transcriber=FakeTranscriber())
    f = features(c)
    assert (f["counter_sheet"], f["voice"]) == (False, True)  # the other extra is not taken down with it
    assert "RuntimeError" in caplog.text and "counter_sheet" in caplog.text and SECRET not in caplog.text

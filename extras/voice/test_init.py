"""The package entry point: when the voice router exists, and why it stays empty otherwise."""
import json
import logging
import os
import subprocess
import sys
from pathlib import Path

import pytest
from fastapi import APIRouter, FastAPI
from fastapi.testclient import TestClient

import extras.voice as voice
from extras.voice.transcribe import FakeTranscriber

PATHS = {"/api/voice/status", "/api/voice/transcribe"}
OK = {"X-Consent": "1", "Content-Type": "audio/wav"}
ROOT = Path(__file__).resolve().parents[2]


def paths(router):
    return {route.path for route in router.routes}


def warnings_in(caplog):
    return " ".join(r.getMessage() for r in caplog.records if r.levelno >= logging.WARNING)


@pytest.fixture
def env(tmp_path):
    return {"FEATURE_VOICE": "1", "VOICE_LEDGER_PATH": str(tmp_path / "ledger.json")}


def test_the_flag_name_is_exported():
    assert voice.FLAG == "FEATURE_VOICE"


def test_the_router_has_both_routes_when_everything_is_set(env):
    router = voice.build(env, FakeTranscriber())
    assert isinstance(router, APIRouter)
    assert paths(router) == PATHS


def test_the_flag_is_off_by_default(env):
    del env["FEATURE_VOICE"]
    assert paths(voice.build(env, FakeTranscriber())) == set()


@pytest.mark.parametrize("value", ["0", "", "false", "off", "yes", "2"])
def test_only_1_or_true_turns_the_flag_on(env, value):
    env["FEATURE_VOICE"] = value
    assert paths(voice.build(env, FakeTranscriber())) == set()


@pytest.mark.parametrize("transcriber", [None, FakeTranscriber()])
def test_with_the_flag_off_nothing_is_logged(env, caplog, transcriber):
    """The flag is off by default, so a quiet start is the normal case and must not look like a fault."""
    del env["FEATURE_VOICE"]
    with caplog.at_level(logging.WARNING, logger="extras.voice"):
        voice.build(env, transcriber)
    assert warnings_in(caplog) == ""


def test_only_the_given_environment_is_read(env, monkeypatch):
    for name, value in env.items():
        monkeypatch.setenv(name, value)
    assert paths(voice.build({}, FakeTranscriber())) == set()


def test_without_a_transcriber_the_router_is_empty_and_the_log_says_why(env, caplog):
    with caplog.at_level(logging.WARNING, logger="extras.voice"):
        router = voice.build(env, None)
    assert paths(router) == set()
    assert "transcriber" in warnings_in(caplog)


@pytest.mark.parametrize("name, value", [
    ("VOICE_LEDGER_PATH", None),
    ("VOICE_LEDGER_PATH", "relative/MARKER-3.json"),
    ("VOICE_LEDGER_PATH", "{tmp}/MARKER-3/ledger.json"),  # a folder that does not exist
    ("VOICE_LIMIT_USD", "123456"),
    ("VOICE_TIMEOUT_S", "9999999"),
])
def test_unusable_settings_keep_voice_off_and_the_log_names_the_setting_not_its_value(env, tmp_path, caplog, name, value):
    if value is None:
        del env[name]
    else:
        env[name] = value.replace("{tmp}", str(tmp_path))
    with caplog.at_level(logging.WARNING, logger="extras.voice"):
        router = voice.build(env, FakeTranscriber())
    assert paths(router) == set()
    text = warnings_in(caplog)
    assert name in text
    assert not any(marker in text for marker in ("MARKER-3", "123456", "9999999", str(tmp_path)))


def test_an_unexpected_error_while_reading_the_settings_is_not_swallowed(env, monkeypatch):
    """Only ConfigError is value-free by design. Anything else is a bug, and its message may hold a setting's value."""
    def broken(environ):
        raise ValueError("MARKER-4")
    monkeypatch.setattr(voice, "load", broken)
    with pytest.raises(ValueError):
        voice.build(env, FakeTranscriber())


def test_a_built_router_books_against_the_ledger_named_in_the_environment(env, make_wav, tmp_path):
    app = FastAPI()
    app.include_router(voice.build(env, FakeTranscriber("namaste")))
    with TestClient(app) as client:
        response = client.post("/api/voice/transcribe", content=make_wav(1.0), headers=OK)
    assert response.status_code == 200 and response.json()["transcript"] == "namaste"
    assert json.loads((tmp_path / "ledger.json").read_text())["spent_micro"] == 500  # worst case: 10 s at 50 micro-dollars


def test_the_settings_from_the_environment_reach_the_router(env, make_wav):
    env["VOICE_LIMIT_USD"] = "0.0004"  # 400 micro-dollars: less than the 500 booked for one short clip
    app = FastAPI()
    app.include_router(voice.build(env, FakeTranscriber()))
    with TestClient(app) as client:
        response = client.post("/api/voice/transcribe", content=make_wav(1.0), headers=OK)
    assert response.status_code == 503 and response.json()["error"]["code"] == "voice_off"


SPEECH = {"SPEECH_API_URL": "https://speech.invalid/v1/x", "SPEECH_MODEL": "model-1", "SPEECH_API_KEY": "K-SECRET-123"}


def import_voice(**settings):
    """Import the package in a fresh process and report its router. Core mounts voice.router, which is built once, when
    the package is imported, from the process environment. So this runs a new process with the real environment minus
    anything about voice or speech that it already holds, plus these settings. Nothing is called."""
    env = {k: v for k, v in os.environ.items() if not k.startswith(("SPEECH_", "VOICE_", "FEATURE_VOICE"))}
    env.update(settings)
    code = "import json, extras.voice as v; print(json.dumps(sorted(r.path for r in v.router.routes)))"
    run = subprocess.run([sys.executable, "-c", code], cwd=ROOT, env=env, capture_output=True, text=True, timeout=60)
    assert run.returncode == 0, run.stderr
    return json.loads(run.stdout), run.stderr


def test_the_exported_router_stays_empty_with_the_flag_on_but_no_speech_settings(tmp_path):
    """Without a speech service to call, every request would book budget for a call that cannot happen."""
    assert import_voice(FEATURE_VOICE="1", VOICE_LEDGER_PATH=str(tmp_path / "ledger.json"))[0] == []


@pytest.mark.parametrize("missing", sorted(SPEECH))
def test_the_exported_router_stays_empty_when_one_speech_setting_is_missing_and_the_log_names_it(tmp_path, missing):
    settings = {name: value for name, value in SPEECH.items() if name != missing}
    found, log_text = import_voice(FEATURE_VOICE="1", VOICE_LEDGER_PATH=str(tmp_path / "ledger.json"), **settings)
    assert found == []
    assert missing in log_text
    assert SPEECH["SPEECH_API_KEY"] not in log_text


def test_the_exported_router_stays_empty_with_the_speech_settings_but_the_flag_off(tmp_path):
    assert import_voice(VOICE_LEDGER_PATH=str(tmp_path / "ledger.json"), **SPEECH)[0] == []


def test_with_the_flag_off_half_set_speech_settings_are_not_complained_about():
    """Off is the normal state. A leftover setting must not make a quiet start look like a fault."""
    found, log_text = import_voice(SPEECH_API_URL=SPEECH["SPEECH_API_URL"])
    assert found == [] and log_text == ""


def test_the_exported_router_has_both_routes_with_the_flag_the_ledger_and_the_three_speech_settings(tmp_path):
    found, log_text = import_voice(FEATURE_VOICE="1", VOICE_LEDGER_PATH=str(tmp_path / "ledger.json"), **SPEECH)
    assert set(found) == PATHS
    assert log_text == ""

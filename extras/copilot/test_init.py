"""The package entry point: when the copilot router exists, and why it stays empty otherwise."""
import json
import logging
import os
import subprocess
import sys
from pathlib import Path

import pytest
from fastapi import APIRouter, FastAPI
from fastapi.testclient import TestClient

import extras.copilot as copilot
from contract.fixtures import FIXTURES, fixture_route
from extras.copilot import freshness
from extras.copilot.model import ScriptedModel, ToolCall, Turn
from extras.copilot.tools import TOOL_NAME

PATHS = {"/api/copilot"}
JSON = {"Content-Type": "application/json"}
ROOT = Path(__file__).resolve().parents[2]
CASE, RESULT = FIXTURES["two_banks_no_nominee"]
BODY = json.dumps({"case": CASE.model_dump(mode="json"), "question": "What is the position now?", "lang": "en"})
SENTENCE = "Nothing changes."


def paths(router):
    return {route.path for route in router.routes}


def warnings_in(caplog):
    return " ".join(r.getMessage() for r in caplog.records if r.levelno >= logging.WARNING)


def scripted():
    """A model that answers one question: it reads the case as it stands, then writes a sentence."""
    return ScriptedModel([Turn(tool_calls=(ToolCall("call-1", TOOL_NAME, {}),)), Turn(text=SENTENCE)])


def post(client, content=BODY):
    return client.post("/api/copilot", content=content, headers=JSON)


def app_for(*built):
    app = FastAPI()
    for router in built:
        app.include_router(router)
    return app


@pytest.fixture
def env():
    return {"FEATURE_COPILOT": "1"}


def test_the_flag_name_is_exported():
    assert copilot.FLAG == "FEATURE_COPILOT"


def test_the_router_has_the_route_when_everything_is_set(env):
    router = copilot.build(env, fixture_route, scripted())
    assert isinstance(router, APIRouter)
    assert paths(router) == PATHS


@pytest.mark.parametrize("value", ["1", "true", "TRUE", " 1 "])
def test_1_or_true_turns_the_flag_on(env, value):
    env["FEATURE_COPILOT"] = value
    assert paths(copilot.build(env, fixture_route, scripted())) == PATHS


def test_the_flag_is_off_by_default():
    assert paths(copilot.build({}, fixture_route, scripted())) == set()


@pytest.mark.parametrize("value", ["0", "", "false", "off", "yes", "2"])
def test_only_1_or_true_turns_the_flag_on(env, value):
    env["FEATURE_COPILOT"] = value
    assert paths(copilot.build(env, fixture_route, scripted())) == set()


@pytest.mark.parametrize("route_fn, model", [(None, None), (fixture_route, None), (None, scripted()), (fixture_route, scripted())])
def test_with_the_flag_off_nothing_is_logged(caplog, route_fn, model):
    """The flag is off by default, so a quiet start is the normal case and must not look like a fault."""
    with caplog.at_level(logging.WARNING, logger="extras.copilot"):
        copilot.build({}, route_fn, model)
    assert warnings_in(caplog) == ""


def test_only_the_given_environment_is_read(env, monkeypatch):
    for name, value in env.items():
        monkeypatch.setenv(name, value)
    assert paths(copilot.build({}, fixture_route, scripted())) == set()


@pytest.mark.parametrize("other", ["FEATURE_VOICE", "FEATURE_WHATIF", "FEATURE_COUNTER_SHEET", "FEATURE_GATHER"])
def test_another_extras_flag_does_not_turn_the_copilot_on(other):
    assert paths(copilot.build({other: "1"}, fixture_route, scripted())) == set()


def test_without_a_route_function_the_router_is_empty_and_the_log_says_why(env, caplog):
    with caplog.at_level(logging.WARNING, logger="extras.copilot"):
        router = copilot.build(env, None, scripted())
    assert paths(router) == set()
    text = warnings_in(caplog)
    assert "route function" in text and "model" not in text


def test_without_a_model_the_router_is_empty_and_the_log_says_why(env, caplog):
    with caplog.at_level(logging.WARNING, logger="extras.copilot"):
        router = copilot.build(env, fixture_route, None)
    assert paths(router) == set()
    text = warnings_in(caplog)
    assert "model" in text and "route function" not in text


def test_without_either_the_router_is_empty(env):
    assert paths(copilot.build(env, None, None)) == set()


@pytest.mark.parametrize("name, value", [
    ("COPILOT_PER_IP_PER_MIN", "123456"),
    ("COPILOT_PER_IP_PER_MIN", "0"),
    ("COPILOT_GLOBAL_PER_MIN", "MARKER-3"),
    ("COPILOT_MAX_STEPS", "MARKER-3"),
    ("COPILOT_MAX_TOOL_CALLS", "MARKER-3"),
    ("COPILOT_MAX_TOKENS", "MARKER-3"),
    ("COPILOT_TIMEOUT_S", "MARKER-3"),
    ("COPILOT_TRUSTED_PROXY_HOPS", "MARKER-3"),
])
def test_unusable_settings_keep_the_copilot_off_and_the_log_names_the_setting_not_its_value(env, caplog, name, value):
    env[name] = value
    with caplog.at_level(logging.WARNING, logger="extras.copilot"):
        router = copilot.build(env, fixture_route, scripted())
    assert paths(router) == set()
    text = warnings_in(caplog)
    assert name in text
    assert not any(marker in text for marker in ("MARKER-3", "123456"))


def test_an_unexpected_error_while_reading_the_settings_is_not_swallowed(env, monkeypatch):
    """Only ConfigError is value-free by design. Anything else is a bug, and its message may hold a setting's value."""
    def broken(environ):
        raise ValueError("MARKER-4")

    monkeypatch.setattr(copilot, "load", broken)
    with pytest.raises(ValueError):
        copilot.build(env, fixture_route, scripted())


def test_a_failure_while_making_the_router_is_not_swallowed_either(env, monkeypatch):
    def broken(cfg, route_fn, model, **named):
        raise RuntimeError("MARKER-5")

    monkeypatch.setattr(copilot, "make_router", broken)
    with pytest.raises(RuntimeError):
        copilot.build(env, fixture_route, scripted())


def test_a_built_router_answers_a_question_through_a_real_app(env):
    with TestClient(app_for(copilot.build(env, fixture_route, scripted()))) as client:
        response = post(client)
    body = response.json()
    assert response.status_code == 200
    assert body["answered"] is True and len(body["scenarios"]) == 1 and body["explanation"] == SENTENCE


def test_the_settings_from_the_environment_reach_the_router(env):
    env["COPILOT_PER_IP_PER_MIN"] = "1"
    with TestClient(app_for(copilot.build(env, fixture_route, scripted()))) as client:
        statuses = [post(client).status_code for _ in range(2)]
    assert statuses == [200, 429]


def test_the_limit_on_all_visitors_together_reaches_the_router(env):
    env["COPILOT_GLOBAL_PER_MIN"] = "1"
    env["COPILOT_PER_IP_PER_MIN"] = "1000"
    with TestClient(app_for(copilot.build(env, fixture_route, scripted()))) as client:
        statuses = [post(client).status_code for _ in range(2)]
    assert statuses == [200, 429]


def test_the_most_the_model_may_write_reaches_the_model(env):
    env["COPILOT_MAX_TOKENS"] = "250"
    model = scripted()
    with TestClient(app_for(copilot.build(env, fixture_route, model))) as client:
        post(client)
    assert [call.max_tokens for call in model.calls] == [250, 250]


class Unsupported(ValueError):
    """Stands in for the engine's own error; the extras never import the engine."""


def raising(error):
    def route_fn(case):
        raise error

    return route_fn


def answer_for(env, route_fn, **named):
    with TestClient(app_for(copilot.build(env, route_fn, scripted(), **named))) as client:
        response = post(client)
    return response.status_code, response.json()["error"]["code"]


def test_the_error_class_the_host_names_reaches_the_router(env):
    assert answer_for(env, raising(Unsupported("x")), no_route=(Unsupported,)) == (422, "no_route")


def test_an_error_the_host_has_not_named_is_a_failure_not_no_route(env):
    assert answer_for(env, raising(Unsupported("x"))) == (500, "copilot_failed")


def test_the_default_still_treats_the_stand_ins_missing_fixture_as_no_route(env):
    case = CASE.model_dump(mode="json")
    case["dispute"] = "yes"  # a valid case with no stored answer
    with TestClient(app_for(copilot.build(env, fixture_route, scripted()))) as client:
        response = post(client, json.dumps({"case": case, "question": "What is the position now?", "lang": "en"}))
    assert (response.status_code, response.json()["error"]["code"]) == (422, "no_route")


def test_something_that_is_not_an_error_class_is_not_swallowed_at_start_up(env):
    with pytest.raises(TypeError, match="exception class"):
        copilot.build(env, fixture_route, scripted(), no_route=7)


def test_a_route_function_that_cannot_be_called_is_not_swallowed_at_start_up(env):
    with pytest.raises(TypeError, match="route_fn"):
        copilot.build(env, "not callable", scripted())


def test_a_model_without_next_turn_is_not_swallowed_at_start_up(env):
    with pytest.raises(TypeError, match="next_turn"):
        copilot.build(env, fixture_route, object())


STATUS = {"live": {}, "hand": {"icici-policy": {"date": "2026-12-01", "how": "copy"}}}


def asks_for_the_list():
    return ScriptedModel([Turn(tool_calls=(ToolCall("f-1", freshness.TOOL_NAME, {}),)), Turn(text=SENTENCE)])


def test_the_status_the_host_gives_reaches_the_router_and_makes_the_list(env):
    model = asks_for_the_list()
    with TestClient(app_for(copilot.build(env, fixture_route, model, status=lambda: STATUS))) as client:
        body = post(client).json()
    assert body == {"answered": True, "scenarios": [], "freshness": freshness.report(STATUS, RESULT, []), "explanation": None}
    assert [spec["name"] for spec in model.calls[0].tools] == [TOOL_NAME, freshness.TOOL_NAME]


def test_without_a_status_the_model_is_offered_the_one_tool_it_always_had(env):
    model = scripted()
    with TestClient(app_for(copilot.build(env, fixture_route, model))) as client:
        post(client)
    assert [spec["name"] for spec in model.calls[0].tools] == [TOOL_NAME]


def test_a_status_that_cannot_be_called_is_not_swallowed_at_start_up(env):
    with pytest.raises(TypeError, match="status must be callable"):
        copilot.build(env, fixture_route, scripted(), status="not callable")


def test_a_status_with_the_flag_off_is_quiet_and_the_router_stays_empty():
    assert paths(copilot.build({}, fixture_route, scripted(), status=lambda: STATUS)) == set()


def test_with_the_flag_off_the_wiring_is_not_looked_at():
    assert paths(copilot.build({}, "not callable", object(), no_route=7)) == set()


def import_copilot(**settings):
    """Import the package in a fresh process and report its exported router and what it logged. Core mounts the router that
    `build` returns, so this one has no route function and no model to build from. The real environment is passed on minus
    anything about the copilot, plus these settings. Nothing is called."""
    env = {k: v for k, v in os.environ.items() if not k.startswith(("COPILOT_", "FEATURE_COPILOT"))}
    env.update(settings)
    code = "import json, extras.copilot as c; print(json.dumps(sorted(r.path for r in c.router.routes)))"
    run = subprocess.run([sys.executable, "-c", code], cwd=ROOT, env=env, capture_output=True, text=True, timeout=60)
    assert run.returncode == 0, run.stderr
    return json.loads(run.stdout), run.stderr


def test_the_exported_router_stays_empty_and_quiet_even_with_the_flag_on():
    """With the flag on, core builds the real router and mounts that one. A log line from the empty one would read as a fault."""
    assert import_copilot(FEATURE_COPILOT="1") == ([], "")


def test_the_exported_router_stays_empty_and_quiet_with_the_flag_off():
    assert import_copilot() == ([], "")

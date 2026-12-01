"""The package entry point: when the sheet router exists, and why it stays empty otherwise."""
import json
import logging
import os
import subprocess
import sys
from pathlib import Path
from urllib.parse import urlencode

import pytest
from fastapi import APIRouter, FastAPI
from fastapi.testclient import TestClient

import extras.counter_sheet as sheet
from contract.fixtures import FIXTURES, fixture_route
from extras.counter_sheet.render import render_sheet

PATHS = {"/api/sheet", "/api/sheet/style.css"}
FORM = {"Content-Type": "application/x-www-form-urlencoded"}
ROOT = Path(__file__).resolve().parents[2]
CASE, RESULT = FIXTURES["two_banks_no_nominee"]


def paths(router):
    return {route.path for route in router.routes}


def warnings_in(caplog):
    return " ".join(r.getMessage() for r in caplog.records if r.levelno >= logging.WARNING)


def post(client):
    return client.post("/api/sheet", content=urlencode({"case": CASE.model_dump_json(), "lang": "en"}), headers=FORM)


@pytest.fixture
def env():
    return {"FEATURE_COUNTER_SHEET": "1"}


def test_the_flag_name_is_exported():
    assert sheet.FLAG == "FEATURE_COUNTER_SHEET"


def test_the_router_has_both_routes_when_everything_is_set(env):
    router = sheet.build(env, fixture_route)
    assert isinstance(router, APIRouter)
    assert paths(router) == PATHS


def test_the_flag_is_off_by_default():
    assert paths(sheet.build({}, fixture_route)) == set()


@pytest.mark.parametrize("value", ["0", "", "false", "off", "yes", "2"])
def test_only_1_or_true_turns_the_flag_on(env, value):
    env["FEATURE_COUNTER_SHEET"] = value
    assert paths(sheet.build(env, fixture_route)) == set()


@pytest.mark.parametrize("route_fn", [None, fixture_route])
def test_with_the_flag_off_nothing_is_logged(caplog, route_fn):
    """The flag is off by default, so a quiet start is the normal case and must not look like a fault."""
    with caplog.at_level(logging.WARNING, logger="extras.counter_sheet"):
        sheet.build({}, route_fn)
    assert warnings_in(caplog) == ""


def test_only_the_given_environment_is_read(env, monkeypatch):
    for name, value in env.items():
        monkeypatch.setenv(name, value)
    assert paths(sheet.build({}, fixture_route)) == set()


def test_the_voice_flag_does_not_turn_the_sheet_on():
    assert paths(sheet.build({"FEATURE_VOICE": "1"}, fixture_route)) == set()


def test_without_a_route_function_the_router_is_empty_and_the_log_says_why(env, caplog):
    with caplog.at_level(logging.WARNING, logger="extras.counter_sheet"):
        router = sheet.build(env, None)
    assert paths(router) == set()
    assert "route function" in warnings_in(caplog)


@pytest.mark.parametrize("name, value", [
    ("SHEET_PER_IP_PER_MIN", "123456"),
    ("SHEET_PER_IP_PER_MIN", "0"),
    ("SHEET_PER_IP_PER_MIN", "MARKER-3"),
    ("SHEET_TRUSTED_PROXY_HOPS", "99"),
    ("SHEET_TRUSTED_PROXY_HOPS", "MARKER-3"),
])
def test_unusable_settings_keep_the_sheet_off_and_the_log_names_the_setting_not_its_value(env, caplog, name, value):
    env[name] = value
    with caplog.at_level(logging.WARNING, logger="extras.counter_sheet"):
        router = sheet.build(env, fixture_route)
    assert paths(router) == set()
    text = warnings_in(caplog)
    assert name in text
    assert not any(marker in text for marker in ("MARKER-3", "123456", "99"))


def test_an_unexpected_error_while_reading_the_settings_is_not_swallowed(env, monkeypatch):
    """Only ConfigError is value-free by design. Anything else is a bug, and its message may hold a setting's value."""
    def broken(environ):
        raise ValueError("MARKER-4")

    monkeypatch.setattr(sheet, "load", broken)
    with pytest.raises(ValueError):
        sheet.build(env, fixture_route)


def test_a_failure_while_making_the_router_is_not_swallowed_either(env, monkeypatch):
    """A missing stylesheet must stop start-up, not leave a sheet that prints unstyled."""
    def broken(cfg, route_fn, **named):
        raise FileNotFoundError("sheet.css")

    monkeypatch.setattr(sheet, "make_router", broken)
    with pytest.raises(FileNotFoundError):
        sheet.build(env, fixture_route)


def test_a_built_router_serves_the_sheet_through_a_real_app(env):
    app = FastAPI()
    app.include_router(sheet.build(env, fixture_route))
    with TestClient(app) as client:
        response = post(client)
    assert response.status_code == 200 and response.text == render_sheet(RESULT, "en")


def test_the_settings_from_the_environment_reach_the_router(env):
    env["SHEET_PER_IP_PER_MIN"] = "1"
    app = FastAPI()
    app.include_router(sheet.build(env, fixture_route))
    with TestClient(app) as client:
        statuses = [post(client).status_code for _ in range(2)]
    assert statuses == [200, 429]


class Unsupported(ValueError):
    """Stands in for the engine's own error; the extras never import the engine."""


def raising(error):
    def route_fn(case):
        raise error

    return route_fn


def answer_for(env, route_fn, **named):
    app = FastAPI()
    app.include_router(sheet.build(env, route_fn, **named))
    with TestClient(app) as client:
        response = post(client)
    return response.status_code, response.json()["error"]["code"]


def test_the_error_class_the_host_names_reaches_the_router(env):
    assert answer_for(env, raising(Unsupported("x")), no_route=(Unsupported,)) == (422, "no_route")


def test_an_error_the_host_has_not_named_is_a_failure_not_no_route(env):
    assert answer_for(env, raising(Unsupported("x"))) == (500, "sheet_failed")


def test_the_default_still_treats_the_stand_ins_missing_fixture_as_no_route(env):
    case = FIXTURES["two_banks_no_nominee"][0].model_dump(mode="json")
    case["dispute"] = "yes"  # a valid case with no stored answer
    app = FastAPI()
    app.include_router(sheet.build(env, fixture_route))
    with TestClient(app) as client:
        response = client.post("/api/sheet", content=urlencode({"case": json.dumps(case), "lang": "en"}), headers=FORM)
    assert (response.status_code, response.json()["error"]["code"]) == (422, "no_route")


def test_something_that_is_not_an_error_class_is_not_swallowed_at_start_up(env):
    with pytest.raises(TypeError, match="exception class"):
        sheet.build(env, fixture_route, no_route=7)


def test_with_the_flag_off_the_error_classes_are_not_looked_at():
    assert paths(sheet.build({}, fixture_route, no_route=7)) == set()


def test_the_exported_router_stays_empty_and_quiet_even_with_the_flag_on():
    """Core mounts the router with build(os.environ, engine_route). The exported one has no route function, so it
    must have no routes, and it must say nothing: with the flag on, a line saying the sheet is off would sit in the
    host's log beside a sheet that is on (seen in a container run, 1 Dec 2026)."""
    env = {**os.environ, "FEATURE_COUNTER_SHEET": "1"}
    code = "import json, extras.counter_sheet as s; print(json.dumps(sorted(r.path for r in s.router.routes)))"
    run = subprocess.run([sys.executable, "-c", code], cwd=ROOT, env=env, capture_output=True, text=True, timeout=60)
    assert run.returncode == 0, run.stderr
    assert json.loads(run.stdout) == []
    assert run.stderr == ""

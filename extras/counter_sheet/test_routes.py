"""The sheet's two endpoints, driven through a real FastAPI app with an in-process client and stand-in route functions."""
import asyncio
import json
import logging
from contextlib import ExitStack
from dataclasses import replace
from urllib.parse import urlencode

import httpx
import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient
from starlette.requests import Request

from contract.fixtures import FIXTURES, NoFixture, fixture_route
from contract.models import Case
from extras.counter_sheet import routes
from extras.counter_sheet.config import SheetConfig
from extras.counter_sheet.render import STYLE_URL, render_sheet
from extras.counter_sheet.routes import CSS_PATH, ERRORS, MAX_BODY, TooLarge, make_router, read_body
from extras.counter_sheet.test_checked import CHECKS

URL = "/api/sheet"
CSS = "/api/sheet/style.css"
FORM = {"Content-Type": "application/x-www-form-urlencoded"}
CONTRACT = {  # error code -> HTTP status
    "bad_request": 400, "too_large": 413, "rate_limited": 429, "no_route": 422, "sheet_failed": 500,
}
CSP = "default-src 'none'; style-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'"
FIRST = "two_banks_no_nominee"
CASE, RESULT = FIXTURES[FIRST]
MARKER = "marker-4271"  # distinctive text put into requests and failures, to look for in replies and logs; lowercase so it is also a valid account id


class Spy:
    """A route function that remembers every case it is given and answers with a stored result (or raises)."""

    def __init__(self, result=RESULT, error=None):
        self.calls, self.result, self.error = [], result, error

    def __call__(self, case):
        self.calls.append(case)
        if self.error is not None:
            raise self.error
        return self.result


class Unsupported(ValueError):
    """Stands in for the engine's own "no sourced answer for this case" error. The extras never import the engine, so
    the host that mounts the router names that class itself."""


def form(case=None, lang="en"):
    return urlencode({"case": CASE.model_dump_json() if case is None else case, "lang": lang})


def post(client, body, *, headers=FORM, params=None):
    return client.post(URL, content=body, headers=headers, params=params)


def forwarded(ip):
    return {**FORM, "X-Forwarded-For": ip}


def assert_error(response, code):
    assert response.status_code == CONTRACT[code]
    body = response.json()
    assert set(body) == {"error"} and set(body["error"]) == {"code", "message"}
    assert body["error"]["code"] == code
    assert isinstance(body["error"]["message"], str) and body["error"]["message"]
    assert response.headers["cache-control"] == "no-store"


def stream_upload(client, headers, pieces=8, piece=16_384):
    """Post `pieces` pieces through the real ASGI interface and count how many of them the route pulled in."""
    pulled = []

    async def body():
        for _ in range(pieces):
            pulled.append(1)
            yield b"x" * piece

    async def send():
        async with httpx.AsyncClient(transport=httpx.ASGITransport(app=client.app), base_url="http://test") as sender:
            return await sender.post(URL, content=body(), headers=headers)

    return asyncio.run(send()), len(pulled)


@pytest.fixture
def make_client():
    with ExitStack() as stack:
        def make(route_fn=fixture_route, *, no_route=None, status=None, **changes):
            named = {**({} if no_route is None else {"no_route": no_route}), **({} if status is None else {"status": status})}
            app = FastAPI()
            app.include_router(make_router(replace(SheetConfig(), **changes), route_fn, **named))
            return stack.enter_context(TestClient(app))

        yield make


def non_fixture_case():
    """A valid case the stand-in route function has no stored answer for."""
    data = CASE.model_dump(mode="json")
    data["dispute"] = "yes"
    case = Case.model_validate(data)
    with pytest.raises(NoFixture):
        fixture_route(case)
    return case


def largest_case():
    """The biggest case the contract allows: twelve accounts with 32-character ids, every field set, five out-of-scope entries."""
    data = CASE.model_dump(mode="json")
    account = data["accounts"][0]
    data["accounts"] = [
        {**account, "id": f"{'a' * 30}{n:02d}", "balance": {"low": 10**12, "high": 10**12}} for n in range(12)
    ]
    data["out_of_scope"] = ["current_account", "locker", "safe_custody", "loan", "other"]
    return Case.model_validate(data)


# --- the day each file was last checked ---

def test_a_sheet_made_with_the_daily_read_carries_the_days_it_names(make_client):
    r = post(make_client(status=lambda: CHECKS), form())
    assert r.status_code == 200 and "cite-checked" in r.text
    assert r.text == render_sheet(RESULT, "en", CHECKS)


def test_the_daily_read_is_asked_for_at_every_sheet_and_not_for_a_request_that_makes_none(make_client):
    status, asked = {"live": {"sbi-forms": {"date": "2026-12-03", "bad": [], "unread": []}}}, []
    client = make_client(status=lambda: asked.append(1) or status)
    first = post(client, form()).text
    status["live"]["sbi-forms"]["date"] = "2026-12-04"  # the next day's reading
    second = post(client, form()).text
    assert "Checked 2026-12-03" in first and "Checked 2026-12-04" in second and "Checked 2026-12-03" not in second
    assert len(asked) == 2
    assert post(client, "case=x&lang=en").status_code == 400 and len(asked) == 2  # a request that is turned away never asks


def test_a_daily_read_that_fails_does_not_stop_the_sheet_and_is_logged_by_type_only(make_client, caplog):
    def broken():
        raise RuntimeError(MARKER)

    with caplog.at_level(logging.DEBUG):
        r = post(make_client(status=broken), form())
    assert r.status_code == 200 and r.text == render_sheet(RESULT, "en")
    assert "RuntimeError" in caplog.text and MARKER not in caplog.text


def test_a_daily_read_that_gives_nonsense_gives_the_sheet_it_always_gave(make_client):
    for nonsense in (None, 5, "live", [], {"live": 5}):
        assert post(make_client(status=lambda nonsense=nonsense: nonsense), form()).text == render_sheet(RESULT, "en")


# --- the error table ---

def test_the_error_table_matches_the_contract():
    assert {code: status for code, (status, _) in ERRORS.items()} == CONTRACT
    messages = [message for _, message in ERRORS.values()]
    assert all(isinstance(m, str) and m for m in messages) and len(set(messages)) == len(messages)


# --- the sheet ---

@pytest.mark.parametrize("lang", ["en", "hi"])
@pytest.mark.parametrize("name", list(FIXTURES))
def test_a_fixture_case_gets_the_sheet_the_renderer_makes_for_its_result(make_client, name, lang):
    case, result = FIXTURES[name]
    spy = Spy(result)
    r = post(make_client(spy), form(case.model_dump_json(), lang))
    assert r.status_code == 200
    assert r.text == render_sheet(result, lang)
    assert spy.calls == [case]  # the route function got exactly the case that was posted


@pytest.mark.parametrize("name", list(FIXTURES))
def test_the_stand_in_route_function_answers_every_fixture(make_client, name):
    case, result = FIXTURES[name]
    assert post(make_client(), form(case.model_dump_json())).text == render_sheet(result, "en")


def test_the_success_reply_is_html_with_a_strict_policy_and_is_not_stored(make_client):
    r = post(make_client(), form())
    assert r.headers["content-type"] == "text/html; charset=utf-8"
    assert r.headers["content-security-policy"] == CSP
    assert r.headers["x-content-type-options"] == "nosniff"
    assert r.headers["referrer-policy"] == "no-referrer"
    assert r.headers["cache-control"] == "no-store"


def test_the_policy_lets_the_page_load_only_its_own_stylesheet():
    assert STYLE_URL == CSS  # the page links the stylesheet at the path this router serves
    assert "style-src 'self'" in CSP and "script-src" not in CSP and "default-src 'none'" in CSP


def test_fields_may_come_in_either_order(make_client):
    body = urlencode({"lang": "hi", "case": CASE.model_dump_json()})
    assert post(make_client(), body).text == render_sheet(RESULT, "hi")


def test_the_largest_valid_case_fits_the_size_limit_and_is_accepted(make_client):
    case = largest_case()
    body = form(case.model_dump_json())
    assert len(body) < MAX_BODY
    spy = Spy()
    assert post(make_client(spy), body).status_code == 200
    assert spy.calls == [case]


# --- the form ---

def field(**fields):
    return urlencode(fields)


STRICT_FORMS = {
    "empty body": "",
    "no lang": field(case=CASE.model_dump_json()),
    "no case": field(lang="en"),
    "an extra field": field(case=CASE.model_dump_json(), lang="en", x="1"),
    "case twice": urlencode([("case", CASE.model_dump_json()), ("case", CASE.model_dump_json())]),
    "lang twice": urlencode([("lang", "en"), ("lang", "hi")]),
    "names without values": "case&lang",
    "a bare ampersand pair": "&&",
    "a trailing ampersand": form() + "&",
    "a semicolon as separator": form().replace("&", ";"),
    "a different name": field(Case=CASE.model_dump_json(), lang="en"),
}


@pytest.mark.parametrize("name", list(STRICT_FORMS))
def test_only_a_form_with_exactly_case_and_lang_is_accepted(make_client, name):
    spy = Spy()
    assert_error(post(make_client(spy), STRICT_FORMS[name]), "bad_request")
    assert spy.calls == []


@pytest.mark.parametrize("lang", ["fr", "EN", "Hi", "", " en", "en ", "en\n", "english", "hi,en", "en" + chr(0)])
def test_only_en_and_hi_are_languages(make_client, lang):
    spy = Spy()
    assert_error(post(make_client(spy), form(lang=lang)), "bad_request")
    assert spy.calls == []


def altered(**changes):
    """The fixture case as JSON text with some top-level fields replaced."""
    return json.dumps({**CASE.model_dump(mode="json"), **changes})


def with_account(**changes):
    """The fixture case as JSON text with the first account's fields replaced."""
    data = CASE.model_dump(mode="json")
    data["accounts"][0].update(changes)
    return json.dumps(data)


def with_second_account_id_of_the_first():
    data = CASE.model_dump(mode="json")
    data["accounts"][1]["id"] = data["accounts"][0]["id"]
    return json.dumps(data)


BAD_CASES = {
    "empty": "",
    "not json": "not json",
    "an open brace": "{",
    "a list": "[]",
    "null": "null",
    "a number": "123",
    "a string": '"x"',
    "an empty object": "{}",
    "no accounts": '{"accounts": []}',
    "truncated": CASE.model_dump_json()[:-5],
    "an extra field": CASE.model_dump_json()[:-1] + ',"extra":1}',
    "an unknown bank": CASE.model_dump_json().replace('"sbi"', '"axis"', 1),
    "a value outside its choices": altered(will="maybe"),
    "a negative balance": with_account(balance={"low": -1, "high": None}),
    "a fractional balance": with_account(balance={"low": 1.5, "high": None}),
    "a high below the low": with_account(balance={"low": 10, "high": 5}),
    "a duplicate account id": with_second_account_id_of_the_first(),
}


@pytest.mark.parametrize("name", list(BAD_CASES))
def test_a_case_the_contract_refuses_is_a_bad_request_and_never_reaches_the_route_function(make_client, name):
    spy = Spy()
    assert_error(post(make_client(spy), form(BAD_CASES[name])), "bad_request")
    assert spy.calls == []


def test_the_bad_case_that_is_built_by_string_replace_really_differs_from_the_good_one():
    # Guards the table above: a replace() that matched nothing would leave a valid case that is wrongly expected to fail.
    assert BAD_CASES["an unknown bank"] != CASE.model_dump_json()
    assert BAD_CASES["an extra field"].count('"extra"') == 1


def test_deeply_nested_json_is_a_bad_request_not_a_crash(make_client):
    nested = "[" * 16_000 + "]" * 16_000
    body = "case=" + nested + "&lang=en"  # brackets are legal unescaped in a form body, so this stays under the size limit
    assert len(body) < MAX_BODY
    assert_error(post(make_client(), body), "bad_request")


@pytest.mark.parametrize(
    "body",
    [b"case=\xff&lang=en", "case=%ff&lang=en".encode(), "case=café&lang=en".encode(), b"case=%c3%28&lang=en"],
    ids=["a raw high byte", "invalid percent-escaped utf-8", "raw non-ascii text", "a broken two-byte sequence"],
)
def test_bytes_that_are_not_a_plain_ascii_form_are_refused(make_client, body):
    assert_error(post(make_client(), body), "bad_request")


# --- the media type and the query ---

@pytest.mark.parametrize(
    "headers",
    [
        {"Content-Type": "application/json"},
        {"Content-Type": "text/plain"},
        {"Content-Type": "multipart/form-data; boundary=x"},
        {"Content-Type": "application/x-www-form-urlencoded2"},
        {"Content-Type": "application/x-www-form"},
        {},
    ],
    ids=["json", "plain text", "multipart", "a longer subtype", "a shorter subtype", "none"],
)
def test_only_a_urlencoded_form_is_accepted(make_client, headers):
    spy = Spy()
    assert_error(post(make_client(spy), form(), headers=headers), "bad_request")
    assert spy.calls == []


@pytest.mark.parametrize(
    "content_type",
    ["Application/X-WWW-Form-Urlencoded", " application/x-www-form-urlencoded ", "application/x-www-form-urlencoded; charset=UTF-8"],
)
def test_the_media_type_is_compared_without_parameters_case_or_surrounding_spaces(make_client, content_type):
    assert post(make_client(), form(), headers={"Content-Type": content_type}).status_code == 200


@pytest.mark.parametrize("params", [{"x": "1"}, {"lang": "en"}, {"case": CASE.model_dump_json()}])
def test_a_query_string_is_refused(make_client, params):
    assert_error(post(make_client(), form(), params=params), "bad_request")


# --- the size limit ---

def test_a_body_of_exactly_the_limit_is_read_and_judged_on_its_content(make_client):
    assert_error(post(make_client(), b"x" * MAX_BODY), "bad_request")


def test_a_body_one_byte_over_the_limit_is_too_large(make_client):
    assert_error(post(make_client(), b"x" * (MAX_BODY + 1)), "too_large")


def test_size_is_judged_before_the_form_is_parsed(make_client):
    # A parse would say bad_request for the extra field; the size limit applies first.
    assert_error(post(make_client(), form() + "&x=" + "y" * MAX_BODY), "too_large")


def chunked(*chunks):
    messages = iter([{"type": "http.request", "body": c, "more_body": i < len(chunks) - 1} for i, c in enumerate(chunks)])

    async def receive():
        return next(messages)

    return Request({"type": "http", "headers": []}, receive)


def endless(chunk, seen):
    async def receive():
        seen.append(1)
        return {"type": "http.request", "body": chunk, "more_body": True}

    return Request({"type": "http", "headers": []}, receive)


def test_read_body_joins_the_chunks():
    assert asyncio.run(read_body(chunked(b"ab", b"cd", b"e"), 10)) == b"abcde"


def test_read_body_stops_reading_once_the_limit_is_passed():
    seen = []
    with pytest.raises(TooLarge):
        asyncio.run(read_body(endless(b"x" * 16_384, seen), MAX_BODY))
    assert len(seen) == 3  # two chunks fit exactly; the third crosses the limit and the reading stops


def test_read_body_accepts_exactly_the_limit_and_refuses_one_byte_more():
    assert asyncio.run(read_body(chunked(b"x" * 10), 10)) == b"x" * 10
    with pytest.raises(TooLarge):
        asyncio.run(read_body(chunked(b"x" * 11), 10))


def test_the_route_stops_reading_the_upload_once_the_cap_is_passed(make_client):
    response, pulled = stream_upload(make_client(), FORM)
    assert_error(response, "too_large")
    assert pulled == 3  # of eight 16 KB pieces: two fit in 32,768 bytes, the third crosses the limit and the reading stops


@pytest.mark.parametrize("headers", [{"Content-Type": "application/json"}, {}], ids=["wrong type", "no type"])
def test_the_upload_is_not_read_at_all_when_the_media_type_is_refused(make_client, headers):
    response, pulled = stream_upload(make_client(), headers)
    assert_error(response, "bad_request")
    assert pulled == 0


def test_the_upload_is_not_read_at_all_when_the_client_is_over_its_limit(make_client):
    client = make_client(per_ip_per_min=1)
    first, _ = stream_upload(client, FORM, pieces=1)  # uses the one request this client is allowed
    assert_error(first, "bad_request")
    response, pulled = stream_upload(client, FORM)
    assert_error(response, "rate_limited")
    assert pulled == 0


# --- what goes wrong behind the route ---

def test_a_case_the_stand_in_has_no_answer_for_is_no_route(make_client):
    case = non_fixture_case()
    r = post(make_client(), form(case.model_dump_json()))
    assert_error(r, "no_route")
    assert r.status_code == 422


def test_the_engines_own_error_is_sheet_failed_unless_the_host_names_it(make_client):
    # It is a ValueError, and so is pydantic's ValidationError, so "any ValueError" cannot mean "no route" by default.
    assert_error(post(make_client(Spy(error=Unsupported(MARKER))), form()), "sheet_failed")


@pytest.mark.parametrize(
    "no_route", [(Unsupported,), Unsupported, (KeyError, Unsupported)], ids=["tuple", "single class", "two classes"]
)
def test_an_error_the_host_names_is_no_route_with_the_fixed_message(make_client, no_route):
    r = post(make_client(Spy(error=Unsupported(MARKER)), no_route=no_route), form())
    assert_error(r, "no_route")
    assert r.json()["error"]["message"] == ERRORS["no_route"][1] and MARKER not in r.text


@pytest.mark.parametrize(
    "error", [ValueError(MARKER), LookupError(MARKER), NoFixture(MARKER), RuntimeError(MARKER)], ids=lambda e: type(e).__name__
)
def test_naming_an_error_names_only_it_and_replaces_the_default(make_client, error):
    # The named error's parent class, an unrelated error and the stand-in's own NoFixture are failures once the host names its own.
    assert_error(post(make_client(Spy(error=error), no_route=(Unsupported,)), form()), "sheet_failed")


def test_an_empty_tuple_means_nothing_is_no_route(make_client):
    assert_error(post(make_client(Spy(error=NoFixture(MARKER)), no_route=()), form()), "sheet_failed")


@pytest.mark.parametrize(
    "no_route",
    ["Unsupported", Unsupported(MARKER), 7, None, [Unsupported], (Unsupported, "x"), (int,), (KeyboardInterrupt,)],
    ids=["string", "instance", "number", "none", "list", "string in a tuple", "not an error class", "not an Exception"],
)
def test_something_that_is_not_an_error_class_stops_start_up(no_route):
    with pytest.raises(TypeError, match="exception class"):
        make_router(SheetConfig(), Spy(), no_route=no_route)


@pytest.mark.parametrize(
    "error",
    [LookupError(MARKER), KeyError(MARKER), RuntimeError(MARKER), ValueError(MARKER), Exception(MARKER)],
    ids=lambda e: type(e).__name__,
)
def test_any_other_failure_in_the_route_function_is_sheet_failed(make_client, error):
    # LookupError is the parent of NoFixture; only NoFixture itself may mean "no route".
    assert_error(post(make_client(Spy(error=error)), form()), "sheet_failed")


@pytest.mark.parametrize("result", [None, {}, "text", 7, [RESULT], CASE], ids=["none", "dict", "str", "int", "list", "a case"])
def test_a_route_function_that_does_not_return_a_result_is_sheet_failed(make_client, result):
    assert_error(post(make_client(Spy(result=result)), form()), "sheet_failed")


def test_a_failure_in_the_renderer_is_sheet_failed(make_client, monkeypatch):
    def broken(result, lang, checks=None):
        raise RuntimeError(MARKER)

    monkeypatch.setattr(routes, "render_sheet", broken)
    assert_error(post(make_client(), form()), "sheet_failed")


def test_a_failed_request_does_not_stop_the_next_one(make_client):
    client = make_client(Spy(error=RuntimeError(MARKER)))
    assert_error(post(client, form()), "sheet_failed")
    assert_error(post(client, form()), "sheet_failed")  # still answering, not crashed or wedged


# --- logs ---

def case_with_account_id(account_id):
    data = CASE.model_dump(mode="json")
    data["accounts"][0]["id"] = account_id
    return Case.model_validate(data)


SCENARIOS = {  # name: (route function, config changes, body, headers)
    "success": (Spy(), {}, form(case_with_account_id(MARKER).model_dump_json()), FORM),
    "bad form": (Spy(), {}, f"case={MARKER}", FORM),
    "bad lang": (Spy(), {}, form(lang=MARKER), FORM),
    "bad case": (Spy(), {}, form(f'{{"{MARKER}": 1}}'), FORM),
    "bad media type": (Spy(), {}, form(), {"Content-Type": f"application/{MARKER}"}),
    "too large": (Spy(), {}, f"case={MARKER}" + "x" * MAX_BODY, FORM),
    "no route": (Spy(error=NoFixture(MARKER)), {}, form(), FORM),
    "named no route": (Spy(error=Unsupported(MARKER)), {"no_route": (Unsupported,)}, form(), FORM),
    "route failure": (Spy(error=RuntimeError(MARKER)), {}, form(), FORM),
    "bad result": (Spy(result={"x": MARKER}), {}, form(), FORM),
    "rate limited": (Spy(), {"per_ip_per_min": 1}, "case=" + MARKER, FORM),
}


@pytest.mark.parametrize("name", list(SCENARIOS))
def test_nothing_from_the_request_or_from_a_failure_message_reaches_the_logs_or_an_error_reply(make_client, caplog, name):
    route_fn, changes, body, headers = SCENARIOS[name]
    client = make_client(route_fn, **changes)
    with caplog.at_level(logging.DEBUG):
        replies = [post(client, body, headers=headers) for _ in range(2)]
    assert MARKER not in caplog.text
    for r in replies:
        if r.status_code != 200:
            assert MARKER not in r.text


def test_a_failure_is_logged_by_exception_type_only(make_client, caplog):
    with caplog.at_level(logging.DEBUG):
        post(make_client(Spy(error=RuntimeError(MARKER))), form())
    assert "RuntimeError" in caplog.text and MARKER not in caplog.text


def test_a_no_route_answer_is_logged_by_exception_type_only(make_client, caplog):
    """The type name shows in the log when a host names a class that is too broad, as ValidationError would be."""
    with caplog.at_level(logging.DEBUG):
        post(make_client(Spy(error=Unsupported(MARKER)), no_route=(Unsupported,)), form())
    assert "Unsupported" in caplog.text and MARKER not in caplog.text


def test_a_renderer_failure_is_logged_by_exception_type_only(make_client, caplog, monkeypatch):
    def broken(result, lang, checks=None):
        raise KeyError(MARKER)

    monkeypatch.setattr(routes, "render_sheet", broken)
    with caplog.at_level(logging.DEBUG):
        post(make_client(), form())
    assert "KeyError" in caplog.text and MARKER not in caplog.text


# --- rate limits ---

def test_a_client_over_its_per_minute_limit_gets_429_with_retry_after(make_client):
    spy = Spy()
    client = make_client(spy, per_ip_per_min=2)
    assert [post(client, form()).status_code for _ in range(2)] == [200, 200]
    r = post(client, form())
    assert_error(r, "rate_limited")
    assert 1 <= int(r.headers["retry-after"]) <= 60
    assert len(spy.calls) == 2  # the refused request never reached the route function


def test_the_limit_counts_every_request_even_invalid_ones(make_client):
    client = make_client(per_ip_per_min=2)
    for _ in range(2):
        assert_error(post(client, "nonsense"), "bad_request")
    assert_error(post(client, form()), "rate_limited")


def test_each_forwarded_client_has_its_own_limit_when_a_proxy_is_trusted(make_client):
    client = make_client(per_ip_per_min=1, trusted_hops=1)
    assert post(client, form(), headers=forwarded("203.0.113.1")).status_code == 200
    assert post(client, form(), headers=forwarded("203.0.113.2")).status_code == 200
    assert_error(post(client, form(), headers=forwarded("203.0.113.1")), "rate_limited")


def test_a_forged_forwarding_header_buys_no_fresh_limit_without_a_trusted_proxy(make_client):
    client = make_client(per_ip_per_min=1)
    assert post(client, form(), headers=forwarded("203.0.113.1")).status_code == 200
    assert_error(post(client, form(), headers=forwarded("203.0.113.2")), "rate_limited")


# --- the stylesheet ---

def test_the_stylesheet_is_served_as_css_exactly_as_the_file_has_it(tmp_path):
    css = tmp_path / "sheet.css"
    css.write_bytes(b"body { color: #000; }\n")
    app = FastAPI()
    app.include_router(make_router(SheetConfig(), fixture_route, css_path=css))
    with TestClient(app) as client:
        r = client.get(CSS)
    assert r.status_code == 200 and r.content == b"body { color: #000; }\n"
    assert r.headers["content-type"] == "text/css; charset=utf-8"
    assert r.headers["x-content-type-options"] == "nosniff"
    assert r.headers["cache-control"] == "no-store"


def test_the_stylesheet_that_ships_is_the_one_served_by_default(make_client):
    r = make_client().get(CSS)
    assert r.status_code == 200 and r.content == CSS_PATH.read_bytes()
    assert b"@page" in r.content  # a print document: the page size and margins live in the stylesheet


def test_a_missing_stylesheet_stops_start_up_instead_of_failing_on_the_first_request(tmp_path):
    with pytest.raises(FileNotFoundError):
        make_router(SheetConfig(), fixture_route, css_path=tmp_path / "missing.css")


def test_the_stylesheet_has_no_per_client_limit(make_client):
    # It is one small file held in memory. The README lists this as a known limit.
    client = make_client(per_ip_per_min=1)
    assert [client.get(CSS).status_code for _ in range(5)] == [200] * 5


def test_the_stylesheet_does_not_use_up_the_sheet_limit(make_client):
    client = make_client(per_ip_per_min=1)
    assert client.get(CSS).status_code == 200
    assert post(client, form()).status_code == 200


def test_the_stylesheet_takes_no_post(make_client):
    assert make_client().post(CSS, content=b"").status_code == 405


# --- the routes ---

def test_the_sheet_takes_post_only(make_client):
    r = make_client().get(URL)
    assert r.status_code == 405


def test_the_router_has_exactly_these_two_paths():
    router = make_router(SheetConfig(), fixture_route)
    assert {route.path for route in router.routes} == {URL, CSS}

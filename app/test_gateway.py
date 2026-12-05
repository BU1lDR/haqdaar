"""The model gateway client, tested against a stub HTTP server on this machine. ASCII only. No test reaches any other address (a guard
below fails one that tries) and no real key or address is used."""
import http.server
import json
import logging
import socket
import threading
import time
import traceback

import pytest

from app import gateway
from app.gateway import Gateway, GatewayError

KEY = "K-SECRET-123"
NOVA, HAIKU = gateway.MODELS
USAGE = {"inputTokens": 11, "outputTokens": 7, "totalTokens": 18, "cacheReadInputTokens": 3, "cacheWriteInputTokens": 5}
GOOD = {"output": {"message": {"role": "assistant", "content": [{"text": "hel"}, {"text": "lo"}]}}, "stopReason": "end_turn", "usage": USAGE}
ASK = [{"role": "user", "content": [{"text": "SECRET-QUESTION-MARKER"}]}]
PATH = "/v1/model/global.amazon.nova-2-lite-v1%3A0/converse"  # the first address tried, whatever the setting ends with
DOUBLE = "/v1" + PATH  # the second one, tried only when the setting itself ends in /v1
WRONG_PATH = '{"message":"Missing Authentication Token"}'


@pytest.fixture(autouse=True)
def only_this_machine(monkeypatch):
    real = socket.socket.connect

    def connect(self, address):
        if not (isinstance(address, tuple) and address[0] == "127.0.0.1"):
            raise AssertionError("network access attempted")
        return real(self, address)

    monkeypatch.setattr(socket.socket, "connect", connect)


class Clock:
    """A clock that only moves when the client sleeps: a retry's wait costs no real time and can be read back."""

    def __init__(self):
        self.now, self.sleeps = 0.0, []

    def __call__(self):
        return self.now

    def sleep(self, seconds):
        self.sleeps.append(seconds)
        self.now += seconds


def ok(body=GOOD, **headers):
    return 200, headers, json.dumps(body).encode()


def fail(status, text="", **headers):
    return status, headers, text.encode()


class Stub:
    """A tiny HTTP server on 127.0.0.1 (the system picks the port). It records every request and answers from a script: one
    (status, headers, body) per request, the last one repeating."""

    def __init__(self, *script):
        self.requests = []  # (method, path, headers, body)
        self.script = list(script) or [ok()]
        self.delay = 0.0  # seconds to wait before answering
        self.drip = None  # when set: seconds between single bytes of the body
        stub = self

        class Handler(http.server.BaseHTTPRequestHandler):
            def do_POST(self):
                body = self.rfile.read(int(self.headers.get("Content-Length", 0)))
                stub.requests.append((self.command, self.path, self.headers, body))
                status, headers, payload = stub.script[min(len(stub.requests), len(stub.script)) - 1]
                try:
                    time.sleep(stub.delay)
                    self.send_response(status)
                    for name, value in headers.items():
                        self.send_header(name, value)
                    if stub.drip is None:
                        self.send_header("Content-Length", str(len(payload)))
                    self.end_headers()
                    if stub.drip is None:
                        self.wfile.write(payload)
                    else:
                        for i in range(len(payload)):
                            self.wfile.write(payload[i:i + 1])
                            self.wfile.flush()
                            time.sleep(stub.drip)
                except OSError:
                    pass  # the client gave up and closed the connection

            do_GET = do_POST

            def log_message(self, *args):
                pass

        self.server = http.server.ThreadingHTTPServer(("127.0.0.1", 0), Handler)
        threading.Thread(target=self.server.serve_forever, kwargs={"poll_interval": 0.01}, daemon=True).start()

    @property
    def url(self):
        return f"http://127.0.0.1:{self.server.server_address[1]}"

    def close(self):
        self.server.shutdown()
        self.server.server_close()


@pytest.fixture
def make_stub():
    made = []

    def make(*script):
        made.append(Stub(*script))
        return made[-1]

    yield make
    for stub in made:
        stub.close()


def gate(stub, clock=None, path="", **kw):
    clock = clock or Clock()
    return Gateway(stub.url + path, KEY, sleep=clock.sleep, clock=clock, **kw)


def ask(g, model=NOVA):
    return g.converse(model, ASK, max_tokens=50)


def carries_no_earlier_error(error):
    return error.__cause__ is None and (error.__context__ is None or error.__suppress_context__)


# --- what a good call looks like -------------------------------------------------------------------------------------------------

def test_a_good_reply_is_read(make_stub):
    answer = ask(gate(make_stub(ok())))
    assert answer.text == "hello"
    assert answer.stop == "end_turn"
    assert answer.usage == USAGE
    assert answer.tool_uses == ()


def test_the_request_is_one_post_with_the_key_the_model_in_the_path_and_nothing_else(make_stub):
    stub = make_stub()
    tools = [{"toolSpec": {"name": "route"}}]
    gate(stub).converse(HAIKU, ASK, max_tokens=700, system=[{"text": "rules"}], tools=tools)
    (method, path, headers, body), = stub.requests
    assert method == "POST"
    assert path == "/v1/model/global.anthropic.claude-haiku-4-5-20251001-v1%3A0/converse"
    assert headers["x-api-key"] == KEY
    assert headers["content-type"] == "application/json"
    assert json.loads(body) == {"messages": ASK, "inferenceConfig": {"maxTokens": 700}, "system": [{"text": "rules"}], "toolConfig": {"tools": tools}}


@pytest.mark.parametrize("asked, sent", [(9000, 1500), (1501, 1500), (1500, 1500), (700, 700), (1, 1)])
def test_max_tokens_never_goes_over_the_gateways_cap(make_stub, asked, sent):
    stub = make_stub()
    gate(stub).converse(NOVA, ASK, max_tokens=asked)
    assert json.loads(stub.requests[0][3])["inferenceConfig"] == {"maxTokens": sent}


@pytest.mark.parametrize("bad", [0, -1, True, 7.5, "700", None])
def test_max_tokens_must_be_a_whole_number_of_at_least_one(make_stub, bad):
    stub = make_stub()
    with pytest.raises(ValueError):
        gate(stub).converse(NOVA, ASK, max_tokens=bad)
    assert stub.requests == []


def test_a_temperature_goes_in_the_inference_config_when_asked_for_and_is_left_out_otherwise(make_stub):
    stub = make_stub()
    g = gate(stub)
    g.converse(NOVA, ASK, max_tokens=50, temperature=0)
    g.converse(NOVA, ASK, max_tokens=50, temperature=0.5)
    g.converse(NOVA, ASK, max_tokens=50)
    assert [json.loads(r[3])["inferenceConfig"] for r in stub.requests] == [
        {"maxTokens": 50, "temperature": 0}, {"maxTokens": 50, "temperature": 0.5}, {"maxTokens": 50}]


@pytest.mark.parametrize("bad", [-0.1, 1.1, 2, True, "0", float("nan"), float("inf")])
def test_a_temperature_must_be_a_number_from_0_to_1(make_stub, bad):
    stub = make_stub()
    with pytest.raises(ValueError):
        gate(stub).converse(NOVA, ASK, max_tokens=50, temperature=bad)
    assert stub.requests == []


def test_request_sends_a_body_as_given_and_leaves_the_callers_copy_alone(make_stub):
    stub = make_stub()
    body = {"messages": ASK, "inferenceConfig": {"maxTokens": 9000}}  # the probe sends this on purpose, to see the gateway's own cap
    before = json.dumps(body, sort_keys=True)
    gate(stub).request(NOVA, body)
    assert json.loads(stub.requests[0][3]) == body
    assert json.dumps(body, sort_keys=True) == before


@pytest.mark.parametrize("model", ["", None, 5])
def test_the_model_must_be_a_name(make_stub, model):
    stub = make_stub()
    with pytest.raises(ValueError):
        gate(stub).request(model, {"messages": ASK})
    assert stub.requests == []


def test_the_key_header_can_be_left_out_for_the_probe(make_stub):
    stub = make_stub()
    gate(stub).request(NOVA, {"messages": ASK}, send_key=False)
    assert "x-api-key" not in stub.requests[0][2]


# --- the address: the setting may or may not end in /v1 ---------------------------------------------------------------------------

@pytest.mark.parametrize("suffix", ["", "/", "/v1", "/v1/"])
def test_the_first_try_goes_to_v1_model_whatever_the_setting_ends_with(make_stub, suffix):
    stub = make_stub()
    ask(gate(stub, path=suffix))
    assert [r[1] for r in stub.requests] == [PATH]


def test_a_wrong_path_is_tried_once_the_other_way_and_the_way_that_worked_is_kept(make_stub):
    stub = make_stub(fail(403, WRONG_PATH), ok(), ok(), fail(403, WRONG_PATH))
    g = gate(stub, path="/v1/")
    ask(g)
    ask(g)
    assert [r[1] for r in stub.requests] == [PATH, DOUBLE, DOUBLE]
    with pytest.raises(GatewayError) as caught:  # once a way has worked, a wrong path is just a failure
        ask(g)
    assert caught.value.kind == "bad_path"
    assert len(stub.requests) == 4


def test_when_both_ways_fail_it_stops_after_two_requests(make_stub):
    stub = make_stub(fail(403, WRONG_PATH))
    with pytest.raises(GatewayError) as caught:
        ask(gate(stub, path="/v1/"))
    assert caught.value.kind == "bad_path"
    assert [r[1] for r in stub.requests] == [PATH, DOUBLE]


def test_with_only_one_possible_path_a_wrong_path_is_one_request(make_stub):
    stub = make_stub(fail(403, WRONG_PATH))
    with pytest.raises(GatewayError) as caught:
        ask(gate(stub))
    assert caught.value.kind == "bad_path"
    assert len(stub.requests) == 1


# --- what each refusal means and what is done about it ----------------------------------------------------------------------------

TABLE = [  # status, what the body holds, the kind it is told apart as, requests made (2 = asked once more)
    (410, '{"error":"SERVICE_ENDED"}', "ended", 1),
    (413, '{"error":"BODY_TOO_LARGE"}', "too_large", 1),
    (504, '{"message":"Endpoint request timed out"}', "timeout", 1),
    (500, "{}", "server", 2),
    (502, "", "server", 2),
    (503, "{}", "server", 2),
    (429, '{"error":"QUOTA_EXHAUSTED"}', "quota", 1),
    (429, '{"message":"Limit Exceeded"}', "monthly", 1),
    (429, '{"message":"Too Many Requests"}', "busy", 2),
    (429, '{"__type":"ThrottlingException"}', "throttled", 2),
    (403, '{"message":"Forbidden"}', "forbidden", 1),
    (403, '{"error":"MODEL_NOT_ALLOWED"}', "model_not_allowed", 1),
    (400, '{"error":"INVALID_JSON"}', "bad_request", 1),
    (400, '{"__type":"ValidationException"}', "bad_request", 1),
    (404, "{}", "bad_path", 1),
    (418, "", "rejected", 1),
]


@pytest.mark.parametrize("status, text, kind, tries", TABLE)
def test_each_refusal_is_told_apart_and_asked_again_only_where_the_table_says(make_stub, status, text, kind, tries):
    stub, clock = make_stub(fail(status, text)), Clock()
    with pytest.raises(GatewayError) as caught:
        ask(gate(stub, clock))
    assert (caught.value.kind, caught.value.status) == (kind, status)
    assert len(stub.requests) == tries
    assert len({(r[1], r[3]) for r in stub.requests}) == 1  # the second try is the same request
    assert len(clock.sleeps) == tries - 1


def test_a_redirect_is_never_followed(make_stub):
    stub = make_stub((302, {"Location": "/elsewhere"}, b""))
    with pytest.raises(GatewayError) as caught:
        ask(gate(stub))
    assert caught.value.kind == "bad_reply"
    assert len(stub.requests) == 1


def test_a_busy_gateway_is_asked_again_after_two_seconds_and_the_answer_comes_back(make_stub):
    stub, clock = make_stub(fail(429, "Too Many Requests"), ok()), Clock()
    assert ask(gate(stub, clock)).text == "hello"
    assert clock.sleeps == [2.0]
    assert len(stub.requests) == 2


def test_a_throttled_call_waits_a_random_two_to_five_seconds(make_stub):
    stub, clock, seen = make_stub(fail(429, "ThrottlingException"), ok()), Clock(), []
    g = Gateway(stub.url, KEY, sleep=clock.sleep, clock=clock, rand=lambda lo, hi: seen.append((lo, hi)) or 3.5)
    assert ask(g).text == "hello"
    assert seen == [(2.0, 5.0)]
    assert clock.sleeps == [3.5]


def test_the_second_try_failing_too_ends_the_call_and_does_not_switch_anything_off(make_stub):
    stub = make_stub(fail(500))
    g = gate(stub)
    for _ in range(2):
        with pytest.raises(GatewayError) as caught:
            ask(g)
        assert caught.value.kind == "server"
    assert len(stub.requests) == 4
    assert g.latched is None


def test_a_503_for_an_unreachable_budget_ledger_is_asked_once_more_and_switches_nothing_off(make_stub):
    # the gateway's own reply when it cannot read its budget table (its admin, 6 Dec 2026): 503, this header, and no model was called
    ledger = {"x-proxy-error": "BUDGET_STORE_UNAVAILABLE"}
    stub, clock = make_stub(fail(503, "{}", **ledger), fail(503, "{}", **ledger), ok()), Clock()
    g = gate(stub, clock)
    with pytest.raises(GatewayError) as caught:
        ask(g)
    assert (caught.value.kind, caught.value.status) == ("server", 503)
    assert len(stub.requests) == 2  # the one more try
    assert clock.sleeps == [2.0]
    assert g.latched is None
    assert "BUDGET_STORE" not in str(caught.value) + repr(caught.value)
    assert ask(g).text == "hello"  # the next call goes out as usual


def test_no_second_try_when_the_wait_would_run_past_the_calls_deadline(make_stub):
    stub, clock = make_stub(fail(500)), Clock()
    with pytest.raises(GatewayError):
        ask(gate(stub, clock, total_s=2.0))
    assert len(stub.requests) == 1
    assert clock.sleeps == []


@pytest.mark.parametrize("status, text, kind", [(429, "QUOTA_EXHAUSTED", "quota"), (429, "Limit Exceeded", "monthly"), (403, "Forbidden", "forbidden"), (410, "SERVICE_ENDED", "ended")])
def test_a_permanent_refusal_switches_the_gateway_off_and_nothing_more_is_sent(make_stub, caplog, status, text, kind):
    caplog.set_level(logging.INFO)
    stub = make_stub(fail(status, text))
    g = gate(stub)
    for _ in range(3):
        with pytest.raises(GatewayError) as caught:
            ask(g)
        assert caught.value.kind == kind
    assert len(stub.requests) == 1
    assert g.latched == kind
    assert [r.levelno for r in caplog.records if "switched off" in r.getMessage()] == [logging.ERROR]


def test_a_refused_request_does_not_stop_the_next_one(make_stub):
    stub = make_stub(fail(400, "INVALID_JSON"), ok())
    g = gate(stub)
    with pytest.raises(GatewayError):
        ask(g)
    assert ask(g).text == "hello"
    assert g.latched is None


# --- the gateway's own meter ------------------------------------------------------------------------------------------------------

def test_the_budget_headers_are_read_from_every_answer_good_or_not(make_stub):
    stub = make_stub(ok(**{"x-budget-spent-inr": "12.5", "x-budget-cap-inr": "50000"}), fail(400, "INVALID_JSON", **{"x-budget-spent-inr": "20"}))
    g = gate(stub)
    assert (g.spent_inr, g.cap_inr) == (None, None)
    ask(g)
    assert (g.spent_inr, g.cap_inr) == (12.5, 50000.0)
    with pytest.raises(GatewayError):
        ask(g)
    assert (g.spent_inr, g.cap_inr) == (20.0, 50000.0)


@pytest.mark.parametrize("junk", ["abc", "nan", "inf", "-1", ""])
def test_a_budget_header_that_is_not_a_plain_number_is_ignored(make_stub, junk):
    stub = make_stub(ok(**{"x-budget-spent-inr": "5", "x-budget-cap-inr": "100"}), ok(**{"x-budget-spent-inr": junk, "x-budget-cap-inr": junk}))
    g = gate(stub)
    ask(g)
    ask(g)
    assert (g.spent_inr, g.cap_inr) == (5.0, 100.0)


# --- what an error says: nothing the user, the gateway or the settings sent ---------------------------------------------------------

def test_an_error_names_its_kind_and_status_and_nothing_else():
    assert str(GatewayError("quota", 429)) == "model gateway: quota (HTTP 429)"
    assert str(GatewayError("network")) == "model gateway: network"


@pytest.mark.parametrize("script", [
    [fail(400, "SECRET-REPLY-MARKER")],
    [fail(500, "SECRET-REPLY-MARKER")],
    [fail(403, "SECRET-REPLY-MARKER")],
    [fail(429, "SECRET-REPLY-MARKER")],
    [(200, {}, b"SECRET-REPLY-MARKER")],
    [ok({"output": {"message": {"content": [{"text": "SECRET-REPLY-MARKER"}, 7]}}, "usage": "SECRET-REPLY-MARKER"})],
])
def test_no_error_or_log_line_holds_the_key_the_text_the_reply_or_the_address(make_stub, caplog, script):
    caplog.set_level(logging.DEBUG)
    stub = make_stub(*script)
    try:
        answer = ask(gate(stub))
    except GatewayError as e:
        error = e
    else:  # the last script entry reads as a reply: nothing to refuse, so there is nothing to leak either
        assert answer.tool_uses == ()
        return
    shown = "".join(traceback.format_exception(error)) + repr(error) + "".join(r.getMessage() for r in caplog.records)
    for secret in (KEY, "SECRET-QUESTION-MARKER", "SECRET-REPLY-MARKER", stub.url.split("//")[1]):
        assert secret not in shown
    assert carries_no_earlier_error(error)


def test_an_unreachable_gateway_is_one_failed_try_and_says_nothing_of_the_address(caplog):
    caplog.set_level(logging.DEBUG)
    with socket.socket() as s:  # a port nobody listens on
        s.bind(("127.0.0.1", 0))
        port = s.getsockname()[1]
    with pytest.raises(GatewayError) as caught:
        ask(Gateway(f"http://127.0.0.1:{port}", KEY))
    assert caught.value.kind == "network"
    shown = "".join(traceback.format_exception(caught.value)) + "".join(r.getMessage() for r in caplog.records)
    assert str(port) not in shown
    assert carries_no_earlier_error(caught.value)


# --- replies that are not what a Converse reply looks like -----------------------------------------------------------------------------

@pytest.mark.parametrize("body", [
    b"not json", b"[]", b"{}", b"\xff\xfe", b'{"output":{"message":{"content":"x"}}}', b'{"output":{"message":{"content":{"text":"x"}}}}',
    b'{"output":{"message":{"content":[{"toolUse":{"name":"route"}}]}}}',
])
def test_a_reply_that_is_not_a_converse_reply_is_refused_not_guessed_at(make_stub, body):
    stub = make_stub((200, {}, body))
    with pytest.raises(GatewayError) as caught:
        ask(gate(stub))
    assert caught.value.kind == "bad_reply"
    assert len(stub.requests) == 1


def test_blocks_other_than_text_and_tool_use_are_ignored_and_a_tool_call_is_read(make_stub):
    content = [{"reasoningContent": {"x": 1}}, {"text": "a"}, {"toolUse": {"toolUseId": "t1", "name": "route", "input": {"k": 1}}}, "stray", {"text": "b"}]
    stub = make_stub(ok({"output": {"message": {"content": content}}, "stopReason": "tool_use"}))
    answer = ask(gate(stub))
    assert answer.text == "ab"
    assert answer.tool_uses == (("t1", "route", {"k": 1}),)
    assert answer.stop == "tool_use"
    assert answer.usage == dict.fromkeys(USAGE, 0)  # absent means zero


def test_a_usage_count_that_is_not_a_whole_number_reads_as_zero(make_stub):
    usage = {"inputTokens": True, "outputTokens": -3, "totalTokens": 2.5, "cacheReadInputTokens": "9", "cacheWriteInputTokens": 4}
    answer = ask(gate(make_stub(ok({**GOOD, "usage": usage}))))
    assert answer.usage == {"inputTokens": 0, "outputTokens": 0, "totalTokens": 0, "cacheReadInputTokens": 0, "cacheWriteInputTokens": 4}


def test_a_reply_over_the_size_cap_is_refused(make_stub):
    stub = make_stub((200, {}, b"x" * (gateway.MAX_REPLY + 1)))
    with pytest.raises(GatewayError) as caught:
        ask(gate(stub))
    assert caught.value.kind == "bad_reply"


def test_a_body_over_the_gateways_limit_is_refused_here_and_never_sent(make_stub):
    stub = make_stub()
    with pytest.raises(GatewayError) as caught:
        gate(stub).request(NOVA, {"messages": ["x" * (gateway.MAX_BODY + 1)]})
    assert caught.value.kind == "too_large"
    assert stub.requests == []


# --- time -----------------------------------------------------------------------------------------------------------------------

def test_a_slow_gateway_ends_at_the_calls_own_deadline_with_no_second_try(make_stub):
    stub = make_stub()
    stub.delay = 0.6
    start = time.monotonic()
    with pytest.raises(GatewayError) as caught:
        ask(Gateway(stub.url, KEY, total_s=0.2))
    assert caught.value.kind == "timeout"
    assert time.monotonic() - start < 0.55
    assert len(stub.requests) == 1


def test_a_reply_that_trickles_in_ends_at_the_deadline_too(make_stub):
    stub = make_stub(ok())
    stub.drip = 0.05
    with pytest.raises(GatewayError) as caught:
        ask(Gateway(stub.url, KEY, total_s=0.3))
    assert caught.value.kind == "timeout"


def test_twenty_calls_at_once_each_get_their_own_answer(make_stub):
    stub = make_stub()
    g = gate(stub)
    got = []
    threads = [threading.Thread(target=lambda: got.append(ask(g).text)) for _ in range(20)]
    for t in threads:
        t.start()
    for t in threads:
        t.join(30)
    assert got == ["hello"] * 20
    assert len(stub.requests) == 20


# --- the two settings -------------------------------------------------------------------------------------------------------------

@pytest.mark.parametrize("url", [
    "", "   ", "ftp://x.invalid/v1", "http://example.invalid/v1", "https://user:pw@example.invalid/v1", "https://example.invalid/v1?a=b",
    "https://example.invalid/v1#x", "https://", "https://example.invalid:99999/v1", "https://exa mple.invalid", "https://example.invalid/é",
    None, 5,
])
def test_an_unusable_address_stops_start_up_and_names_only_the_setting(url):
    with pytest.raises(ValueError, match="LLM_API_URL") as caught:
        Gateway(url, KEY)
    if isinstance(url, str) and "invalid" in url:
        assert url not in str(caught.value)


@pytest.mark.parametrize("url", ["https://example.invalid", "https://example.invalid/", "https://example.invalid/v1/", "http://localhost:8000", "http://127.0.0.1:8000/v1"])
def test_a_usable_address_is_accepted(url):
    Gateway(url, KEY)


@pytest.mark.parametrize("key", ["", " ", "a b", "line\nbreak", "cr\rkey", "café", None, 5])
def test_an_unusable_key_stops_start_up_and_names_only_the_setting(key):
    with pytest.raises(ValueError, match="LLM_API_KEY") as caught:
        Gateway("https://example.invalid", key)
    if isinstance(key, str) and key.strip():
        assert key not in str(caught.value)

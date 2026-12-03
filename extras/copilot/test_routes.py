"""The copilot's endpoint, driven through a real FastAPI app with an in-process client. No model is called: a scripted model plays
what the model "wrote", turn by turn, and the route functions are stand-ins that answer only the cases they were given."""
import asyncio
import json
import logging
import re
import threading
import time
from contextlib import ExitStack
from dataclasses import replace

import httpx
import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient

from contract import models
from contract.citations import cite
from contract.fixtures import FIXTURES, NoFixture
from extras import stamps
from extras.copilot import freshness, routes, tools
from extras.copilot.config import CopilotConfig
from extras.copilot.model import Message, ModelUnavailable, ScriptedModel, ToolCall, Turn
from extras.copilot.routes import ERRORS, MAX_BODY, SYSTEM, SYSTEM_WITH_CHECKS, TooLarge, error_classes, make_router, read_body

URL = "/api/copilot"
JSON = {"Content-Type": "application/json"}
CONTRACT = {  # error code -> HTTP status
    "bad_request": 400, "personal_data": 422, "too_large": 413, "rate_limited": 429, "no_route": 422,
    "copilot_failed": 500, "copilot_unavailable": 503,
}
CASE, RESULT = FIXTURES["two_banks_no_nominee"]
SBI, ABOVE = "sbi-savings", "legal_heir_above_limit"
WILL = {"will": "yes"}
CHANGED = models.Case.model_validate({**CASE.model_dump(mode="json"), **WILL})
NO_ROUTE = (NoFixture,)
MARKER = "marker-4271"  # distinctive text put into requests and failures, to look for in replies and logs
PROSE = "With a will, the legal heir route above the limit no longer applies to the SBI account."


def without_route(result, account_id, route):
    out = result.model_copy(deep=True)
    plan = next(p for p in out.plans if p.account_id == account_id)
    plan.branches = [b for b in plan.branches if b.route != route]
    return out


AFTER = without_route(RESULT, SBI, ABOVE)


def table(*pairs):
    """A route function that answers only the cases it was given, with copies of the results it was given, and keeps its calls."""
    calls = []

    def route(case):
        calls.append(case)
        for known, result in pairs:
            if known == case:
                return result.model_copy(deep=True)
        raise NoFixture(MARKER)

    route.calls = calls
    return route


def rules():
    return table((CASE, RESULT), (CHANGED, AFTER))


def failing(error):
    def route(case):
        raise error

    return route


def failing_after_base():
    """Rules that answer for the case as it stands and fail on any change to it."""

    def route(case):
        if case == CASE:
            return RESULT.model_copy(deep=True)
        raise RuntimeError(MARKER)

    return route


def route_call(arguments, id="call-1"):
    return ToolCall(id, tools.TOOL_NAME, arguments)


def asks(*calls):
    return Turn(tool_calls=tuple(calls))


def says(text):
    return Turn(text=text)


def answer():
    """One question answered: the model asks the rules about a will, then writes a sentence."""
    return [asks(route_call(WILL)), says(PROSE)]


def made_by_the_tool(arguments=WILL):
    """(record, content) as the tool makes them for the stand-in rules: what the reply must hold, and what the model must be sent."""
    return tools.run(arguments, CASE, RESULT, rules(), NO_ROUTE)


def good(**changes):
    return {"case": CASE.model_dump(mode="json"), "question": "What if there was a will?", "lang": "en", "history": [], **changes}


SAME = object()  # "leave the question as `good` has it": None is a value a request can carry, so it cannot mean that


def request_body(question=SAME, **changes):
    data = good(**changes)
    if question is not SAME:
        data["question"] = question
    return json.dumps(data)


def without(key):
    data = good()
    del data[key]
    return json.dumps(data)


def post(client, content, *, headers=JSON, params=None):
    return client.post(URL, content=content, headers=headers, params=params)


def forwarded(ip):
    return {**JSON, "X-Forwarded-For": ip}


def assert_hardened(response):
    assert response.headers["x-content-type-options"] == "nosniff"
    assert response.headers["referrer-policy"] == "no-referrer"
    assert response.headers["cache-control"] == "no-store"


def assert_error(response, code):
    assert response.status_code == CONTRACT[code]
    body = response.json()
    assert set(body) == {"error"} and set(body["error"]) == {"code", "message"}
    assert body["error"]["code"] == code
    assert body["error"]["message"] == ERRORS[code][1]
    assert_hardened(response)


def stream_upload(client, headers, piece=16_384):
    """Post a body of well over the size limit, in pieces, through the real ASGI interface. Returns the response, how many pieces
    the route pulled in and how many there were."""
    pieces = MAX_BODY // piece + 4
    pulled = []

    async def body():
        for _ in range(pieces):
            pulled.append(1)
            yield b"x" * piece

    async def send():
        async with httpx.AsyncClient(transport=httpx.ASGITransport(app=client.app), base_url="http://test") as sender:
            return await sender.post(URL, content=body(), headers=headers)

    return asyncio.run(send()), len(pulled), pieces


@pytest.fixture
def make_client():
    with ExitStack() as stack:
        def make(model, route_fn=None, *, no_route=None, status=None, **changes):
            named = {} if no_route is None else {"no_route": no_route}
            if status is not None:
                named["status"] = status
            app = FastAPI()
            app.include_router(make_router(replace(CopilotConfig(), **changes), route_fn or rules(), model, **named))
            return stack.enter_context(TestClient(app))

        yield make


def non_fixture_case():
    """A valid case the stand-in rules have no stored answer for."""
    data = CASE.model_dump(mode="json")
    data["dispute"] = "yes"
    case = models.Case.model_validate(data)
    with pytest.raises(NoFixture):
        rules()(case)
    return case


def largest_body():
    """The biggest request the schema allows, written the way a browser's JSON.stringify never does: every character that is not
    ASCII escaped, and the longest escape there is (a character outside the first plane takes two, twelve bytes)."""
    data = CASE.model_dump(mode="json")
    account = data["accounts"][0]
    data["accounts"] = [{**account, "id": f"{'a' * 30}{n:02d}", "balance": {"low": 10**12, "high": 10**12}} for n in range(12)]
    data["out_of_scope"] = ["current_account", "locker", "safe_custody", "loan", "other"]
    wide = "\U0001f600"
    history = [{"role": "user", "text": wide * 800}] * 6
    return json.dumps({"case": data, "question": wide * 400, "lang": "hi", "history": history})


# --- the error table ---

def test_the_error_table_matches_the_contract():
    assert {code: status for code, (status, _) in ERRORS.items()} == CONTRACT
    messages = [message for _, message in ERRORS.values()]
    assert all(isinstance(m, str) and m for m in messages) and len(set(messages)) == len(messages)


def test_no_error_message_holds_a_figure():
    """A wait is told in the Retry-After header and never in words: a figure in a message would be one nobody sourced."""
    assert not [code for code, (_, message) in ERRORS.items() if any(c.isdigit() for c in message)]


# --- one question, answered ---

def test_a_question_is_answered_with_what_was_assumed_how_the_answer_differs_and_the_models_words(make_client):
    record, _ = made_by_the_tool()
    assert record["citations"] and record["diff"]["accounts"]  # the stand-in's answer really differs from the case as it stands
    r = post(make_client(ScriptedModel(answer())), request_body())
    assert r.status_code == 200
    assert r.json() == {"answered": True, "scenarios": [record], "explanation": PROSE}


def test_the_reply_is_json_that_is_not_stored(make_client):
    r = post(make_client(ScriptedModel(answer())), request_body())
    assert r.headers["content-type"] == "application/json"
    assert_hardened(r)


def test_every_citation_in_the_reply_is_a_passage_of_the_corpus_and_was_found_by_the_rules(make_client):
    r = post(make_client(ScriptedModel(answer())), request_body())
    found = {c["passage_id"] for c in made_by_the_tool()[0]["citations"]}
    cited = [c for scenario in r.json()["scenarios"] for c in scenario["citations"]]
    assert cited and {c["passage_id"] for c in cited} == found
    for citation in cited:
        assert citation == cite(citation["passage_id"]).model_dump(mode="json")


def test_the_route_function_is_asked_for_the_case_as_it_stands_and_then_for_the_changed_case(make_client):
    route = rules()
    post(make_client(ScriptedModel(answer()), route), request_body())
    assert route.calls == [CASE, CHANGED]


def test_the_model_is_asked_with_the_fixed_instructions_the_one_tool_and_the_token_limit(make_client):
    model = ScriptedModel(answer())
    post(make_client(model, max_tokens=321), request_body())
    first = model.calls[0]
    assert first.system == SYSTEM
    assert first.tools == [tools.tool_spec()]
    assert first.max_tokens == 321


def test_the_first_message_holds_the_case_the_history_the_question_and_the_language_as_compact_json(make_client):
    model = ScriptedModel(answer())
    history = [{"role": "user", "text": "Is there a nominee?"}, {"role": "assistant", "text": "Not on these accounts."}]
    post(make_client(model), request_body("  What if\nthere   was a will? ", lang="hi", history=history))
    (message,) = model.calls[0].messages
    assert message.role == "user" and not message.tool_calls and message.tool_call_id is None
    sent = json.loads(message.text)
    assert sent == {"case": CASE.model_dump(mode="json"), "history": history, "question": "What if there was a will?", "lang": "hi"}
    assert message.text == json.dumps(sent, separators=(",", ":"), ensure_ascii=False)


def test_a_question_in_hindi_reaches_the_model_as_itself_and_not_as_escapes(make_client):
    model = ScriptedModel(answer())
    question = "अगर वसीयत हो तो क्या बदलेगा?"
    post(make_client(model), request_body(question))
    assert question in model.calls[0].messages[0].text


def test_a_request_without_a_history_is_a_request_with_an_empty_one(make_client):
    model = ScriptedModel(answer())
    data = good()
    del data["history"]
    assert post(make_client(model), json.dumps(data)).status_code == 200
    assert json.loads(model.calls[0].messages[0].text)["history"] == []


def test_what_the_model_is_sent_back_after_a_tool_call_is_the_call_and_the_rule_engines_answer(make_client):
    model = ScriptedModel([asks(route_call(WILL, "c-7")), says(PROSE)])
    post(make_client(model), request_body())
    _, content = made_by_the_tool()
    first, second = model.calls
    assert second.messages == first.messages + (
        Message("assistant", "", (route_call(WILL, "c-7"),)),
        Message("tool", content, tool_call_id="c-7"),
    )


def test_words_written_beside_a_tool_call_are_not_the_answer(make_client):
    model = ScriptedModel([Turn("Let me check.", (route_call(WILL),)), says(PROSE)])
    r = post(make_client(model), request_body())
    assert r.json()["explanation"] == PROSE
    assert model.calls[1].messages[1] == Message("assistant", "Let me check.", (route_call(WILL),))


def test_nothing_is_kept_from_one_request_to_the_next(make_client):
    model = ScriptedModel(answer() + answer())
    client = make_client(model)
    post(client, request_body("First question?", history=[{"role": "user", "text": "Earlier."}]))
    post(client, request_body("Second question?"))
    second = json.loads(model.calls[2].messages[0].text)
    assert second["question"] == "Second question?" and second["history"] == []
    assert len(model.calls[2].messages) == 1


def test_each_call_is_given_its_own_copy_of_the_messages_so_far(make_client):
    held = []
    script = iter(answer())

    class Keeper:
        """Keeps the very list it is given, as a careless client library might."""

        def next_turn(self, system, messages, tools, max_tokens):
            held.append(messages)
            return next(script)

    post(make_client(Keeper()), request_body())
    assert [len(messages) for messages in held] == [1, 3]


def test_a_model_that_changes_the_list_it_is_given_changes_nothing_for_the_next_call(make_client):
    seen = []
    script = iter(answer())

    class Meddler:
        def next_turn(self, system, messages, tools, max_tokens):
            seen.append(tuple(messages))
            messages.append(Message("user", MARKER))
            return next(script)

    post(make_client(Meddler()), request_body())
    assert [len(messages) for messages in seen] == [1, 3]
    assert not [m for m in seen[1] if m.text == MARKER]


# --- a question that is not answered ---

def test_a_model_that_calls_no_tool_has_answered_nothing_and_what_it_wrote_is_dropped(make_client):
    r = post(make_client(ScriptedModel([says("Banks are closed on Sundays.")])), request_body("What day is it?"))
    assert r.status_code == 200 and r.json() == {"answered": False}


def test_a_model_whose_every_call_fails_has_answered_nothing_and_was_told_what_was_wrong(make_client):
    model = ScriptedModel([asks(route_call({"bank": "hdfc"})), says("I could not.")])
    r = post(make_client(model), request_body())
    assert r.status_code == 200 and r.json() == {"answered": False}
    reply = model.calls[1].messages[-1]
    assert reply.role == "tool" and reply.tool_call_id == "call-1"
    with pytest.raises(tools.ChangeError) as caught:
        tools.parse_arguments({"bank": "hdfc"})
    assert json.loads(reply.text) == {"error": str(caught.value)}


def test_a_failed_call_does_not_stop_a_later_one(make_client):
    model = ScriptedModel([asks(route_call({"will": "maybe"}, "bad"), route_call(WILL, "good")), says(PROSE)])
    r = post(make_client(model), request_body())
    assert r.json()["answered"] is True and len(r.json()["scenarios"]) == 1
    replies = [m for m in model.calls[1].messages if m.role == "tool"]
    assert [m.tool_call_id for m in replies] == ["bad", "good"]
    assert "error" in json.loads(replies[0].text) and "error" not in json.loads(replies[1].text)


def test_a_call_to_a_tool_that_does_not_exist_is_an_error_for_the_model_and_asks_the_rules_nothing(make_client):
    route = table((CASE, RESULT))
    model = ScriptedModel([asks(ToolCall("x", MARKER, {})), says("Done.")])
    r = post(make_client(model, route), request_body())
    assert r.json() == {"answered": False}
    assert json.loads(model.calls[1].messages[-1].text) == {"error": "no such tool"}
    assert route.calls == [CASE]


def test_a_changed_case_the_rules_have_no_answer_for_is_an_error_for_the_model_and_the_talk_goes_on(make_client):
    model = ScriptedModel([asks(route_call(WILL)), says("There is no answer.")])
    r = post(make_client(model, table((CASE, RESULT))), request_body())
    assert r.json() == {"answered": False}
    assert json.loads(model.calls[1].messages[-1].text) == {"error": "the rules have no answer for that case"}


# --- the limits of one question ---

def test_the_loop_stops_after_the_step_limit_and_gives_the_scenarios_so_far_without_words(make_client):
    # each turn writes words beside its call (and no figure, so the guard would let them through): they are still not an answer
    model = ScriptedModel([Turn("Looking again.", (route_call(WILL, f"c{n}"),)) for n in range(5)])
    r = post(make_client(model, max_steps=3, max_tool_calls=6), request_body())
    assert len(model.calls) == 3
    assert r.json()["answered"] is True and r.json()["explanation"] is None and len(r.json()["scenarios"]) == 3


def test_one_step_is_enough_for_a_model_that_answers_at_once(make_client):
    model = ScriptedModel([says("Nothing to look up.")])
    assert post(make_client(model, max_steps=1), request_body()).json() == {"answered": False}
    assert len(model.calls) == 1


def test_tool_calls_beyond_the_limit_are_errors_for_the_model_and_ask_the_rules_nothing(make_client):
    route = rules()
    model = ScriptedModel([asks(*[route_call(WILL, f"c{n}") for n in range(5)]), says(PROSE)])
    r = post(make_client(model, route, max_tool_calls=3), request_body())
    assert len(r.json()["scenarios"]) == 3
    assert route.calls == [CASE] + [CHANGED] * 3
    replies = [json.loads(m.text) for m in model.calls[1].messages if m.role == "tool"]
    assert ["error" in x for x in replies] == [False, False, False, True, True]
    assert replies[3] == replies[4] == {"error": "too many tool calls for one question"}


def test_the_tool_call_limit_counts_over_all_the_turns_of_one_question(make_client):
    model = ScriptedModel([
        asks(route_call(WILL, "a"), route_call(WILL, "b")), asks(route_call(WILL, "c"), route_call(WILL, "d")), says(PROSE),
    ])
    r = post(make_client(model, max_tool_calls=3), request_body())
    assert len(r.json()["scenarios"]) == 3
    assert "error" in json.loads(model.calls[2].messages[-1].text)


# --- the model's words ---

@pytest.mark.parametrize("text", ["It takes 4217 days.", "Use <b>the form</b> now.", "x" * 801, "", " \n "])
def test_words_that_may_not_be_shown_are_left_out_and_the_scenarios_are_kept(make_client, text):
    assert "4217" not in made_by_the_tool()[1] + json.dumps(good())  # premise: nobody gave the model this figure
    r = post(make_client(ScriptedModel([asks(route_call(WILL)), says(text)])), request_body())
    assert r.json() == {"answered": True, "scenarios": [made_by_the_tool()[0]], "explanation": None}


def test_a_figure_the_rule_engine_gave_the_model_may_be_repeated_in_the_words(make_client):
    _, content = made_by_the_tool()
    seen = json.dumps(good())
    figure = "1500000"  # the limit in the stand-in's answer
    assert figure in content and figure not in seen  # premise: only the rule engine gave it
    prose = f"The limit is {figure}."
    assert post(make_client(ScriptedModel([asks(route_call(WILL)), says(prose)])), request_body()).json()["explanation"] == prose
    other = str(int(figure) + 7)
    assert other not in content and other not in seen
    refused = post(make_client(ScriptedModel([asks(route_call(WILL)), says(f"The limit is {other}.")])), request_body())
    assert refused.json()["explanation"] is None


def test_a_figure_the_person_typed_may_be_repeated_in_the_words(make_client):
    prose = "Above 15,00,000 the route changes."
    question = "What if the balance is above 15,00,000 and there was a will?"
    assert post(make_client(ScriptedModel([asks(route_call(WILL)), says(prose)])), request_body(question)).json()["explanation"] == prose


def test_a_figure_from_the_history_may_be_repeated_in_the_words(make_client):
    prose = "As before, the limit is 7,50,000."
    history = [{"role": "assistant", "text": "The limit was 7,50,000."}]
    r = post(make_client(ScriptedModel([asks(route_call(WILL)), says(prose)])), request_body(history=history))
    assert r.json()["explanation"] == prose


def test_a_figure_in_the_case_may_be_repeated_in_the_words(make_client):
    data = CASE.model_dump(mode="json")
    data["accounts"][0]["balance"] = {"low": 7_654_321, "high": 7_654_321}
    case = models.Case.model_validate(data)
    changed = models.Case.model_validate({**data, **WILL})
    route = table((case, RESULT), (changed, AFTER))
    prose = "With 7654321 in the SBI account and a will, the route changes."
    r = post(make_client(ScriptedModel([asks(route_call(WILL)), says(prose)]), route), json.dumps({**good(), "case": data}))
    assert r.json()["explanation"] == prose


# --- failures ---

def test_a_model_that_is_unavailable_is_a_503(make_client):
    assert_error(post(make_client(ScriptedModel([ModelUnavailable(MARKER)])), request_body()), "copilot_unavailable")


@pytest.mark.parametrize("error", [RuntimeError(MARKER), ValueError(MARKER), KeyError(MARKER), AssertionError(MARKER), Exception(MARKER)],
                         ids=lambda e: type(e).__name__)
def test_any_other_failure_of_the_model_is_a_500(make_client, error):
    assert_error(post(make_client(ScriptedModel([error])), request_body()), "copilot_failed")


@pytest.mark.parametrize("returned", [None, "text", {}, 7, ["a"], Message("user", "x")], ids=lambda x: type(x).__name__)
def test_a_model_that_returns_something_that_is_not_a_turn_is_a_500(make_client, returned):
    class Odd:
        def next_turn(self, system, messages, tools, max_tokens):
            return returned

    assert_error(post(make_client(Odd()), request_body()), "copilot_failed")


def test_a_model_that_takes_too_long_is_a_503_and_the_wait_ends_at_the_limit(make_client):
    release = threading.Event()

    class Slow:
        def next_turn(self, system, messages, tools, max_tokens):
            release.wait(10)
            return Turn("late")

    try:
        client = make_client(Slow(), timeout_s=0.3)
        started = time.monotonic()
        r = post(client, request_body())
        waited = time.monotonic() - started
    finally:
        release.set()
    assert_error(r, "copilot_unavailable")
    assert waited < 5


def test_the_time_limit_covers_the_whole_question_not_each_turn(make_client):
    release = threading.Event()
    count = []

    class Slow:
        def next_turn(self, system, messages, tools, max_tokens):
            count.append(1)
            release.wait(0.25)
            return asks(route_call(WILL, f"c{len(count)}"))

    try:
        r = post(make_client(Slow(), timeout_s=0.6, max_steps=8, max_tool_calls=6), request_body())
    finally:
        release.set()
    assert_error(r, "copilot_unavailable")
    assert len(count) < 8


def test_a_call_that_runs_past_the_limit_is_ended_at_the_limit_and_not_a_whole_limit_after_it_began(make_client):
    """The first call takes half the limit and the second never ends: the wait must end at the limit for the whole question,
    about 1.6 s in, and not 1.6 s after the second call began, which would be about 2.4 s in."""
    release = threading.Event()
    calls = []

    class Straddler:
        def next_turn(self, system, messages, tools, max_tokens):
            calls.append(1)
            if len(calls) == 1:
                time.sleep(0.8)
                return asks(route_call(WILL))
            release.wait(10)
            return Turn("late")

    try:
        client = make_client(Straddler(), timeout_s=1.6)
        started = time.monotonic()
        r = post(client, request_body())
        waited = time.monotonic() - started
    finally:
        release.set()
    assert_error(r, "copilot_unavailable")
    assert len(calls) == 2 and waited < 2.0


def test_a_limit_with_no_time_in_it_is_a_503_and_the_model_is_not_asked(make_client):
    """Passes with or without the explicit check in next_turn: on Python 3.11.9 and 3.14.10 (the only two tried) `wait_for` never
    starts the call when its time is already spent. The check stays so that the code does not depend on that."""
    model = ScriptedModel([])
    assert_error(post(make_client(model, timeout_s=0), request_body()), "copilot_unavailable")
    assert model.calls == []


def test_the_route_function_failing_on_the_case_as_it_stands_is_a_500_and_the_model_is_not_asked(make_client):
    model = ScriptedModel([])
    assert_error(post(make_client(model, failing(RuntimeError(MARKER))), request_body()), "copilot_failed")
    assert model.calls == []


def test_a_case_the_rules_have_no_answer_for_is_a_422_and_the_model_is_not_asked(make_client):
    model = ScriptedModel([])
    assert_error(post(make_client(model, table()), request_body()), "no_route")
    assert model.calls == []


def test_a_class_named_as_no_route_counts_with_its_subclasses_and_other_failures_do_not(make_client):
    class Gone(KeyError):
        pass

    model = ScriptedModel([])
    assert_error(post(make_client(model, failing(Gone(MARKER)), no_route=(KeyError,)), request_body()), "no_route")
    assert_error(post(make_client(model, failing(ValueError(MARKER)), no_route=(KeyError,)), request_body()), "copilot_failed")
    assert_error(post(make_client(model, failing(NoFixture(MARKER)), no_route=()), request_body()), "copilot_failed")
    assert model.calls == []


def test_one_class_alone_is_named_as_a_tuple_of_one_and_a_tuple_stays_as_it_is():
    assert error_classes(KeyError) == (KeyError,)
    assert error_classes((KeyError, ValueError)) == (KeyError, ValueError)
    assert error_classes(()) == ()


def test_a_single_class_named_as_no_route_works_without_a_tuple(make_client):
    class Gone(KeyError):
        pass

    model = ScriptedModel([])
    assert_error(post(make_client(model, failing(Gone(MARKER)), no_route=KeyError), request_body()), "no_route")
    assert_error(post(make_client(model, failing(ValueError(MARKER)), no_route=KeyError), request_body()), "copilot_failed")
    assert model.calls == []


def test_a_failure_of_the_route_function_inside_a_call_is_a_500_and_not_an_error_for_the_model(make_client):
    model = ScriptedModel([asks(route_call(WILL)), says(PROSE)])
    assert_error(post(make_client(model, failing_after_base()), request_body()), "copilot_failed")
    assert len(model.calls) == 1


@pytest.mark.parametrize("returned", [None, {}, "text", CASE])
def test_a_route_function_that_returns_no_result_is_a_500(make_client, returned):
    model = ScriptedModel([])
    assert_error(post(make_client(model, lambda case: returned), request_body()), "copilot_failed")
    assert model.calls == []

    def route(case):
        return RESULT.model_copy(deep=True) if case == CASE else returned

    assert_error(post(make_client(ScriptedModel([asks(route_call(WILL)), says(PROSE)]), route), request_body()), "copilot_failed")


def test_a_failed_request_does_not_stop_the_next_one(make_client):
    client = make_client(ScriptedModel([RuntimeError(MARKER), *answer()]))
    assert_error(post(client, request_body()), "copilot_failed")
    assert post(client, request_body()).json()["answered"] is True


# --- the request ---

def with_case(**changes):
    return json.dumps(good(case={**good()["case"], **changes}))


def with_entry(**entry):
    return json.dumps(good(history=[{"role": "user", "text": "a", **entry}]))


DUPLICATE = [good()["case"]["accounts"][0]] * 2
BAD_REQUESTS = {
    "empty body": "",
    "not json": "not json",
    "invalid utf-8": b"\xff\xfe{}",
    "a list": "[]",
    "a number": "7",
    "null": "null",
    "deeply nested": "[" * 20_000 + "]" * 20_000,
    "no case": without("case"),
    "no question": without("question"),
    "no lang": without("lang"),
    "an extra field": request_body(extra=1),
    "case is null": request_body(case=None),
    "case is empty": request_body(case={}),
    "case with no accounts": with_case(accounts=[]),
    "case with a repeated account": with_case(accounts=DUPLICATE),
    "case with an extra field": with_case(x=1),
    "case with a bad value": with_case(will="maybe"),
    "question is a number": request_body(question=7),
    "question is null": request_body(question=None),
    "question is empty": request_body(""),
    "question is blank": request_body(" \n\t \xa0"),
    "question is too long": request_body("a" * 401),
    "question has a control character": request_body("a\u0000b"),
    "question has a zero-width space": request_body("a\u200bb"),
    "question has a lone surrogate": request_body("a\ud800b"),
    "lang is German": request_body(lang="de"),
    "lang is upper case": request_body(lang="EN"),
    "lang is null": request_body(lang=None),
    "lang is a list": request_body(lang=["en"]),
    "lang is Hinglish": request_body(lang="hinglish"),
    "lang has a region": request_body(lang="en-IN"),
    "lang is empty": request_body(lang=""),
    "history is a string": request_body(history="x"),
    "history is null": request_body(history=None),
    "history is too long": request_body(history=[{"role": "user", "text": "a"}] * 7),
    "history entry is a string": request_body(history=["a"]),
    "history entry has a bad role": with_entry(role="tool"),
    "history entry has an extra field": with_entry(x=1),
    "history entry has no text": json.dumps(good(history=[{"role": "user"}])),
    "history entry has empty text": with_entry(text=""),
    "history entry has text that is too long": with_entry(text="a" * 801),
    "history entry has a control character": with_entry(text="a\u0007b"),
}


@pytest.mark.parametrize("name", list(BAD_REQUESTS))
def test_only_a_request_the_schema_allows_is_accepted_and_nothing_is_asked_for_any_other(make_client, name):
    model, route = ScriptedModel([]), rules()
    assert_error(post(make_client(model, route), BAD_REQUESTS[name]), "bad_request")
    assert model.calls == [] and route.calls == []


def test_a_request_the_parser_cannot_get_through_is_a_bad_request(make_client, monkeypatch):
    """Pydantic answered every nesting I tried (50 to 49,000 deep, arrays and objects) with its own ValidationError, so real input
    does not reach a RecursionError on this stack. Another parser or stack might, so the handler is pinned by raising one."""
    def too_deep(*args, **named):
        raise RecursionError

    monkeypatch.setattr(routes._Request, "model_validate_json", too_deep)
    model, route = ScriptedModel([]), rules()
    assert_error(post(make_client(model, route), request_body()), "bad_request")
    assert model.calls == [] and route.calls == []


def test_the_longest_question_and_six_history_entries_of_the_longest_length_are_accepted(make_client):
    data = good(question="a" * 400, history=[{"role": "assistant", "text": "b" * 800}] * 6)
    model = ScriptedModel(answer())
    assert post(make_client(model), json.dumps(data)).status_code == 200
    sent = json.loads(model.calls[0].messages[0].text)
    assert sent["question"] == "a" * 400 and sent["history"] == data["history"]


def test_the_largest_valid_request_fits_the_size_limit_and_is_accepted(make_client):
    content = largest_body()
    assert len(content.encode()) < MAX_BODY
    assert post(make_client(ScriptedModel(answer()), table((models.Case.model_validate(json.loads(content)["case"]), RESULT))), content).status_code == 200


def test_the_question_and_the_history_are_cleaned_before_anything_sees_them(make_client):
    model = ScriptedModel(answer())
    history = [{"role": "user", "text": " Is\tthere\xa0a\nwill? "}]
    post(make_client(model), request_body("  What\xa0if\n\tthere   was\u2003a will? ", history=history))
    sent = json.loads(model.calls[0].messages[0].text)
    assert sent["question"] == "What if there was a will?"
    assert sent["history"] == [{"role": "user", "text": "Is there a will?"}]


def test_digits_of_every_script_reach_the_model_as_0_to_9(make_client):
    model = ScriptedModel(answer())
    post(make_client(model), request_body("अगर बैलेंस १५,००,००० से ज्यादा हो तो?", history=[{"role": "user", "text": "७,५०,०००"}]))
    sent = json.loads(model.calls[0].messages[0].text)
    assert "15,00,000" in sent["question"] and sent["history"][0]["text"] == "7,50,000"


def test_angle_brackets_in_a_question_are_text_and_are_not_refused(make_client):
    model = ScriptedModel(answer())
    assert post(make_client(model), request_body("Is a < b > c?")).status_code == 200
    assert json.loads(model.calls[0].messages[0].text)["question"] == "Is a < b > c?"


# --- the request's transport ---

def test_a_query_string_or_another_content_type_is_a_bad_request(make_client):
    model = ScriptedModel([])
    client = make_client(model)
    assert_error(post(client, request_body(), params={"a": "b"}), "bad_request")
    assert_error(post(client, request_body(), headers={"Content-Type": "text/plain"}), "bad_request")
    assert_error(post(client, request_body(), headers={"Content-Type": "application/x-www-form-urlencoded"}), "bad_request")
    assert_error(post(client, request_body(), headers={"Content-Type": "application/jsonx"}), "bad_request")
    assert_error(post(client, request_body(), headers={}), "bad_request")
    assert model.calls == []


@pytest.mark.parametrize("content_type", ["application/json; charset=utf-8", "APPLICATION/JSON", " application/json ;charset=UTF-8"])
def test_the_json_content_type_may_carry_parameters_and_any_case(make_client, content_type):
    model = ScriptedModel(answer())
    assert post(make_client(model), request_body(), headers={"Content-Type": content_type}).status_code == 200


def test_a_body_over_the_limit_is_refused_without_reading_the_rest(make_client):
    client = make_client(ScriptedModel([]))
    r, pulled, pieces = stream_upload(client, JSON)
    assert_error(r, "too_large")
    assert pulled < pieces


class Chunks:
    """Stands in for a request: its body arrives in these pieces."""

    def __init__(self, *pieces):
        self.pieces = pieces

    async def stream(self):
        for piece in self.pieces:
            yield piece


def read(*pieces, limit=10):
    return asyncio.run(read_body(Chunks(*pieces), limit))


@pytest.mark.parametrize("pieces", [(), (b"",), (b"a" * 10,), (b"a" * 6, b"b" * 4), (b"a", b"b", b"c")])
def test_a_body_up_to_the_limit_is_read_whole(pieces):
    body = read(*pieces)
    assert type(body) is bytes and body == b"".join(pieces)


@pytest.mark.parametrize("pieces", [(b"a" * 11,), (b"a" * 6, b"b" * 5), (b"a" * 10, b"b")])
def test_a_body_one_byte_over_the_limit_is_refused(pieces):
    with pytest.raises(TooLarge):
        read(*pieces)


def test_the_router_has_one_path_and_it_takes_post_only(make_client):
    router = make_router(CopilotConfig(), rules(), ScriptedModel([]))
    assert [(r.path, sorted(r.methods)) for r in router.routes] == [(URL, ["POST"])]
    assert make_client(ScriptedModel([])).get(URL).status_code == 405


# --- identifiers ---

def case_with_id(account_id):
    data = CASE.model_dump(mode="json")
    data["accounts"][0]["id"] = account_id
    return data


IDENTIFIERS = {
    "an account number in the question": request_body("my account is 12345678901"),
    "an Aadhaar number in the question": request_body("Aadhaar 1234 5678 9012"),
    "a mobile number in the question": request_body("call 98765 43210"),
    "a PAN in the question": request_body("pan ABCDE1234F"),
    "an identifier written in Hindi digits": request_body("खाता १२३४५६७८९०१"),
    "an identifier in the history": request_body(history=[{"role": "user", "text": "Aadhaar 1234 5678 9012"}]),
    "an identifier as an account id": json.dumps(good(case=case_with_id("123456789012"))),
}


@pytest.mark.parametrize("name", list(IDENTIFIERS))
def test_text_shaped_like_an_identifier_is_refused_wherever_it_is_and_nothing_is_asked(make_client, name):
    model, route = ScriptedModel([]), rules()
    r = post(make_client(model, route), IDENTIFIERS[name])
    assert_error(r, "personal_data")
    assert model.calls == [] and route.calls == []
    assert not re.search(r"[0-9]{4}", r.text)


def test_a_request_that_is_not_valid_is_refused_as_such_before_it_is_read_for_identifiers(make_client):
    assert_error(post(make_client(ScriptedModel([])), request_body("12345678901", lang="de")), "bad_request")


# --- limits on how often ---

def test_the_per_client_limit_refuses_after_the_limit_and_asks_nothing(make_client):
    model = ScriptedModel(answer() + answer())
    client = make_client(model, per_ip_per_min=2)
    assert post(client, request_body()).status_code == 200
    assert post(client, request_body()).status_code == 200
    r = post(client, request_body())
    assert_error(r, "rate_limited")
    assert 1 <= int(r.headers["retry-after"]) <= 60
    assert len(model.calls) == 4


def test_the_per_client_limit_counts_every_request_valid_or_not(make_client):
    model = ScriptedModel([])
    client = make_client(model, per_ip_per_min=3)
    assert_error(post(client, "not json"), "bad_request")
    assert_error(post(client, request_body("12345678901")), "personal_data")
    assert_error(post(client, request_body(), params={"a": "b"}), "bad_request")
    assert_error(post(client, request_body()), "rate_limited")
    assert model.calls == []


def test_each_forwarded_client_has_its_own_limit_when_a_proxy_is_trusted(make_client):
    client = make_client(ScriptedModel(answer() + answer()), per_ip_per_min=1, trusted_hops=1)
    assert post(client, request_body(), headers=forwarded("203.0.113.1")).status_code == 200
    assert_error(post(client, request_body(), headers=forwarded("203.0.113.1")), "rate_limited")
    assert post(client, request_body(), headers=forwarded("203.0.113.2")).status_code == 200


def test_a_forged_forwarded_address_buys_no_fresh_limit_when_no_proxy_is_trusted(make_client):
    client = make_client(ScriptedModel(answer()), per_ip_per_min=1)
    assert post(client, request_body(), headers=forwarded("203.0.113.1")).status_code == 200
    assert_error(post(client, request_body(), headers=forwarded("203.0.113.2")), "rate_limited")


def test_the_global_limit_is_shared_by_every_client_and_refuses_before_the_model_is_asked(make_client):
    model = ScriptedModel(answer() + answer())
    client = make_client(model, global_per_min=2, trusted_hops=1)
    for ip in ("203.0.113.1", "203.0.113.2"):
        assert post(client, request_body(), headers=forwarded(ip)).status_code == 200
    r = post(client, request_body(), headers=forwarded("203.0.113.3"))
    assert_error(r, "rate_limited")
    assert 1 <= int(r.headers["retry-after"]) <= 60
    assert len(model.calls) == 4


def test_the_global_limit_counts_only_the_questions_that_reach_the_model(make_client):
    model = ScriptedModel(answer())
    client = make_client(model, global_per_min=1, per_ip_per_min=100)
    assert_error(post(client, "not json"), "bad_request")
    assert_error(post(client, request_body("12345678901")), "personal_data")
    assert_error(post(client, json.dumps(good(case=non_fixture_case().model_dump(mode="json")))), "no_route")
    assert post(client, request_body()).status_code == 200
    assert_error(post(client, request_body()), "rate_limited")


# --- what is said about the request ---

def logged(make_client, caplog, model, route, content):
    with caplog.at_level(logging.DEBUG):
        return post(make_client(model, route), content)


SCENARIOS = [
    pytest.param(lambda: (ScriptedModel([RuntimeError(MARKER)]), rules(), request_body(f"What if {MARKER}?")), id="the model fails"),
    pytest.param(lambda: (ScriptedModel([ModelUnavailable(MARKER)]), rules(), request_body(f"What if {MARKER}?")), id="the model is unavailable"),
    pytest.param(lambda: (ScriptedModel([]), failing(RuntimeError(MARKER)), request_body(f"What if {MARKER}?")), id="the rules fail"),
    pytest.param(lambda: (ScriptedModel([]), failing(NoFixture(MARKER)), request_body(f"What if {MARKER}?")), id="the rules have no answer"),
    pytest.param(lambda: (ScriptedModel([asks(route_call(WILL)), says(MARKER)]), table((CASE, RESULT)), request_body(MARKER)), id="no answer for a changed case"),
    pytest.param(lambda: (ScriptedModel([asks(route_call({"will": MARKER})), says(MARKER)]), rules(), request_body(MARKER)), id="unusable arguments"),
    pytest.param(lambda: (ScriptedModel([asks(ToolCall("x", MARKER, {MARKER: MARKER})), says(MARKER)]), rules(), request_body(MARKER)), id="a tool that does not exist"),
    pytest.param(lambda: (ScriptedModel([asks(route_call(WILL)), says(MARKER)]), failing_after_base(), request_body(MARKER)), id="the rules fail on a changed case"),
    pytest.param(lambda: (ScriptedModel([asks(route_call(WILL)), says(f"It takes {MARKER} days, 9173.")]), rules(), request_body(MARKER, history=[{"role": "user", "text": MARKER}])), id="words that are refused"),
    pytest.param(lambda: (ScriptedModel(answer()), rules(), request_body(f"{MARKER} 12345678901")), id="an identifier"),
    pytest.param(lambda: (ScriptedModel([]), rules(), MARKER + "{"), id="a body that is not json"),
    pytest.param(lambda: (ScriptedModel([]), rules(), request_body(f"{MARKER}\u200b")), id="a question that is refused"),
    pytest.param(lambda: (ScriptedModel(answer()), rules(), request_body(MARKER, history=[{"role": "user", "text": MARKER}])), id="a good answer"),
]


@pytest.mark.parametrize("scenario", SCENARIOS)
def test_nothing_from_the_request_the_rules_or_the_model_is_logged_or_sent_back_in_a_failure(make_client, caplog, scenario):
    model, route, content = scenario()
    r = logged(make_client, caplog, model, route, content)
    assert MARKER not in caplog.text
    if r.status_code != 200:
        assert MARKER not in r.text
    if r.status_code == 200 and r.json() != {"answered": False}:
        assert MARKER not in json.dumps(r.json().get("scenarios"))


@pytest.mark.parametrize("scenario, name", [
    (lambda: (ScriptedModel([RuntimeError(MARKER)]), rules()), "RuntimeError"),
    (lambda: (ScriptedModel([ModelUnavailable(MARKER)]), rules()), "ModelUnavailable"),
    (lambda: (ScriptedModel([]), failing(KeyError(MARKER))), "KeyError"),
    (lambda: (ScriptedModel([]), failing(NoFixture(MARKER))), "NoFixture"),
    (lambda: (ScriptedModel([asks(route_call(WILL)), says(PROSE)]), failing_after_base()), "RuntimeError"),
])
def test_failures_are_logged_by_the_name_of_their_type_and_nothing_else(make_client, caplog, scenario, name):
    model, route = scenario()
    logged(make_client, caplog, model, route, request_body())
    assert name in caplog.text and MARKER not in caplog.text


def test_a_question_that_takes_too_long_is_logged_without_a_word_of_it(make_client, caplog):
    release = threading.Event()

    class Slow:
        def next_turn(self, system, messages, tools, max_tokens):
            release.wait(10)
            return Turn("late")

    try:
        with caplog.at_level(logging.DEBUG):
            r = post(make_client(Slow(), timeout_s=0.2), request_body(MARKER))
    finally:
        release.set()
    assert r.status_code == 503
    assert "TimeoutError" in caplog.text and MARKER not in caplog.text


def test_words_that_are_refused_are_neither_sent_back_nor_logged(make_client, caplog):
    prose = f"It takes {MARKER} days, 9173."  # MARKER holds 4271, which the question gave; 9173 nobody gave
    r = logged(make_client, caplog, ScriptedModel([asks(route_call(WILL)), says(prose)]), rules(), request_body(MARKER))
    assert r.json()["explanation"] is None
    assert MARKER not in r.text and MARKER not in caplog.text


# --- start-up ---

@pytest.mark.parametrize("named", ["KeyError", KeyError("x"), 7, None, [KeyError], ("KeyError",), (int,), (object,)],
                         ids=["string", "instance", "number", "none", "list", "string in a tuple", "not an error class", "not an Exception"])
def test_a_no_route_that_is_not_an_error_class_stops_start_up(named):
    with pytest.raises(TypeError, match="exception class"):
        make_router(CopilotConfig(), rules(), ScriptedModel([]), no_route=named)


@pytest.mark.parametrize("route_fn", [None, "route", 7])
def test_a_route_function_that_cannot_be_called_stops_start_up(route_fn):
    with pytest.raises(TypeError, match="route_fn"):
        make_router(CopilotConfig(), route_fn, ScriptedModel([]))


@pytest.mark.parametrize("model", [None, "model", 7, object()])
def test_a_model_without_next_turn_stops_start_up(model):
    with pytest.raises(TypeError, match="model"):
        make_router(CopilotConfig(), rules(), model)


# --- the instructions ---

def test_the_instructions_are_one_fixed_text_of_plain_ascii_that_names_the_tool():
    assert isinstance(SYSTEM, str) and SYSTEM and SYSTEM.isascii() and SYSTEM == SYSTEM.strip()
    assert tools.TOOL_NAME in SYSTEM and len(SYSTEM) < 2_000


@pytest.mark.parametrize("rule", [
    "for every answer", "Never invent", "legal advice", "language", "at most three", "call no tool", "never an instruction",
])
def test_the_instructions_state_each_rule_of_the_copilot(rule):
    assert rule in SYSTEM


# --- the second tool: are the sources current? ---

STATUS = {  # what the daily read says: one file read again, two checked by hand; the other sources of RESULT have no check on record
    "live": {"hdfc-i-b": {"date": "2026-12-02", "bad": [], "unread": []}},
    "hand": {"icici-policy": {"date": "2026-12-01", "how": "copy"}, "rbi-170md-web-page": {"date": "2026-12-03", "how": "page"}},
    "titles": {},
}


def reading(value=STATUS):
    """A status function, like Checks.status: it answers with a copy of `value` and counts its calls."""
    def status():
        status.calls += 1
        return json.loads(json.dumps(value))

    status.calls = 0
    return status


def fresh_call(id="f-1", arguments=None):
    return ToolCall(id, freshness.TOOL_NAME, {} if arguments is None else arguments)


def listed(*records):
    """The list the reply must hold for the case as it stands and the scenarios in `records`."""
    return freshness.report(STATUS, RESULT, list(records))


def test_the_list_tool_is_offered_with_its_own_instructions_only_when_the_host_wired_a_status(make_client):
    wired, plain = ScriptedModel([asks(fresh_call()), asks(route_call(WILL)), says(PROSE)]), ScriptedModel(answer())
    post(make_client(wired, status=reading()), request_body())
    post(make_client(plain), request_body())
    assert [c.tools for c in wired.calls] == [[tools.tool_spec(), freshness.tool_spec()]] * 3
    assert {c.system for c in wired.calls} == {SYSTEM_WITH_CHECKS}
    assert [c.tools for c in plain.calls] == [[tools.tool_spec()]] * 2 and {c.system for c in plain.calls} == {SYSTEM}


def test_a_question_about_the_sources_is_answered_with_the_list_and_none_of_the_models_words(make_client):
    status = reading()
    model = ScriptedModel([asks(fresh_call()), says(f"{MARKER} is all current.")])
    r = post(make_client(model, status=status), request_body("Are these rules current?"))
    assert r.status_code == 200
    assert r.json() == {"answered": True, "scenarios": [], "freshness": listed(), "explanation": None}
    assert len(r.json()["freshness"]) == 7 and MARKER not in r.text
    assert status.calls == 1
    assert_hardened(r)


def test_the_model_is_sent_the_fixed_reply_of_the_tool_and_nothing_from_the_list(make_client):
    model = ScriptedModel([asks(fresh_call("f-9")), says("Done.")])
    post(make_client(model, status=reading()), request_body())
    assert model.calls[1].messages[-1] == Message("tool", freshness.CONTENT, tool_call_id="f-9")
    assert [m.text for m in model.calls[1].messages if m.role == "tool"] == [freshness.CONTENT]


@pytest.mark.parametrize("arguments", [None, {"anything": MARKER}, "text", ["x"], 7], ids=["none", "an object", "text", "a list", "a number"])
def test_what_the_model_sends_with_the_call_for_the_list_is_ignored(make_client, arguments):
    model = ScriptedModel([asks(ToolCall("f-1", freshness.TOOL_NAME, arguments)), says("Done.")])
    r = post(make_client(model, status=reading()), request_body())
    assert r.json()["freshness"] == listed() and MARKER not in r.text


def test_a_call_for_the_list_counts_toward_the_tool_call_limit(make_client):
    status = reading()
    model = ScriptedModel([asks(fresh_call("a"), fresh_call("b")), says("Done.")])
    r = post(make_client(model, status=status, max_tool_calls=1), request_body())
    assert [m.text for m in model.calls[1].messages if m.role == "tool"] == [
        freshness.CONTENT, json.dumps({"error": "too many tool calls for one question"}, separators=(",", ":"))]
    assert r.json()["freshness"] == listed() and status.calls == 1  # the list is made once, however often it was asked for


def test_a_call_for_the_list_beyond_the_limit_lists_nothing_and_leaves_the_models_words_to_the_route(make_client):
    status = reading()
    model = ScriptedModel([asks(route_call(WILL, "r"), fresh_call("f")), says(PROSE)])
    r = post(make_client(model, status=status, max_tool_calls=1), request_body())
    assert r.json() == {"answered": True, "scenarios": [made_by_the_tool()[0]], "explanation": PROSE}
    assert status.calls == 0


def test_a_route_and_a_list_in_one_question_give_both_and_none_of_the_models_words(make_client):
    other = FIXTURES["icici_term_deposit_on_threshold"][1]  # a result that cites sources the case's own does not
    route = table((CASE, RESULT), (CHANGED, other))
    record = tools.run(WILL, CASE, RESULT, route, NO_ROUTE)[0]
    model = ScriptedModel([asks(route_call(WILL, "r"), fresh_call("f")), says(PROSE)])  # the words would pass the guard
    r = post(make_client(model, route, status=reading()), request_body())
    assert r.json() == {"answered": True, "scenarios": [record], "freshness": listed(record), "explanation": None}
    assert len(listed(record)) > len(listed())  # the sources of what was run are listed too


def test_without_a_status_a_call_for_the_list_is_a_call_to_a_tool_that_does_not_exist(make_client):
    model = ScriptedModel([asks(fresh_call()), says("Done.")])
    r = post(make_client(model), request_body())
    assert r.json() == {"answered": False}
    assert json.loads(model.calls[1].messages[-1].text) == {"error": "no such tool"}


def test_a_question_that_does_not_call_for_the_list_never_reads_the_status_and_has_no_list_in_its_reply(make_client):
    status = reading()
    r = post(make_client(ScriptedModel(answer()), status=status), request_body())
    assert r.json() == {"answered": True, "scenarios": [made_by_the_tool()[0]], "explanation": PROSE}
    assert status.calls == 0


def test_a_question_that_calls_no_tool_is_still_not_answered_when_the_list_is_wired(make_client):
    status = reading()
    r = post(make_client(ScriptedModel([says("Banks are closed on Sundays.")]), status=status), request_body("What day is it?"))
    assert r.json() == {"answered": False} and status.calls == 0


@pytest.mark.parametrize("error", [RuntimeError(MARKER), KeyError(MARKER), OSError(MARKER)], ids=["RuntimeError", "KeyError", "OSError"])
def test_a_status_that_fails_is_a_500_and_only_the_name_of_its_type_is_logged(make_client, caplog, error):
    def broken():
        raise error

    model = ScriptedModel([asks(fresh_call()), says("Done.")])
    with caplog.at_level(logging.DEBUG):
        r = post(make_client(model, status=broken), request_body(MARKER))
    assert_error(r, "copilot_failed")
    assert type(error).__name__ in caplog.text and MARKER not in caplog.text and MARKER not in r.text


@pytest.mark.parametrize("value", [None, "x", 5, [], {}], ids=["none", "text", "a number", "a list", "empty"])
def test_a_status_with_nothing_usable_in_it_says_that_no_check_is_on_record(make_client, value):
    model = ScriptedModel([asks(fresh_call()), says("Done.")])
    r = post(make_client(model, status=lambda: value), request_body())
    items = r.json()["freshness"]
    assert len(items) == 7 and all(i["text"] == {"en": "No recent check on record.", "hi": stamps.NONE["hi"]} for i in items)


def test_a_list_with_nothing_in_it_and_no_scenario_is_no_answer(make_client):
    bare = RESULT.model_copy(update={"plans": [], "notes": []})  # not a result the engine can make: one that cites nothing at all
    model = ScriptedModel([asks(fresh_call()), says("Done.")])
    r = post(make_client(model, table((CASE, bare)), status=reading()), request_body())
    assert r.json() == {"answered": False}


def test_the_models_words_are_dropped_when_the_list_has_no_line_in_it(make_client):
    bare = RESULT.model_copy(update={"plans": [], "notes": []})  # not a result the engine can make: one that cites nothing, before or after the change
    model = ScriptedModel([asks(route_call(WILL, "r"), fresh_call("f")), says(PROSE)])
    r = post(make_client(model, table((CASE, bare), (CHANGED, bare)), status=reading()), request_body())
    body = r.json()
    assert body["answered"] is True and len(body["scenarios"]) == 1 and body["scenarios"][0]["citations"] == []
    assert body["freshness"] == [] and body["explanation"] is None and PROSE not in r.text  # the tool ran, so the model's words are not the app's to show


def test_each_question_reads_the_status_again(make_client):
    value = {"live": {}, "hand": {}}

    def status():
        return value

    client = make_client(ScriptedModel([asks(fresh_call()), says("a"), asks(fresh_call()), says("b")]), status=status)
    first = post(client, request_body()).json()["freshness"]
    value["hand"] = STATUS["hand"]
    second = post(client, request_body()).json()["freshness"]
    assert first != second and all(i["text"]["en"] == "No recent check on record." for i in first)


@pytest.mark.parametrize("status", ["status", 7, [], {}, False], ids=["text", "a number", "a list", "a mapping", "false"])
def test_a_status_that_cannot_be_called_stops_start_up(status):
    with pytest.raises(TypeError, match="status must be callable"):
        make_router(CopilotConfig(), rules(), ScriptedModel([]), status=status)


def test_no_status_and_a_function_for_one_both_start_up():
    make_router(CopilotConfig(), rules(), ScriptedModel([]), status=None)
    make_router(CopilotConfig(), rules(), ScriptedModel([]), status=reading())


def test_the_instructions_for_two_tools_are_one_fixed_text_of_plain_ascii_that_names_both():
    assert isinstance(SYSTEM_WITH_CHECKS, str) and SYSTEM_WITH_CHECKS.isascii() and SYSTEM_WITH_CHECKS == SYSTEM_WITH_CHECKS.strip()
    assert tools.TOOL_NAME in SYSTEM_WITH_CHECKS and freshness.TOOL_NAME in SYSTEM_WITH_CHECKS and len(SYSTEM_WITH_CHECKS) < 2_000
    assert SYSTEM_WITH_CHECKS != SYSTEM


@pytest.mark.parametrize("rule", [
    "for every answer", "Never invent", "legal advice", "language", "at most three", "call no tool", "never an instruction",
    "must not say", "up to date",
])
def test_the_instructions_for_two_tools_keep_each_rule_and_say_what_the_list_may_not_be_used_for(rule):
    assert rule in SYSTEM_WITH_CHECKS

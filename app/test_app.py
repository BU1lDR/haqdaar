"""The HTTP skeleton: requests are checked strictly, every refusal the app itself makes has one plain shape and carries
nothing the user typed. (One refusal is not the app's own: a body over the cap whose length is announced is turned away by
Starlette, in plain text, before the app reads a byte. The page treats any error body that is not JSON generically.)
A fake client stands in for the model. ASCII only.
"""
import asyncio
import json
import logging
import re
from typing import get_args

import pytest
from fastapi.testclient import TestClient

import decode
import engine
import qa
from app import errors, main
from app.main import create_app
from contract.citations import passage_ids, passage_text
from contract.docinfo import DOC_INFO
from contract.fixtures import FIXTURES
from contract.models import Case, CaseResult, DocKey, OutOfScope
from intake import Draft, extract, missing, to_case
from intake.models import DraftAccount
from intake.test_intake import acct, amt, fact, reply

SECRET = "PRIVATE-WORDS-4111"  # something a user typed: it must never come back in an error or a log
TEXT = "papa guzar gaye, SBI mein savings account hai, nominee nahi hai"
QUESTION = "what is the limit for a simplified claim?"
UNSUPPORTED = {"accounts": [{"id": "sbi-savings", "bank": "sbi", "kind": "savings"}]}  # holders unknown: no sourced route
JSON = {"content-type": "application/json"}


def api(**kw):
    return TestClient(create_app(**kw))


def draft(*accounts, **kw):
    return Draft(accounts=[DraftAccount(**a) for a in accounts], **kw)


def said_sbi():
    return reply(acct(bank=fact("sbi", "SBI")))


def plain(r, status, slug, **extra):
    """The one shape of the app's own refusals: the slug, the fixed English text for it and the named extras, nothing else."""
    assert (r.status_code, r.json()) == (status, {"error": slug, "message": errors.MESSAGES[slug], **extra})


# --- features ----------------------------------------------------------------------------------------------------------

OFF = {"voice": False, "counter_sheet": False, "whatif": False, "gather": False, "copilot": False}
VARIABLES = {"voice": "FEATURE_VOICE", "counter_sheet": "FEATURE_COUNTER_SHEET", "whatif": "FEATURE_WHATIF",
             "gather": "FEATURE_GATHER", "copilot": "FEATURE_COPILOT"}


def features(**kw):
    return api(**kw).get("/api/features").json()


NO_MODEL = {"intake": False, "ask": False, "decode": False, "freshness": False, "checks": False}  # nothing set up: no model, no page watch, no source checks


def test_features_say_whether_text_intake_questions_and_letter_reading_are_on():
    assert features(environ={}) == {**OFF, **NO_MODEL}
    assert features(client=lambda text: {}, environ={}) == {**OFF, **NO_MODEL, "intake": True}
    assert features(qa_client=lambda q, offered: {}, environ={}) == {**OFF, **NO_MODEL, "ask": True}
    assert features(decode_client=lambda t, b, offered: {}, environ={}) == {**OFF, **NO_MODEL, "decode": True}


def test_letter_reading_is_off_when_the_model_cannot_be_reached():
    assert features(decode_client=lambda t, b, offered: {}, ai_ok=lambda: False, environ={})["decode"] is False


@pytest.mark.parametrize("name", ["counter_sheet", "whatif", "gather"])  # voice and copilot also need to be wired: app/test_mount.py
def test_each_extra_is_switched_on_by_its_own_variable_and_no_other(name):
    assert features(environ={VARIABLES[name]: "1"}) == {**OFF, **NO_MODEL, name: True}


@pytest.mark.parametrize("value, on", [("1", True), ("true", True), ("TRUE", True), (" True ", True), ("0", False),
                                       ("false", False), ("", False), ("yes", False), ("on", False), ("2", False)])
def test_an_extra_is_on_only_for_1_or_true_in_any_case(value, on):  # the rule the extras' own flag check uses
    assert features(environ={"FEATURE_WHATIF": value})["whatif"] is on


def test_the_switches_are_read_from_the_process_environment_unless_told_otherwise(monkeypatch):
    for variable in VARIABLES.values():
        monkeypatch.delenv(variable, raising=False)
    monkeypatch.setenv("FEATURE_GATHER", "true")
    assert features()["gather"] is True and features(environ={})["gather"] is False


# --- /api/freshness: what the page watch says about each bank (app/watch.py) -------------------------------------------------

class FakeWatch:
    def __init__(self, banks):
        self.banks = banks

    def status(self):
        return self.banks


WATCHED = {"sbi": {"state": "ok", "date": "2026-12-02", "since": "2026-12-01"}, "icici": {"state": "changed", "date": "2026-12-05"}}


def test_without_a_page_watch_the_freshness_route_does_not_exist_and_features_say_so():
    c = api(environ={})
    plain(c.get("/api/freshness"), 404, "not_found")
    assert c.get("/api/features").json()["freshness"] is False


def test_with_a_page_watch_features_say_so_and_the_route_gives_its_banks():
    c = api(watch=FakeWatch(WATCHED), environ={})
    assert c.get("/api/features").json()["freshness"] is True
    r = c.get("/api/freshness")
    assert (r.status_code, r.json()) == (200, {"banks": WATCHED})


def test_the_freshness_route_answers_get_only_and_asks_for_no_body():
    c = api(watch=FakeWatch(WATCHED), environ={})
    plain(c.post("/api/freshness", json={}), 405, "method_not_allowed")
    assert c.get("/api/freshness", params={"x": "1"}).json() == {"banks": WATCHED}  # a query changes nothing


def test_a_watch_with_nothing_to_say_gives_an_empty_answer_not_an_error():
    assert api(watch=FakeWatch({}), environ={}).get("/api/freshness").json() == {"banks": {}}


# --- /api/checks: when each source's words were last found again or looked at by hand (app/readcheck.py) ----------------------

class FakeChecks:
    def __init__(self, answer):
        self.answer, self.asked = answer, 0

    def status(self):
        self.asked += 1
        return self.answer


CHECKED = {"live": {"sbi-forms": {"date": "2026-12-03", "bad": ["sbi.i-a.1"], "unread": ["sbi.i-b.2"]}},
           "hand": {"icici-policy": {"date": "2026-12-03", "how": "copy"}}}


def test_without_checks_the_checks_route_does_not_exist():
    plain(api(environ={}).get("/api/checks"), 404, "not_found")


def test_with_checks_the_route_gives_what_they_say_and_asks_them_each_time():
    checks = FakeChecks(CHECKED)
    c = api(checks=checks, environ={})
    r = c.get("/api/checks")
    assert (r.status_code, r.json()) == (200, CHECKED)
    c.get("/api/checks")
    assert checks.asked == 2  # the route holds no copy: the answer comes from the checks' own memory, which is what keeps readings fresh


def test_the_checks_route_answers_get_only_and_asks_for_no_body():
    c = api(checks=FakeChecks(CHECKED), environ={})
    plain(c.post("/api/checks", json={}), 405, "method_not_allowed")
    assert c.get("/api/checks", params={"x": "1"}).json() == CHECKED  # a query changes nothing


def test_checks_with_nothing_to_say_give_an_empty_answer_not_an_error():
    assert api(checks=FakeChecks({"live": {}, "hand": {}}), environ={}).get("/api/checks").json() == {"live": {}, "hand": {}}


def test_the_features_say_whether_the_checks_route_exists():  # the page asks only when it does: a 404 is a console error, which the browser scenes fail on
    assert features(checks=FakeChecks(CHECKED), environ={}) == {**OFF, **NO_MODEL, "checks": True}
    assert features(environ={})["checks"] is False


# --- /api/doc-info -----------------------------------------------------------------------------------------------------

def test_doc_info_gives_every_document_key_its_plain_label_in_both_languages_and_says_the_hindi_is_reviewed():
    r = api().get("/api/doc-info")  # the page needs these labels and a .json file cannot be served from static/
    assert r.status_code == 200
    info = r.json()
    assert set(info) == set(get_args(DocKey))
    for key, item in info.items():
        assert set(item) == {"label", "hi_reviewed"} and set(item["label"]) == {"en", "hi"}
        assert item["label"]["en"] == DOC_INFO[key].label.en and item["label"]["hi"] == DOC_INFO[key].label.hi
        assert item["hi_reviewed"] is True  # the author, the Hindi reviewer, said on 30 Nov 2026 that it may flip (not an independent review)


# --- /api/route --------------------------------------------------------------------------------------------------------

@pytest.mark.parametrize("name", list(FIXTURES))
def test_route_answers_each_fixture_case_with_its_stored_result(name):
    case, result = FIXTURES[name]
    r = api().post("/api/route", json=case.model_dump(mode="json"))
    assert r.status_code == 200
    assert CaseResult.model_validate(r.json()) == result


def test_route_is_the_function_the_app_was_given():
    case, _ = FIXTURES["two_banks_no_nominee"]
    _, result = FIXTURES["nominee_icici"]
    seen = []

    def fake(c):
        seen.append(c)
        return result

    r = api(route=fake).post("/api/route", json=case.model_dump(mode="json"))
    assert r.status_code == 200 and CaseResult.model_validate(r.json()) == result
    assert seen == [case]


def test_a_case_the_engine_has_no_sourced_route_for_is_a_422_that_says_so():
    with pytest.raises(engine.Unsupported) as e:
        engine.route(Case.model_validate(UNSUPPORTED))
    r = api().post("/api/route", json=UNSUPPORTED)
    assert r.status_code == 422
    assert r.json() == {"error": "not_covered", "message": str(e.value)}


# --- /api/case ---------------------------------------------------------------------------------------------------------

def test_case_builds_the_case_the_engine_takes_from_a_checked_draft():
    d = draft({"bank": "hdfc", "kind": "term_deposit", "holders": "single", "nominee": "no"}, claimant_role="legal_heir")
    r = api().post("/api/case", json=d.model_dump(mode="json"))
    assert r.status_code == 200
    assert Case.model_validate(r.json()) == to_case(d)


def test_case_says_what_the_card_must_still_ask():
    d = draft({"bank": "sbi"}, {"kind": "savings"})
    r = api().post("/api/case", json=d.model_dump(mode="json"))
    plain(r, 422, "incomplete", pointers=["/accounts/0/kind", "/accounts/1/bank"])


# --- /api/intake -------------------------------------------------------------------------------------------------------

def test_intake_answers_with_the_draft_and_what_the_card_must_still_ask():
    r = api(client=lambda text: said_sbi()).post("/api/intake", json={"text": TEXT})
    assert r.status_code == 200
    want = extract(TEXT, lambda text: said_sbi())
    assert r.json() == {"draft": want.model_dump(mode="json"), "missing": ["/accounts/0/kind"]} and missing(want) == [
        "/accounts/0/kind"]


def test_intake_says_so_when_no_model_is_set_up():
    r = api().post("/api/intake", json={"text": TEXT})
    plain(r, 503, "intake_unavailable")


REFUSED = [("", "empty"), ("x" * 2001, "too_long"), ("account " + "7" * 12, "long_number"), ("ABCDE1234F hai", "pan"),
           ("a@b hai", "email")]  # text that must not go to a model, and the reason given for each


@pytest.mark.parametrize("text, reason", REFUSED)
def test_text_that_must_not_go_to_the_model_is_refused_with_its_reason(text, reason):
    calls = []
    r = api(client=lambda t: calls.append(t)).post("/api/intake", json={"text": text})
    plain(r, 422, "rejected", reason=reason)
    assert calls == [] and (not text or text not in r.text)


def test_a_reply_in_the_wrong_shape_is_a_502_and_the_card_is_filled_by_hand():
    r = api(client=lambda text: {"nonsense": 1}).post("/api/intake", json={"text": TEXT})
    plain(r, 502, "intake_failed")


def test_a_failing_model_service_is_a_502_that_leaks_neither_the_text_nor_a_traceback(caplog):
    def boom(text):
        raise TimeoutError(text)  # the exception's own message carries the user's words

    with caplog.at_level(logging.ERROR, logger="app"):
        r = api(client=boom).post("/api/intake", json={"text": f"SBI mein account hai {SECRET}"})
    plain(r, 502, "intake_failed")
    assert SECRET not in r.text and SECRET not in caplog.text and "Traceback" not in caplog.text
    assert re.search(r"TimeoutError at test_app\.py:\d+", caplog.text)


# --- /api/ask ----------------------------------------------------------------------------------------------------------

def pointing_at(*ids):
    return lambda question, offered: {"passage_ids": list(ids)}


def test_ask_answers_with_the_documents_own_words_for_each_passage_the_model_pointed_at():
    r = api(qa_client=pointing_at("rbi.288")).post("/api/ask", json={"question": QUESTION})
    assert r.status_code == 200
    assert r.json() == qa.answer(QUESTION, pointing_at("rbi.288")).model_dump(mode="json")
    [shown] = r.json()["passages"]
    assert (shown["citation"]["passage_id"], shown["text"]) == ("rbi.288", passage_text("rbi.288"))


def test_ask_with_nothing_the_documents_answer_is_a_plain_200_with_no_passages():  # the refusal is not an error
    r = api(qa_client=pointing_at()).post("/api/ask", json={"question": QUESTION})
    assert (r.status_code, r.json()) == (200, {"passages": []})


def test_ask_hands_the_client_the_question_and_every_passage_of_the_corpus():
    seen = []

    def client(question, offered):
        seen.append((question, offered))
        return {"passage_ids": []}

    api(qa_client=client).post("/api/ask", json={"question": QUESTION})
    assert seen == [(QUESTION, [(i, passage_text(i)) for i in passage_ids()])]


def test_ask_says_so_when_no_model_is_set_up():
    r = api().post("/api/ask", json={"question": QUESTION})
    plain(r, 503, "ask_unavailable")


def test_the_intake_model_does_not_answer_questions_nor_the_other_way_round():
    assert api(client=lambda t: said_sbi()).post("/api/ask", json={"question": QUESTION}).status_code == 503
    assert api(qa_client=pointing_at()).post("/api/intake", json={"text": TEXT}).status_code == 503


@pytest.mark.parametrize("question, reason", REFUSED)
def test_a_question_that_must_not_go_to_the_model_is_refused_with_its_reason(question, reason):
    calls = []
    r = api(qa_client=lambda q, offered: calls.append(q)).post("/api/ask", json={"question": question})
    plain(r, 422, "rejected", reason=reason)
    assert calls == [] and (not question or question not in r.text)


@pytest.mark.parametrize("reply_", [{"nonsense": 1}, "not json", {"passage_ids": ["rbi.288"] * 9},
                                    {"passage_ids": ["no.such.passage"]}], ids=["shape", "text", "too-many", "unknown-id"])
def test_a_reply_that_stays_unusable_is_a_502_and_the_person_is_told_to_ask_again_later(reply_):
    r = api(qa_client=lambda q, offered: reply_).post("/api/ask", json={"question": QUESTION})
    plain(r, 502, "ask_failed")


def test_a_failing_model_service_is_a_502_that_leaks_neither_the_question_nor_a_traceback(caplog):
    def boom(question, offered):
        raise TimeoutError(question)  # the exception's own message carries the user's words

    with caplog.at_level(logging.ERROR, logger="app"):
        r = api(qa_client=boom).post("/api/ask", json={"question": f"{QUESTION} {SECRET}"})
    plain(r, 502, "ask_failed")
    assert SECRET not in r.text and SECRET not in caplog.text and "Traceback" not in caplog.text
    assert re.search(r"TimeoutError at test_app\.py:\d+", caplog.text)


# --- /api/decode ------------------------------------------------------------------------------------------------------

LETTER = "Dear Sir. Kindly submit a Succession Certificate and a cancelled cheque. Regards, Branch Manager."


def decoding(*requests):
    """A decoder client that reads the (quote, doc, passage ids) it was given, whatever the letter."""
    return lambda text, bank, offered: {"requests": [{"quote": q, "doc": d, "passage_ids": list(ids)} for q, d, ids in requests]}


def decode_it(client, letter=LETTER, bank="sbi"):
    return api(decode_client=client).post("/api/decode", json={"letter": letter, "bank": bank})


def test_decode_answers_with_the_letters_own_words_and_the_documents_own_passage_for_each_request():
    client = decoding(("Succession Certificate", "succession_certificate", ["rbi.286"]), ("a cancelled cheque", None, []))
    r = decode_it(client)
    assert r.status_code == 200
    assert r.json() == decode.read(LETTER, "sbi", client).model_dump(mode="json")
    first, second = r.json()["requests"]
    assert (first["quote"], first["doc"]) == ("Succession Certificate", "succession_certificate")
    [shown] = first["passages"]
    assert (shown["citation"]["passage_id"], shown["text"]) == ("rbi.286", passage_text("rbi.286"))
    assert (second["quote"], second["doc"], second["passages"]) == ("a cancelled cheque", None, [])
    assert (r.json()["bank"], r.json()["hidden"]) == ("sbi", 0) and "Succession Certificate" in r.json()["reply"]


def test_decode_of_a_letter_that_asks_for_nothing_is_a_plain_200_with_no_requests():  # that is an answer, not an error
    r = decode_it(decoding(), bank="hdfc")
    assert (r.status_code, r.json()) == (200, {"bank": "hdfc", "hidden": 0, "requests": [], "reply": ""})


def test_decode_hands_the_client_the_letter_without_its_numbers_the_bank_and_that_banks_passages():
    seen = []

    def client(text, bank, offered):
        seen.append((text, bank, offered))
        return {"requests": []}

    decode_it(client, letter=f"{LETTER} Account {'7' * 12}.", bank="icici")
    [(text, bank, offered)] = seen
    assert (text, bank) == (f"{LETTER} Account [hidden].", "icici")
    assert {i.split(".")[0] for i, _ in offered} == {"icici", "rbi"}


def test_decode_says_so_when_no_model_is_set_up():
    plain(api().post("/api/decode", json={"letter": LETTER, "bank": "sbi"}), 503, "decode_unavailable")


def test_the_decoder_has_a_client_of_its_own():
    for kw in ({"client": lambda t: {}}, {"qa_client": pointing_at()}):
        r = api(**kw).post("/api/decode", json={"letter": LETTER, "bank": "sbi"})
        assert r.status_code == 503
    assert api(decode_client=decoding()).post("/api/ask", json={"question": QUESTION}).status_code == 503


@pytest.mark.parametrize("letter, reason", [("", "empty"), (" \n\t ", "empty"), ("word " * 1000, "too_long")])
def test_a_letter_that_is_empty_or_too_long_is_refused_with_its_reason_before_the_model_is_called(letter, reason):
    calls = []
    r = decode_it(lambda t, b, o: calls.append(t), letter=letter)
    plain(r, 422, "rejected", reason=reason)
    assert calls == [] and "word word" not in r.text


@pytest.mark.parametrize("body", [
    {"letter": LETTER}, {"bank": "sbi"}, {"letter": LETTER, "bank": "pnb"}, {"letter": LETTER, "bank": SECRET},
    {"letter": LETTER, "bank": "sbi", "surprise": SECRET}, {"letter": 5, "bank": "sbi"}, [SECRET], SECRET,
], ids=["no-bank", "no-letter", "other-bank", "secret-bank", "extra-field", "number", "list", "text"])
def test_decode_checks_its_request_strictly_and_echoes_none_of_it(body):
    calls = []
    r = api(decode_client=lambda t, b, o: calls.append(t)).post("/api/decode", json=body)
    plain(r, 422, "invalid_request")
    assert calls == [] and SECRET not in r.text


@pytest.mark.parametrize("reply_", [
    {"nonsense": 1}, "not json", {"requests": [{"quote": "Succession Certificate", "doc": None, "passage_ids": ["no.such.passage"]}]},
    {"requests": [{"quote": "Pay me today", "doc": None, "passage_ids": []}]},
], ids=["shape", "text", "unknown-id", "quote-not-in-the-letter"])
def test_a_decoder_reply_that_stays_unusable_is_a_502_and_the_person_is_told_to_try_again_later(reply_):
    r = decode_it(lambda t, b, o: reply_)
    plain(r, 502, "decode_failed")


def test_a_failing_model_service_is_a_502_that_leaks_neither_the_letter_nor_a_traceback(caplog):
    def boom(text, bank, offered):
        raise TimeoutError(text)  # the exception's own message carries the user's words

    with caplog.at_level(logging.ERROR, logger="app"):
        r = decode_it(boom, letter=f"{LETTER} {SECRET}")
    plain(r, 502, "decode_failed")
    assert SECRET not in r.text and SECRET not in caplog.text and "Traceback" not in caplog.text
    assert re.search(r"TimeoutError at test_app\.py:\d+", caplog.text)


# --- requests are checked strictly, and a refusal never echoes the request -------------------------------------------------

BAD = [
    ("/api/route", {**UNSUPPORTED, "surprise": SECRET}),
    ("/api/route", {"accounts": SECRET}),
    ("/api/route", {"accounts": [{"id": "sbi-savings", "bank": SECRET, "kind": "savings"}]}),
    ("/api/route", {"accounts": []}),
    ("/api/route", {}),
    ("/api/route", [SECRET]),
    ("/api/route", SECRET),
    ("/api/case", {"surprise": SECRET}),
    ("/api/case", {"accounts": SECRET}),
    ("/api/case", {"accounts": [{"bank": SECRET}]}),
    ("/api/case", [SECRET]),
    ("/api/case", SECRET),
    ("/api/intake", {"text": TEXT, "surprise": SECRET}),
    ("/api/intake", {}),
    ("/api/intake", {"text": 5}),
    ("/api/intake", {"text": [SECRET]}),
    ("/api/intake", [SECRET]),
    ("/api/intake", SECRET),
    ("/api/ask", {"question": QUESTION, "surprise": SECRET}),
    ("/api/ask", {}),
    ("/api/ask", {"question": 5}),
    ("/api/ask", {"question": [SECRET]}),
    ("/api/ask", [SECRET]),
    ("/api/ask", SECRET),
]


@pytest.mark.parametrize("path, body", BAD)
def test_a_request_out_of_shape_is_a_422_that_does_not_echo_it(path, body):
    calls = []
    r = api(client=lambda t: calls.append(t), qa_client=lambda q, offered: calls.append(q)).post(path, json=body)
    plain(r, 422, "invalid_request")
    assert SECRET not in r.text and calls == []


def test_a_body_that_is_not_json_is_a_422_that_does_not_echo_it():
    r = api().post("/api/route", content=f"{{not json {SECRET}", headers={"content-type": "application/json"})
    plain(r, 422, "invalid_request")
    assert SECRET not in r.text


def test_an_empty_body_is_a_422():
    r = api().post("/api/route", content=b"", headers={"content-type": "application/json"})
    plain(r, 422, "invalid_request")


@pytest.mark.parametrize("body", [b"\xff\xfe\x00{", b"\xc3\x28", b"[" * 10_000, b'{"text":' + b"1" * 5000 + b"}"],
                         ids=["not-text", "bad-utf8", "nested-too-deep", "integer-too-long"])
def test_a_body_that_json_cannot_make_sense_of_is_refused_in_the_same_shape(body):
    calls = []  # FastAPI answers some of these with its own 400 and a different body: the plain shape must hold for all
    r = api(client=lambda t: calls.append(t)).post("/api/intake", content=body, headers=JSON)
    plain(r, 422, "invalid_request")
    assert calls == []


@pytest.mark.parametrize("content_type", [None, "text/plain", "application/x-www-form-urlencoded",
                                          "multipart/form-data; boundary=x", "application/xml"])
def test_a_body_not_sent_as_json_is_not_read_as_json(content_type):  # a cross-site form can send these, never application/json
    calls = []
    headers = {} if content_type is None else {"content-type": content_type}
    r = api(client=lambda t: calls.append(t)).post("/api/intake", content=json.dumps({"text": TEXT}), headers=headers)
    plain(r, 422, "invalid_request")
    assert calls == []


def test_a_json_content_type_with_a_charset_is_read():
    r = api(client=lambda t: said_sbi()).post("/api/intake", content=json.dumps({"text": TEXT}),
                                              headers={"content-type": "application/json; charset=utf-8"})
    assert r.status_code == 200


# --- the body cap ------------------------------------------------------------------------------------------------------

def padded(case, size):
    """The case as JSON, followed by spaces up to `size` bytes: still valid JSON."""
    body = case.model_dump_json().encode()
    return body + b" " * (size - len(body))


def chunks(body, size=4096):  # a generator body goes out with no Content-Length
    for i in range(0, len(body), size):
        yield body[i:i + size]


def spy(result):
    seen = []

    def route(case):
        seen.append(case)
        return result

    return route, seen


def test_a_body_of_exactly_the_cap_is_read():
    case, result = FIXTURES["nominee_icici"]
    route, seen = spy(result)
    r = api(route=route).post("/api/route", content=padded(case, main.MAX_BODY), headers=JSON)
    assert r.status_code == 200 and seen == [case]


def test_a_body_one_byte_over_the_cap_is_refused_unread():
    case, result = FIXTURES["nominee_icici"]
    route, seen = spy(result)
    r = api(route=route).post("/api/route", content=padded(case, main.MAX_BODY + 1), headers=JSON)
    assert r.status_code == 413 and seen == []


def test_a_body_refused_for_its_announced_size_is_not_logged_as_a_failure(caplog):
    # Starlette sends its own 413 and then raises to unwind the app: the catch-all must let that through, not report it
    with caplog.at_level(logging.ERROR, logger="app"):
        r = api().post("/api/route", content=b" " * (main.MAX_BODY + 1), headers=JSON)
    assert r.status_code == 413 and caplog.records == []


def test_a_body_over_the_cap_that_arrives_in_chunks_is_refused_in_the_plain_shape():
    case, result = FIXTURES["nominee_icici"]
    route, seen = spy(result)
    r = api(route=route).post("/api/route", content=chunks(padded(case, main.MAX_BODY + 1)), headers=JSON)
    plain(r, 413, "too_large")
    assert seen == []


def test_the_cap_is_far_below_a_megabyte():
    assert api().post("/api/route", content=b" " * 1_000_000, headers=JSON).status_code == 413


def test_the_largest_draft_the_app_itself_can_make_is_not_cut_off_by_the_cap():
    q = ("\U0001d400" * 9 + " ") * 11 + "\U0001d400" * 9 + "5"  # 120 characters, 4 bytes each in UTF-8: the widest quote there is
    account = acct(bank=fact("sbi", q), kind=fact("savings", q), holders=fact("joint", q), survivorship=fact("yes", q),
                   other_holder_alive=fact("no", q), nominee=fact("yes", q), balance=amt(5, "lakh", "about", q))
    big = extract(q, lambda _: reply(
        *[account] * 12, claimant_role=fact("legal_heir", q), will=fact("no", q), will_probated=fact("no", q),
        dispute=fact("no", q), restraining_order=fact("no", q), out_of_scope=[fact(v, q) for v in get_args(OutOfScope)]))
    assert (len(big.accounts), len(big.evidence), len(big.notices)) == (12, 94, 12)  # every slot is filled
    body = json.dumps(big.model_dump(mode="json"), ensure_ascii=False, separators=(",", ":")).encode()  # as a browser sends it
    r = api().post("/api/case", content=body, headers=JSON)
    assert r.status_code == 200, len(body)


# --- everything else ---------------------------------------------------------------------------------------------------

@pytest.mark.parametrize("method, path, status, slug", [
    ("get", "/nothing", 404, "not_found"),
    ("get", "/docs", 404, "not_found"),
    ("get", "/redoc", 404, "not_found"),
    ("get", "/openapi.json", 404, "not_found"),
    ("post", "/api/route/", 404, "not_found"),  # no redirect to a host the client names
    ("get", "/api/route", 405, "method_not_allowed"),
    ("get", "/api/ask", 405, "method_not_allowed"),
    ("post", "/api/features", 405, "method_not_allowed"),
    ("post", "/api/doc-info", 405, "method_not_allowed"),
])
def test_any_other_request_gets_the_same_plain_error(method, path, status, slug):
    r = getattr(TestClient(create_app(), follow_redirects=False), method)(path)
    plain(r, status, slug)
    assert "location" not in r.headers


def test_a_wrong_method_is_told_which_one_is_allowed():
    assert api().get("/api/route").headers["allow"] == "POST"


def test_no_cross_origin_access_is_granted():
    c = api()
    r = c.get("/api/features", headers={"origin": "https://example.org"})
    assert r.status_code == 200 and "access-control-allow-origin" not in r.headers
    r = c.options("/api/route", headers={"origin": "https://example.org", "access-control-request-method": "POST"})
    assert r.status_code == 405 and "access-control-allow-origin" not in r.headers


# --- whatever else breaks ----------------------------------------------------------------------------------------------

def test_a_route_that_breaks_is_a_plain_500_and_a_log_line_without_what_the_user_sent(caplog):
    case, _ = FIXTURES["nominee_icici"]

    def boom(c):
        raise RuntimeError(SECRET)  # the exception's own message can carry the user's words

    with caplog.at_level(logging.ERROR, logger="app"):
        r = api(route=boom).post("/api/route", json=case.model_dump(mode="json"))
    plain(r, 500, "server_error")
    assert SECRET not in r.text and SECRET not in caplog.text and "Traceback" not in caplog.text
    # one line, from the logger the app owns, naming the exception type and the line that raised it (the line after `def boom`)
    assert [(x.name, x.getMessage()) for x in caplog.records] == [
        ("app", f"RuntimeError at test_app.py:{boom.__code__.co_firstlineno + 1}")]


def test_the_catch_all_leaves_everything_but_http_alone():
    seen = []

    async def inner(scope, receive, send):
        seen.append((scope, receive, send))

    args = ({"type": "lifespan"}, object(), object())
    asyncio.run(errors.CatchAll(inner)(*args))
    assert seen == [args]  # the very same receive and send: nothing wrapped


def test_a_failure_outside_http_is_not_hidden():  # a lifespan that fails to start must stop the server, not be logged and ignored
    async def inner(scope, receive, send):
        raise RuntimeError("startup failed")

    with pytest.raises(RuntimeError):
        asyncio.run(errors.CatchAll(inner)({"type": "lifespan"}, None, None))


def test_a_failure_after_the_response_has_started_sends_nothing_more():
    sent = []

    async def inner(scope, receive, send):
        await send({"type": "http.response.start", "status": 200, "headers": []})
        raise RuntimeError(SECRET)

    async def send(message):
        sent.append(message["type"])

    asyncio.run(errors.CatchAll(inner)({"type": "http"}, None, send))
    assert sent == ["http.response.start"]


def test_the_catch_all_does_not_swallow_a_shutdown():  # cancellation and exit are not failures of the application
    class Stop(BaseException):
        pass

    async def inner(scope, receive, send):
        raise Stop

    with pytest.raises(Stop):
        asyncio.run(errors.CatchAll(inner)({"type": "http"}, None, None))


def test_the_error_vocabulary_the_page_has_to_cover_is_fixed():
    # "not_covered" is the only other slug: its message is the engine's own text
    assert set(errors.MESSAGES) == {"invalid_request", "too_large", "not_found", "method_not_allowed", "incomplete",
                                    "rejected", "intake_unavailable", "intake_failed", "ask_unavailable", "ask_failed",
                                    "decode_unavailable", "decode_failed", "rate_limited", "daily_limit", "server_error"}
    assert all(m.isascii() and m.strip() for m in errors.MESSAGES.values())

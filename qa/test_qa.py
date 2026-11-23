"""Q&A tests. A fake client stands in for the model, so these pin the code around it: what may be sent, what the model
may pick, and that what is shown is the corpus's own text with its own citation. How often a real model picks the right
passage is measured by the eval harness, not here. ASCII only.
"""
import json

import pytest

from contract.citations import cite, passage_ids, passage_text
from intake.core import ATTEMPTS, MAX_TEXT
from qa import Rejected, Unusable, answer

QUESTION = "what is the limit for a simplified claim?"


def pick(*ids):
    return {"passage_ids": list(ids)}


def scripted(*replies):
    """A client that gives the replies in turn and the last one again; `calls` holds the question of each call."""
    calls = []

    def client(q, offered):
        calls.append(q)
        return replies[min(len(calls), len(replies)) - 1]

    return client, calls


# --- what is shown is the corpus's own ---------------------------------------------------------------------------------

def test_a_picked_passage_is_shown_as_the_corpus_own_text_with_its_own_citation():
    a = answer(QUESTION, lambda q, offered: pick("rbi.288"))
    [p] = a.passages
    assert p.citation == cite("rbi.288")
    assert (p.citation.passage_id, p.citation.locator) == ("rbi.288", "para 288")
    assert p.text == passage_text("rbi.288")
    assert p.text.startswith("A bank shall settle the claim up to the threshold limit based on:\n(1) Claim form")  # read from the corpus apart from the code


def test_an_empty_pick_is_a_refusal():
    assert answer(QUESTION, lambda q, offered: pick()).passages == []


# --- what the client is given ------------------------------------------------------------------------------------------

def test_the_client_gets_the_normalised_question_and_every_passage_in_corpus_order():
    seen = []

    def client(q, offered):
        seen.append((q, offered))
        return pick()

    answer("  what\u00a0is   the\tlimit?\u200b ", client)
    [(q, offered)] = seen
    assert q == "what is the limit?"
    assert [i for i, _ in offered] == passage_ids()
    assert all(t == passage_text(i) for i, t in offered)


# --- what the model may pick -------------------------------------------------------------------------------------------

BAD = {  # each breaks the agreed shape or names a passage the corpus does not have
    "not json": "not json",
    "cut off": '{"passage_ids": ["rbi.288"]',
    "json null": "null",
    "json list": '["rbi.288"]',
    "empty object": {},
    "none": None,
    "a number": 42,
    "ids as one string": {"passage_ids": "rbi.288"},
    "ids null": {"passage_ids": None},
    "id is a number": {"passage_ids": [288]},
    "an extra key": {"passage_ids": ["rbi.288"], "note": "x"},
    "id not in the corpus": {"passage_ids": ["rbi.99999"]},
    "one good id and one not": {"passage_ids": ["rbi.288", "rbi.99999"]},
    "empty id": {"passage_ids": [""]},
}


def test_a_reply_as_text_is_read_like_a_reply_as_a_dict():
    client, calls = scripted(json.dumps(pick("rbi.288")))
    assert answer(QUESTION, client) == answer(QUESTION, lambda q, offered: pick("rbi.288"))
    assert len(calls) == 1


def test_a_reply_that_breaks_the_shape_gets_one_retry():
    client, calls = scripted(pick("rbi.99999"), pick("rbi.288"))
    assert [p.citation.passage_id for p in answer(QUESTION, client).passages] == ["rbi.288"]
    assert len(calls) == 2


@pytest.mark.parametrize("bad", BAD.values(), ids=BAD.keys())
def test_a_reply_that_breaks_the_shape_twice_is_unusable(bad):
    client, calls = scripted(bad)
    with pytest.raises(Unusable):
        answer(QUESTION, client)
    assert len(calls) == ATTEMPTS


def test_a_pick_of_more_ids_than_the_cap_is_a_wrong_reply_and_is_not_cut():
    from qa.models import MAX_PICKS

    ids = passage_ids()[: MAX_PICKS + 1]
    client, calls = scripted(pick(*ids))
    with pytest.raises(Unusable):
        answer(QUESTION, client)
    assert len(calls) == ATTEMPTS
    assert len(answer(QUESTION, lambda q, offered: pick(*ids[:MAX_PICKS])).passages) == MAX_PICKS


def test_a_passage_picked_twice_is_shown_once_in_the_order_the_model_gave():
    a = answer(QUESTION, lambda q, offered: pick("rbi.290", "rbi.288", "rbi.290", "rbi.291"))  # not a palindrome: a reversal shows
    assert [p.citation.passage_id for p in a.passages] == ["rbi.290", "rbi.288", "rbi.291"]


def test_each_of_several_picked_passages_is_shown_with_its_own_text_and_citation():
    ids = ("rbi.290", "rbi.288", "rbi.291")
    a = answer(QUESTION, lambda q, offered: pick(*ids))
    assert [(p.citation, p.text) for p in a.passages] == [(cite(i), passage_text(i)) for i in ids]
    assert len({p.text for p in a.passages}) == len(ids)  # three different passages, so a text shown for the wrong id shows


# --- what may leave the server -----------------------------------------------------------------------------------------

SCREENED = {  # the question, and the reason it must be given; the client must never see any of them
    "empty": ("   ", "empty"),
    "too long": ("a" * (MAX_TEXT + 1), "too_long"),
    "a long number": ("my account is " + "7" * 12, "long_number"),
    "a PAN": ("pan " + "ABCDE" + "1234" + "F", "pan"),
    "an email address": ("mail me at a@b.co", "email"),
}


@pytest.mark.parametrize("question, reason", SCREENED.values(), ids=SCREENED.keys())
def test_a_question_that_must_not_leave_the_server_is_rejected_before_the_client_sees_anything(question, reason):
    client, calls = scripted(pick())
    with pytest.raises(Rejected) as e:
        answer(question, client)
    assert e.value.reason == reason
    assert calls == []


def test_a_client_exception_is_not_caught_and_not_retried():
    calls = []

    def client(q, offered):
        calls.append(q)
        raise TimeoutError

    with pytest.raises(TimeoutError):
        answer(QUESTION, client)
    assert len(calls) == 1

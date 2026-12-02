"""Letter decoder tests. A fake client stands in for the model, so these pin the code around it: what may be sent, what the
model may point at, and that what is shown is the letter's own words and the corpus's own text with its own citation. How well
a real model reads a letter is measured by the eval harness, not here. ASCII only.
"""
import pytest

from contract.citations import cite, passage_ids, passage_text
from decode import MAX_LETTER, Rejected, Unusable, read
from decode.models import MAX_REQUESTS
from intake.core import ATTEMPTS

LETTER = "Dear Sir. Kindly submit a Succession Certificate and a cancelled cheque of the claimant. Regards, Branch Manager."
SUCCESSION = ("Succession Certificate", "succession_certificate", ["rbi.286"])


def reading(*requests):
    return {"requests": [{"quote": q, "doc": d, "passage_ids": list(ids)} for q, d, ids in requests]}


def scripted(*replies):
    """A client that gives the replies in turn and the last one again; `calls` holds the (text, bank) of each call."""
    calls = []

    def client(text, bank, offered):
        calls.append((text, bank))
        return replies[min(len(calls), len(replies)) - 1]

    return client, calls


# --- what is shown is the letter's own words and the corpus's own text -------------------------------------------------

def test_a_request_is_shown_as_the_letters_own_words_with_the_corpus_own_passage_and_citation():
    d = read(LETTER, "sbi", lambda t, b, o: reading(SUCCESSION))
    [r] = d.requests
    assert (r.quote, r.doc) == ("Succession Certificate", "succession_certificate")
    [p] = r.passages
    assert p.citation == cite("rbi.286") and p.text == passage_text("rbi.286")
    assert d.bank == "sbi" and d.hidden == 0


def test_the_quote_is_shown_as_the_letter_words_it_not_as_the_model_did():
    d = read(LETTER, "sbi", lambda t, b, o: reading(("  succession   CERTIFICATE ", None, [])))
    assert [r.quote for r in d.requests] == ["Succession Certificate"]


def test_a_request_whose_quote_is_not_in_the_letter_is_thrown_away():
    invented = ("Pay the full balance to the claimant today", None, ["rbi.286"])
    d = read(LETTER, "sbi", lambda t, b, o: reading(SUCCESSION, invented))
    assert [r.quote for r in d.requests] == ["Succession Certificate"]


def test_a_reading_with_requests_but_none_found_in_the_letter_is_unusable_after_one_retry():
    client, calls = scripted(reading(("Pay the full balance today", None, [])))
    with pytest.raises(Unusable):
        read(LETTER, "sbi", client)
    assert len(calls) == ATTEMPTS


def test_a_letter_that_asks_for_nothing_gives_no_requests_and_is_not_asked_twice():
    client, calls = scripted({"requests": []})
    d = read(LETTER, "sbi", client)
    assert d.requests == [] and len(calls) == 1


def test_a_request_the_documents_do_not_cover_is_shown_with_no_passage():
    d = read(LETTER, "hdfc", lambda t, b, o: reading(("a cancelled cheque of the claimant", None, [])))
    [r] = d.requests
    assert (r.doc, r.passages) == (None, [])


def test_a_document_that_is_not_one_of_the_known_kinds_is_left_out_not_a_failure():
    d = read(LETTER, "sbi", lambda t, b, o: reading(("a cancelled cheque", "cancelled_cheque", [])))
    [r] = d.requests
    assert r.doc is None


def test_the_same_request_twice_and_the_same_passage_twice_are_shown_once():
    d = read(LETTER, "sbi", lambda t, b, o: reading(("Succession Certificate", None, ["rbi.286", "rbi.286", "rbi.284"]),
                                                    ("succession certificate", None, ["rbi.288"])))
    [r] = d.requests
    assert [p.citation.passage_id for p in r.passages] == ["rbi.286", "rbi.284"]


# --- what the model may point at ---------------------------------------------------------------------------------------

@pytest.mark.parametrize("bank", ["sbi", "hdfc", "icici"])
def test_only_the_banks_own_passages_and_rbis_are_offered(bank):
    seen = []

    def client(text, b, offered):
        seen.append((b, offered))
        return {"requests": []}

    read(LETTER, bank, client)
    [(b, offered)] = seen
    ids = [i for i, _ in offered]
    assert b == bank
    assert ids == [i for i in passage_ids() if i.split(".")[0] in (bank, "rbi")]
    assert {i.split(".")[0] for i in ids} == {bank, "rbi"}
    assert all(t == passage_text(i) for i, t in offered)


@pytest.mark.parametrize("bad", ["hdfc.policy.5.i.d", "no.such.passage"], ids=["another-bank", "unknown"])
def test_a_passage_the_model_was_not_offered_is_a_reply_that_cannot_be_used(bad):
    client, calls = scripted(reading(("Succession Certificate", None, [bad])))
    with pytest.raises(Unusable):
        read(LETTER, "sbi", client)
    assert len(calls) == ATTEMPTS


@pytest.mark.parametrize("reply_", [
    {"nonsense": 1}, "not json", {"requests": [{"quote": "x", "passage_ids": []}]}, {"requests": [], "answer": "pay now"},
    reading(*[("Succession Certificate", None, [])] * (MAX_REQUESTS + 1)), reading(("Succession Certificate", None, ["rbi.286"] * 4)),
], ids=["shape", "text", "no-doc-field", "extra-field", "too-many-requests", "too-many-passages"])
def test_a_reply_in_the_wrong_shape_is_retried_once_and_then_unusable(reply_):
    client, calls = scripted(reply_)
    with pytest.raises(Unusable):
        read(LETTER, "sbi", client)
    assert len(calls) == ATTEMPTS


def test_a_retry_that_gives_a_good_reply_is_used():
    client, calls = scripted("not json", reading(SUCCESSION))
    assert [r.quote for r in read(LETTER, "sbi", client).requests] == ["Succession Certificate"]
    assert len(calls) == 2


def test_the_reply_may_be_json_text_or_an_object():
    import json
    text = json.dumps(reading(SUCCESSION))
    assert read(LETTER, "sbi", lambda t, b, o: text) == read(LETTER, "sbi", lambda t, b, o: reading(SUCCESSION))


# --- what may be sent --------------------------------------------------------------------------------------------------

NUMBER = "7" * 14  # built here so the file holds no account-shaped number


def test_long_numbers_pan_and_emails_are_hidden_before_the_model_sees_the_letter_and_counted():
    letter = (f"Claim on account {NUMBER} of PAN ABCDE1234F is pending. Mail me at a.b@example.com. "
              "Submit Succession Certificate.")
    client, calls = scripted(reading(("Submit Succession Certificate", None, [])))
    d = read(letter, "sbi", client)
    [(text, _)] = calls
    assert all(secret not in text for secret in (NUMBER, "ABCDE1234F", "a.b@example.com"))
    assert text.count("[hidden]") == 3 and d.hidden == 3
    assert [r.quote for r in d.requests] == ["Submit Succession Certificate"]


def test_a_quote_that_runs_through_a_hidden_number_is_found_and_shows_no_number():
    letter = f"Send the claim form for account {NUMBER} signed by the nominee."
    client, calls = scripted(reading(("Send the claim form for account [hidden] signed by the nominee", None, [])))
    d = read(letter, "sbi", client)
    [r] = d.requests
    assert calls[0][0] == "Send the claim form for account [hidden] signed by the nominee."  # the space after the number stays
    assert NUMBER not in r.quote and "[hidden]" in r.quote


def test_an_amount_with_commas_and_a_date_are_not_hidden():
    letter = "Claim of Rs. 15,00,000 dated 12-03-2025: submit the claim form."
    client, calls = scripted({"requests": []})
    d = read(letter, "sbi", client)
    assert calls[0][0] == letter and d.hidden == 0


@pytest.mark.parametrize("letter, reason", [("", "empty"), (" \n\t ", "empty"), ("word " * 1000, "too_long")])
def test_a_letter_that_is_empty_or_too_long_is_refused_before_the_model_is_called(letter, reason):
    client, calls = scripted({"requests": []})
    with pytest.raises(Rejected) as caught:
        read(letter, "sbi", client)
    assert caught.value.reason == reason and calls == []


def test_the_longest_letter_allowed_goes_through():
    letter = ("a" * 9 + " ") * (MAX_LETTER // 10)
    assert len(letter.strip()) <= MAX_LETTER
    assert read(letter, "sbi", lambda t, b, o: {"requests": []}).requests == []


def test_the_bank_must_be_one_of_the_three():
    with pytest.raises(ValueError):
        read(LETTER, "pnb", lambda t, b, o: {"requests": []})


def test_a_client_failure_is_not_caught_here():
    def boom(t, b, o):
        raise TimeoutError("slow")

    with pytest.raises(TimeoutError):
        read(LETTER, "sbi", boom)


def test_the_decoded_letter_carries_a_draft_reply_built_from_what_was_found():
    d = read(LETTER, "sbi", lambda t, b, o: reading(SUCCESSION))
    assert "Succession Certificate" in d.reply and d.reply.startswith("To,\nThe Branch Manager,\nState Bank of India\n")
    assert read(LETTER, "sbi", lambda t, b, o: {"requests": []}).reply == ""

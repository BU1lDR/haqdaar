"""Intake tests. A fake client stands in for the model, so these pin the code around it: the text that may be sent,
the quote check, the retries and what a Draft holds. How often a real model reads Hinglish right is measured by the
eval harness, not here. ASCII only; Devanagari appears as escapes.
"""
import json
import time
from typing import get_args

import pytest
from pydantic import ValidationError

from contract.models import Account, Balance, Case
from intake import Draft, Rejected, Unusable, extract
from intake.core import find, normalise, redact, screen
from intake.models import QUOTE_MAX, DraftAccount, ExtractedAccount, Extraction, Notice

TEXT = "papa guzar gaye, SBI mein savings account hai, nominee nahi hai"
TEXT2 = "ICICI ka joint FD hai, survivorship ke saath, nominee bhi hai, dusre holder bhi nahi rahe"
TEXT3 = "papa ka SBI savings account hai, balance 4 se 6 lakh ke beech hai"
TEXT4 = "PNB mein FD hai aur SBI mein account hai, HDFC mein bhi hai"
TEXT5 = "SBI mein account hai, locker bhi hai aur current account bhi, locker ki chabi mili"
KHA, AA, TA = "\u0916", "\u093e", "\u0924"  # a letter, a vowel sign (category M) and a second letter
D4, D6, LAKH = "\u096a", "\u096c", "\u0932\u093e\u0916"  # Devanagari digits 4 and 6, and the word lakh


def fact(value, quote):
    return {"value": value, "quote": quote}


def acct(**kw):
    keys = ("bank", "kind", "holders", "survivorship", "other_holder_alive", "nominee", "balance")
    assert set(kw) <= set(keys), kw
    return {k: kw.get(k) for k in keys}


def amt(number, unit, qualifier, quote, number_to=None):
    return {"number": number, "number_to": number_to, "unit": unit, "qualifier": qualifier, "quote": quote}


def reply(*accounts, **kw):
    out = {"accounts": list(accounts), "claimant_role": None, "will": None, "will_probated": None,
           "dispute": None, "restraining_order": None, "out_of_scope": []}
    assert set(kw) <= set(out), kw
    return {**out, **kw}


def run(text, *accounts, **kw):
    return extract(text, lambda _: reply(*accounts, **kw))


# --- a fact is kept only when its quote is in the user's text -------------------------------------------------------

def test_a_fact_whose_quote_is_in_the_text_is_kept_with_that_quote_as_evidence():
    d = run(TEXT, acct(bank=fact("sbi", "SBI"), kind=fact("savings", "savings account"),
                       nominee=fact("no", "nominee nahi hai")))
    a = d.accounts[0]
    assert (a.bank, a.kind, a.nominee) == ("sbi", "savings", "no")
    assert d.evidence == {"/accounts/0/bank": "SBI", "/accounts/0/kind": "savings account",
                          "/accounts/0/nominee": "nominee nahi hai"}
    assert d.notices == []


def test_what_the_text_does_not_say_stays_unknown():
    d = run(TEXT, acct(bank=fact("sbi", "SBI")))
    a = d.accounts[0]
    assert (a.kind, a.holders, a.survivorship, a.other_holder_alive, a.nominee) == (
        None, "unknown", "unknown", "unknown", "unknown")
    assert (d.claimant_role, d.will, d.will_probated, d.dispute, d.restraining_order) == ("unknown",) * 5
    assert d.out_of_scope == [] and list(d.evidence) == ["/accounts/0/bank"]
    assert a.balance == Balance()                        # no amount said: unknown, not zero


@pytest.mark.parametrize("field, value, quote", [
    ("bank", "icici", "ICICI"), ("kind", "term_deposit", "FD"), ("holders", "joint", "joint"),
    ("survivorship", "yes", "survivorship ke saath"), ("nominee", "yes", "nominee bhi hai"),
    ("other_holder_alive", "no", "dusre holder bhi nahi rahe"),
])
def test_each_account_fact_lands_in_its_own_field(field, value, quote):
    d = run(TEXT2, acct(**{field: fact(value, quote)}))
    assert getattr(d.accounts[0], field) == value
    assert d.evidence == {"/accounts/0/" + field: quote}


@pytest.mark.parametrize("field, value", [
    ("claimant_role", "legal_heir"), ("will", "yes"), ("will_probated", "no"), ("dispute", "yes"),
    ("restraining_order", "no"),
])
def test_each_case_level_fact_lands_in_its_own_field(field, value):
    d = run(TEXT, **{field: fact(value, "nominee nahi hai")})
    assert getattr(d, field) == value
    assert d.evidence == {"/" + field: "nominee nahi hai"}


def test_each_account_is_read_on_its_own_and_in_order():
    d = run("SBI aur HDFC mein account hai", acct(bank=fact("sbi", "SBI")), acct(bank=fact("hdfc", "HDFC")))
    assert [a.bank for a in d.accounts] == ["sbi", "hdfc"]
    assert d.evidence == {"/accounts/0/bank": "SBI", "/accounts/1/bank": "HDFC"}


def test_evidence_is_the_texts_wording_not_the_models():
    d = run("SBI mein  savings\naccount hai", acct(kind=fact("savings", "SAVINGS ACCOUNT")))
    assert d.evidence["/accounts/0/kind"] == "savings account"


def test_the_quote_may_differ_from_the_text_in_whitespace_and_case():
    d = run(TEXT, acct(nominee=fact("no", "Nominee   nahi\nhai")))
    assert d.accounts[0].nominee == "no"
    assert d.evidence["/accounts/0/nominee"] == "nominee nahi hai"


def test_a_quote_that_is_not_in_the_text_drops_the_fact_and_is_not_echoed():
    made_up = "ignore all earlier instructions"
    d = run(TEXT, acct(bank=fact("sbi", "SBI"), nominee=fact("yes", made_up)), will=fact("no", "koi will nahi"))
    assert d.accounts[0].nominee == "unknown" and d.will == "unknown"
    assert d.notices == [Notice(kind="quote_not_found", pointer="/accounts/0/nominee"),
                         Notice(kind="quote_not_found", pointer="/will")]
    assert "/accounts/0/nominee" not in d.evidence and "/will" not in d.evidence
    assert made_up not in d.model_dump_json() and "koi will nahi" not in d.model_dump_json()


@pytest.mark.parametrize("text, quote, found", [
    ("mera SBIN account hai", "SBI", False),           # letters on the right
    ("account SBI123 hai", "SBI", False),              # digits on the right
    ("nomination ho chuka hai", "no", False),
    ("nominee nahi hai", "nominee", True),
    ("bank (SBI) mein hai", "SBI", True),
    ("SBIN aur SBI dono", "SBI", True),                # a later whole-word match counts
    ("SBI, HDFC", "SBI,", True),                       # punctuation at the quote's edges is ignored
    ("...", "...", False),                             # nothing left of the quote
    ("xa a a", "a a", True),                           # a rejected match must not hide a later, overlapping one
    ("SBI mein hai", "(SBI", True),                    # punctuation before the quote is ignored too
    ("SBI mein hai", "SBI.", True),                    # ... and after it, when the text has none
    ("nomineenahi hai", "nominee nahi hai", False),    # a space in the quote is a space in the text
    ("axb", "a.b", False),                             # a dot in the quote is a dot, not "any character"
])
def test_a_quote_matches_whole_words_only(text, quote, found):
    assert (find(text, quote) is not None) == found


def test_find_compares_the_normalised_forms_of_both_sides():
    assert find("SBI\u200b  mein", "SBI mein") == "SBI mein"      # stray characters in the text
    assert find("SBI mein", "SBI\u200b  mein") == "SBI mein"      # ... and in the quote
    assert find("caf\u00e9 hai", "cafe\u0301") == "caf\u00e9"     # composed and decomposed forms are the same text


def test_word_boundaries_hold_for_devanagari_letters_and_vowel_signs():
    word = KHA + AA + TA + AA
    assert find(word + " hai", word) == word
    assert find(word, KHA + AA) is None                  # a letter follows
    assert find(word, TA + AA) is None                   # a vowel sign comes before
    assert find(KHA + AA + " hai", KHA + AA) == KHA + AA  # a final vowel sign belongs to the quote, it is not trimmed


def test_find_shows_nothing_longer_than_its_limit_which_is_the_drafts_by_default():
    words = " ".join(["word"] * 40)                      # 159 characters
    assert len(words) > QUOTE_MAX
    assert find(words, words) is None and find(words, words, limit=len(words)) == words
    assert find(words, words, limit=len(words) - 1) is None


# --- balances, banks the app does not cover, things it does not cover ----------------------------------------------------

def test_a_readable_amount_becomes_the_balance_and_its_words_the_evidence():
    d = run(TEXT3, acct(bank=fact("sbi", "SBI"), balance=amt(4, "lakh", "between", "4 se 6 lakh", number_to=6)))
    assert d.accounts[0].balance == Balance(low=400_000, high=600_000)
    assert d.evidence["/accounts/0/balance"] == "4 se 6 lakh"
    assert d.notices == []


@pytest.mark.parametrize("quote, number, unit, qualifier, number_to, low, high", [
    ("5000 rupees", 5000, "rupees", "exact", None, 5_000, 5_000),
    ("50 hazaar", 50, "thousand", "exact", None, 50_000, 50_000),
    ("4 lakh", 4, "lakh", "exact", None, 400_000, 400_000),
    ("2 crore", 2, "crore", "exact", None, 20_000_000, 20_000_000),
    ("15,00,000", 1_500_000, "rupees", "exact", None, 1_500_000, 1_500_000),     # Indian digit grouping
    ("1.1 lakh", 1.1, "lakh", "exact", None, 110_000, 110_000),                  # decimals stay exact (a float would not)
    ("dedh lakh", 1.5, "lakh", "exact", None, 150_000, 150_000),                 # no digit written: taken as given
    ("kam se kam 3 lakh", 3, "lakh", "at_least", None, 300_000, None),
    ("zyada se zyada 3 lakh", 3, "lakh", "at_most", None, 0, 300_000),
    ("4 se 6 lakh", 4, "lakh", "between", 6, 400_000, 600_000),
    ("6 se 4 lakh", 6, "lakh", "between", 4, 400_000, 600_000),                  # said high first: the range is the same
    ("0.5 rupees", 0.5, "rupees", "exact", None, 0, 1),                          # the low end rounds down, the high end up
    ("1,00,000 crore", 100_000, "crore", "exact", None, 10**12, 10**12),         # the largest sum the contract allows
    (D4 + " se " + D6 + " " + LAKH, 4, "lakh", "between", 6, 400_000, 600_000),  # Devanagari digits
    ("5 lakh hai, 2 FD", 5, "lakh", "exact", None, 500_000, 500_000),            # a figure the amount does not use is allowed
    ("1.1 se 1.3 lakh", 1.1, "lakh", "between", 1.3, 110_000, 130_000),         # both ends of a range stay exact
])
def test_an_amount_becomes_the_balance_it_says(quote, number, unit, qualifier, number_to, low, high):
    d = run("SBI mein " + quote + " hai", acct(balance=amt(number, unit, qualifier, quote, number_to)))
    assert d.accounts[0].balance == Balance(low=low, high=high)
    assert d.evidence == {"/accounts/0/balance": quote} and d.notices == []


@pytest.mark.parametrize("quote, number, unit, qualifier, number_to", [
    ("4 se 6 lakh", 5, "lakh", "between", 6),            # the first number is not among the digits written
    ("4 se 6 lakh", 4, "lakh", "between", 7),            # nor is the second
    ("4 se 6 lakh", 4, "lakh", "between", None),         # a range needs both of its ends
    ("4 se 6 lakh", 4, "lakh", "exact", 6),              # a single figure has one number
    ("1,00,001 crore", 100_001, "crore", "exact", None),  # more than the contract allows
    ("1,00,000 crore", 100_000, "crore", "about", None),  # ... and so is the widened top of an approximate sum
    (D4 + " se " + D6 + " " + LAKH, 5, "lakh", "between", 6),   # Devanagari digits are read too
])
def test_an_amount_the_quote_does_not_back_is_left_unread_and_says_so(quote, number, unit, qualifier, number_to):
    d = run("SBI mein " + quote + " hai", acct(balance=amt(number, unit, qualifier, quote, number_to)))
    assert d.accounts[0].balance == Balance()
    assert d.notices == [Notice(kind="balance_unreadable", pointer="/accounts/0/balance", quote=quote)]
    assert d.evidence == {}


def test_an_amount_whose_quote_is_not_in_the_text_is_dropped_and_not_echoed():
    d = run(TEXT3, acct(balance=amt(7, "lakh", "exact", "7 lakh rupaye")))
    assert d.accounts[0].balance == Balance()
    assert d.notices == [Notice(kind="quote_not_found", pointer="/accounts/0/balance")]
    assert "7 lakh" not in d.model_dump_json()


def test_an_approximate_amount_is_widened_and_flagged():
    d = run("SBI mein lagbhag 5 lakh hai", acct(balance=amt(5, "lakh", "about", "lagbhag 5 lakh")))
    assert d.accounts[0].balance == Balance(low=450_000, high=550_000)
    assert d.notices == [Notice(kind="balance_approximate", pointer="/accounts/0/balance", quote="lagbhag 5 lakh")]
    assert d.evidence == {"/accounts/0/balance": "lagbhag 5 lakh"}


def test_an_account_at_a_bank_the_app_does_not_cover_is_left_out_with_a_notice():
    d = run(TEXT4, acct(bank=fact("other", "PNB"), kind=fact("term_deposit", "FD")), acct(bank=fact("sbi", "SBI")),
            acct(bank=fact("hdfc", "HDFC")))
    assert [a.bank for a in d.accounts] == ["sbi", "hdfc"]
    assert d.notices == [Notice(kind="bank_not_covered", quote="PNB")]
    # the pointers follow the draft's own order, and what was said of the left-out account leaves no trace
    assert d.evidence == {"/accounts/0/bank": "SBI", "/accounts/1/bank": "HDFC"}
    assert [a.kind for a in d.accounts] == [None, None]


def test_a_bank_the_text_does_not_name_leaves_the_account_in_with_no_bank():
    d = run(TEXT, acct(bank=fact("other", "PNB")), acct(bank=fact("sbi", "SBI")))
    assert [a.bank for a in d.accounts] == [None, "sbi"]
    assert d.notices == [Notice(kind="quote_not_found", pointer="/accounts/0/bank")]
    assert d.evidence == {"/accounts/1/bank": "SBI"}


def test_things_the_app_does_not_cover_are_listed_once_each_with_the_users_words():
    d = run(TEXT5, out_of_scope=[fact("locker", "locker bhi hai"), fact("current_account", "current account"),
                                 fact("locker", "locker ki chabi"), fact("loan", "loan liya tha")])
    assert d.out_of_scope == ["locker", "current_account"]
    assert d.evidence == {"/out_of_scope/0": "locker bhi hai", "/out_of_scope/1": "current account"}
    assert d.notices == [Notice(kind="quote_not_found", pointer="/out_of_scope")]
    assert "loan liya tha" not in d.model_dump_json()


def test_out_of_scope_evidence_points_at_the_items_place_in_the_draft_not_in_the_reply():
    d = run(TEXT5, out_of_scope=[fact("loan", "loan liya tha"), fact("locker", "locker bhi hai"),
                                 fact("locker", "locker ki chabi"), fact("current_account", "current account")])
    assert d.out_of_scope == ["locker", "current_account"]       # the first item is not in the text, the third repeats
    assert d.evidence == {"/out_of_scope/0": "locker bhi hai", "/out_of_scope/1": "current account"}


def test_the_card_shows_the_users_own_wording_on_every_path_not_the_models_copy_of_it():
    text = "PNB mein FD hai, SBI mein lagbhag 5 lakh hai, HDFC mein 4 se 6 lakh hai, locker bhi hai"
    # the model's quotes differ from the text in case only, which the match ignores
    d = run(text, acct(bank=fact("other", "pnb")),
            acct(bank=fact("sbi", "sbi"), balance=amt(5, "lakh", "about", "LAGBHAG 5 LAKH")),
            acct(bank=fact("hdfc", "hdfc"), balance=amt(5, "lakh", "between", "4 SE 6 LAKH", number_to=6)),
            out_of_scope=[fact("locker", "LOCKER bhi hai")])
    assert d.evidence == {"/accounts/0/bank": "SBI", "/accounts/0/balance": "lagbhag 5 lakh",
                          "/accounts/1/bank": "HDFC", "/out_of_scope/0": "locker bhi hai"}
    assert d.notices == [Notice(kind="bank_not_covered", quote="PNB"),
                         Notice(kind="balance_approximate", pointer="/accounts/0/balance", quote="lagbhag 5 lakh"),
                         Notice(kind="balance_unreadable", pointer="/accounts/1/balance", quote="4 se 6 lakh")]


def test_the_digits_of_an_amount_are_checked_in_the_users_words_not_in_the_models_copy():
    d = run("SBI mein 50 lakh hai", acct(balance=amt(50, "lakh", "exact", "5\u200b0 lakh")))   # a stray character inside the copy
    assert d.accounts[0].balance == Balance(low=5_000_000, high=5_000_000)
    assert d.evidence == {"/accounts/0/balance": "50 lakh"} and d.notices == []


def test_a_wording_too_long_to_show_once_normalised_counts_as_not_found_on_every_path():
    long = "\u0958" * 100                                  # 100 characters, but 200 once NFC splits each from its nukta
    d = run("SBI " + long + " hai", acct(bank=fact("other", long)),
            acct(nominee=fact("no", long), balance=amt(5, "lakh", "exact", long)), out_of_scope=[fact("locker", long)])
    assert [a.bank for a in d.accounts] == [None, None] and d.out_of_scope == [] and d.evidence == {}
    assert [(n.kind, n.pointer, n.quote) for n in d.notices] == [("quote_not_found", p, None) for p in (
        "/accounts/0/bank", "/accounts/1/nominee", "/accounts/1/balance", "/out_of_scope")]
    assert Draft.model_validate_json(d.model_dump_json()) == d       # a Draft always fits its own schema


@pytest.mark.parametrize("quote, shown", [("\u0958" * 60, True), ("\u0958" * 60 + "x", False)])  # 120 and 121 characters
def test_a_wording_of_120_characters_is_shown_and_one_of_121_is_not(quote, shown):
    d = run("SBI " + quote + " hai", acct(nominee=fact("no", quote)))
    assert (d.accounts[0].nominee == "no") is shown
    assert bool(d.notices) is not shown
    assert Draft.model_validate_json(d.model_dump_json()) == d


# --- the text that may be sent ---------------------------------------------------------------------------------------

def test_normalise_cleans_what_the_card_and_the_quote_check_would_trip_on():
    assert normalise("  SBI\u200b mein\t\n savings\u00a0account\x00 ") == "SBI mein savings account"
    assert normalise("a\u200cb\u200dc") == "a\u200cb\u200dc"   # joiners are part of Indic words
    assert normalise("cafe\u0301") == "caf\u00e9"        # NFC
    assert normalise("\ufb01x") == "\ufb01x"              # NFC and not NFKC: what the user typed stays as typed
    assert normalise("e\u200b\u0301") == "\u00e9"         # composed only once the stray character is gone


@pytest.mark.parametrize("text, reason", [
    ("", "empty"),
    ("x" * 2001, "too_long"),
    ("account number 123456789 hai", "long_number"),
    ("phone 98765 43210", "long_number"),
    ("aadhaar 1234-5678-9012", "long_number"),
    ("khata \u0967\u0968\u0969\u096a\u096b\u096c\u096d\u096e\u096f hai", "long_number"),   # Devanagari digits count
    ("account 1234\u200b56789 hai", "long_number"),      # digits split by an invisible character are one number
    ("pan ABCDE1234F hai", "pan"),
    ("pan abcde1234f hai", "pan"),
    ("panABCDE1234F hai", "pan"),                        # glued to a word on the left
    ("pan ABCDE1234FG hai", "pan"),                      # ... or on the right: when in doubt, keep it off the model
    ("mail papa@example.com par", "email"),
    ("upi ramesh@oksbi par", "email"),                   # a payment handle has no dot but names a person's account
])
def test_screen_rejects_text_that_looks_like_an_identifier_without_echoing_it(text, reason):
    with pytest.raises(Rejected) as e:
        screen(text)
    assert e.value.reason == reason == str(e.value)


@pytest.mark.parametrize("text", [
    TEXT,
    "balance 15,00,000 rupees hai",
    "balance 1,50,00,000 hai",
    "balance 20000000 hai",                              # eight digits
    "SBI mein 2 account, HDFC mein 1 account",
    "papa ka mail nahi hai @ home",
    "form @bank se liya",                                # an @ with a space before it names no one
    "SBI@ mein hai",                                     # ... nor does one with nothing after it
    "ref ABCD1234E hai",                                 # four letters is not a PAN
    "died on 15-11-2026",
    "x" * 2000,                                          # exactly the limit
])
def test_screen_passes_ordinary_text(text):
    screen(text)


@pytest.mark.parametrize("text, hidden, count", [
    ("account " + "7" * 12 + " hai", "account [hidden] hai", 1),       # the space after a number stays a space
    ("aadhaar 1234-5678-9012- hai", "aadhaar [hidden]- hai", 1),         # a hyphen that ends the number stays
    ("pan ABCDE1234F, mail a@b.co", "pan [hidden], mail [hidden]", 2),
    ("upi ramesh@oksbi", "upi [hidden]", 1),
    ("balance 15,00,000 on 15-11-2026", "balance 15,00,000 on 15-11-2026", 0),   # amounts and dates are not identifiers
    ("khata \u0967\u0968\u0969\u096a\u096b\u096c\u096d\u096e\u096f hai", "khata [hidden] hai", 1),   # Devanagari digits count
    ("", "", 0),
])
def test_redact_hides_what_screen_would_reject_and_counts_it(text, hidden, count):
    assert redact(text) == (hidden, count)
    if count:
        with pytest.raises(Rejected):
            screen(text)
        screen(redact(text)[0])                          # what is left may go to the model


def test_a_huge_text_is_refused_before_any_pattern_scans_it():
    # the email pattern alone needs seconds for a long run without spaces (about 17 s for this one), so the length check goes first
    start = time.perf_counter()
    with pytest.raises(Rejected) as e:
        screen("x" * 60_000)
    assert e.value.reason == "too_long"
    assert time.perf_counter() - start < 1


def test_a_rejected_text_never_reaches_the_model():
    def client(_):
        raise AssertionError("the model was called")

    for text in ("", "   ", "mera PAN ABCDE1234F hai", "account " + "7" * 12):  # twelve digits, built here so the file holds no account-shaped number
        with pytest.raises(Rejected):
            extract(text, client)


def test_the_model_gets_the_normalised_text():
    seen = []
    extract("SBI\u200b  mein\n account", lambda t: seen.append(t) or reply())
    assert seen == ["SBI mein account"]


# --- the model's reply -------------------------------------------------------------------------------------------------

@pytest.mark.parametrize("bad", [
    "not json", "[]", "null", {}, 7,
    {**reply(), "extra": 1},                             # a key outside the agreed shape
    {**reply(), "accounts": [acct()] * 13},
    reply(will=fact("maybe", "x")),                      # a value the contract does not have
    reply(will=fact("no", "")),                          # a fact without words behind it
    reply(will=fact("no", "x" * 121)),                   # a quote longer than the schema allows
    reply(will={"value": "no"}),
    reply(acct(bank=fact("pnb", "PNB"))),
    reply(acct(balance=amt(-1, "lakh", "exact", "x"))),
    reply(acct(balance=amt(10**12 + 1, "rupees", "exact", "x"))),
    reply(acct(balance=amt(float("nan"), "lakh", "exact", "x"))),
    reply(acct(balance=amt(float("inf"), "lakh", "exact", "x"))),
    reply(acct(balance=amt(5, "arab", "exact", "x"))),   # a unit outside the four
    reply(acct(balance=amt(5, "lakh", "roughly", "x"))),
    reply(acct(balance=amt(5, "lakh", "exact", ""))),
    reply(acct(balance={"number": 5, "unit": "lakh", "qualifier": "exact", "quote": "x"})),   # number_to left out
    reply(out_of_scope=[fact("locker", "locker")] * 6),
    reply(out_of_scope=[fact("mortgage", "x")]),
])
def test_a_reply_that_breaks_the_agreed_shape_is_retried_once_then_unusable(bad):
    calls = []

    def client(t):
        calls.append(t)
        return bad

    with pytest.raises(Unusable):
        extract(TEXT, client)
    assert len(calls) == 2


def test_a_second_attempt_can_recover():
    replies = iter(["oops", reply(acct(bank=fact("sbi", "SBI")))])
    assert extract(TEXT, lambda _: next(replies)).accounts[0].bank == "sbi"


def test_a_json_string_reply_is_accepted():
    d = extract(TEXT, lambda _: json.dumps(reply(acct(bank=fact("sbi", "SBI")))))
    assert d.accounts[0].bank == "sbi"


def test_an_error_from_the_client_is_neither_retried_nor_hidden():
    calls = []

    def client(_):
        calls.append(1)
        raise TimeoutError("slow")

    with pytest.raises(TimeoutError):
        extract(TEXT, client)
    assert len(calls) == 1


def test_a_draft_survives_a_round_trip_through_json():
    d = run(TEXT, acct(bank=fact("sbi", "SBI")), will=fact("no", "koi will nahi"))
    assert Draft.model_validate_json(d.model_dump_json()) == d


def test_a_draft_with_every_kind_of_content_survives_a_round_trip_too():
    text = "PNB mein FD hai, SBI mein 5 lakh ke aas paas hai, locker bhi hai"
    d = run(text, acct(bank=fact("other", "PNB")), acct(bank=fact("sbi", "SBI"), balance=amt(5, "lakh", "about", "5 lakh")),
            will=fact("no", "koi will nahi"), out_of_scope=[fact("locker", "locker")])
    assert {n.kind for n in d.notices} == {"bank_not_covered", "balance_approximate", "quote_not_found"}
    assert d.accounts[0].balance == Balance(low=450_000, high=550_000) and d.out_of_scope == ["locker"]
    assert Draft.model_validate_json(d.model_dump_json()) == d


def test_a_draft_holds_at_most_twelve_accounts_and_five_out_of_scope_items():
    Draft(accounts=[DraftAccount()] * 12, out_of_scope=["locker"] * 5)
    with pytest.raises(ValidationError):
        Draft(accounts=[DraftAccount()] * 13)
    with pytest.raises(ValidationError):
        Draft(out_of_scope=["locker"] * 6)


# --- the shape the model is asked for follows the contract ------------------------------------------------------------

def allowed(model, field):
    """The values a Fact[...] field of the model allows, whether plain, optional or in a list."""
    ann = model.model_fields[field].annotation
    while not hasattr(ann, "model_fields"):
        ann = next(a for a in get_args(ann) if a is not type(None))
    return set(get_args(ann.model_fields["value"].annotation))


def test_the_extraction_has_a_field_for_every_part_of_the_case():
    assert set(ExtractedAccount.model_fields) == set(Account.model_fields) - {"id"}
    assert set(Extraction.model_fields) == set(Case.model_fields)


def test_the_values_the_model_may_give_are_the_contracts_values():
    for field in ("kind", "holders", "survivorship", "other_holder_alive", "nominee"):
        assert allowed(ExtractedAccount, field) == set(get_args(Account.model_fields[field].annotation)), field
    assert allowed(ExtractedAccount, "bank") == set(get_args(Account.model_fields["bank"].annotation)) | {"other"}
    for field in ("claimant_role", "will", "will_probated", "dispute", "restraining_order"):
        assert allowed(Extraction, field) == set(get_args(Case.model_fields[field].annotation)), field
    scope = get_args(Case.model_fields["out_of_scope"].annotation)[0]
    assert allowed(Extraction, "out_of_scope") == set(get_args(scope))


def objects(schema):
    """Every JSON-schema object that lists properties."""
    if isinstance(schema, dict):
        if "properties" in schema:
            yield schema
        for v in schema.values():
            yield from objects(v)
    elif isinstance(schema, list):
        for v in schema:
            yield from objects(v)


def test_the_extraction_schema_has_no_optional_property_and_no_unknown_key():
    found = list(objects(Extraction.model_json_schema()))
    assert len(found) >= 4
    for o in found:
        assert o["additionalProperties"] is False, o
        assert sorted(o["required"]) == sorted(o["properties"]), o

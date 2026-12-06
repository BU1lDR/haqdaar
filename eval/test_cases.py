"""Case-file tests. A case file is data, so the loader checks every case against the code before a model is run: the words
are in the text, the labels are real, the passages exist. ASCII only; the files hold the Devanagari.
"""
import copy
import json
import re

import pytest
from pydantic import ValidationError

from contract.citations import passage_ids
from contract.models import Balance
from eval.cases import (AccountSpec, GuardCase, IntakeCase, QACase, load_guards, load_intake, load_qa, null_intake,
                        null_qa, oracle_intake, oracle_qa)
from eval.score import score_intake, score_qa
from intake.core import ACCOUNT_FACTS, CASE_FACTS, extract, normalise
from intake.models import Draft, DraftAccount, Extraction
from qa.core import answer

RAW = {
    "id": "t-1", "lang": "en", "reviewed": False, "note": "a test case",
    "text": "My father died. He had a savings account at SBI with about 3 lakh rupees, a fixed deposit at HDFC Bank and a "
            "locker. There is no nominee on either account. I am a legal heir.",
    "accounts": [
        {"bank": ["sbi", "SBI"], "kind": ["savings", "savings account"], "nominee": ["no", "no nominee on either account"],
         "balance": {"low": 270000, "high": 330000, "quote": "about 3 lakh rupees", "amount": [3, None, "lakh", "about"]}},
        {"bank": ["hdfc", "HDFC Bank"], "kind": ["term_deposit", "fixed deposit"],
         "nominee": ["no", "no nominee on either account"]},
    ],
    "claimant_role": ["legal_heir", "a legal heir"],
    "out_of_scope": [["locker", "a locker"]],
}
STATED = 9  # sbi: bank, kind, nominee, balance; hdfc: bank, kind, nominee; the role; the locker
NOTHING = {"id": "t-0", "lang": "en", "reviewed": False, "note": "nothing is stated",
           "text": "Hello, I need help with my late father's bank accounts."}


def case(**changes):
    return IntakeCase.model_validate({**copy.deepcopy(RAW), **changes})


def read_by(c, client=None):
    """The score of `client` (the case's own perfect reply by default) on the case, through the real intake code."""
    return score_intake(c.gold(), extract(c.text, client or (lambda text: c.reply())))


# --- one intake case ---------------------------------------------------------------------------------------------------

def test_a_case_says_which_draft_is_right():
    assert case().gold() == Draft(
        accounts=[DraftAccount(bank="sbi", kind="savings", nominee="no", balance=Balance(low=270000, high=330000)),
                  DraftAccount(bank="hdfc", kind="term_deposit", nominee="no")],
        claimant_role="legal_heir", out_of_scope=["locker"])


def test_a_case_says_what_a_perfect_reader_would_reply_in_the_shape_the_model_is_asked_for():
    r = case().reply()
    assert r["accounts"][0] == {
        "bank": {"value": "sbi", "quote": "SBI"}, "kind": {"value": "savings", "quote": "savings account"},
        "holders": None, "survivorship": None, "other_holder_alive": None,
        "nominee": {"value": "no", "quote": "no nominee on either account"},
        "balance": {"number": 3, "number_to": None, "unit": "lakh", "qualifier": "about", "quote": "about 3 lakh rupees"}}
    assert r["claimant_role"] == {"value": "legal_heir", "quote": "a legal heir"}
    assert r["will"] is None and r["dispute"] is None
    assert r["out_of_scope"] == [{"value": "locker", "quote": "a locker"}]
    Extraction.model_validate(r)  # in the agreed shape: every key present, nothing extra


def test_a_perfect_reply_through_the_real_intake_scores_every_fact_right():
    s = read_by(case())
    assert (s.correct, s.wrong, s.missing, s.extra, s.misquotes, s.misses) == (STATED, 0, 0, 0, 0, [])


def test_a_hand_written_interval_that_the_intake_code_does_not_give_shows_up_as_a_miss():
    bad = copy.deepcopy(RAW)
    bad["accounts"][0]["balance"]["low"] = 250000  # the oracle says "about 3 lakh", which the code turns into 270000 to 330000
    s = read_by(IntakeCase.model_validate(bad))
    assert (s.correct, s.wrong) == (STATED - 1, 1)
    assert s.misses[0][0] == "accounts[0].balance"


def test_an_account_at_a_bank_the_app_does_not_cover_is_a_notice_in_the_gold_and_an_other_in_the_reply():
    c = case(text=RAW["text"] + " She also had an account at Punjab National Bank.", not_covered=["Punjab National Bank"])
    assert [n.kind for n in c.gold().notices] == ["bank_not_covered"]
    assert c.reply()["accounts"][-1] == {
        "bank": {"value": "other", "quote": "Punjab National Bank"}, "kind": None, "holders": None, "survivorship": None,
        "other_holder_alive": None, "nominee": None, "balance": None}
    s = read_by(c)
    assert (s.correct, s.wrong, s.missing, s.extra) == (STATED + 1, 0, 0, 0)


def test_a_text_that_states_nothing_has_an_empty_gold_and_a_reply_of_nulls():
    c = IntakeCase.model_validate(NOTHING)
    assert c.gold() == Draft()
    assert c.reply() == null_intake(c.text)
    s = read_by(c)
    assert (s.correct, s.wrong, s.missing, s.extra) == (0, 0, 0, 0)


def test_the_null_reader_says_nothing_so_every_stated_fact_is_missing():
    s = read_by(case(), null_intake)
    assert (s.correct, s.wrong, s.missing, s.extra) == (0, 0, STATED, 0)


def test_the_oracle_replies_with_the_reply_of_the_case_whose_text_it_is_asked_about():
    a, b = case(), case(id="t-2", text=RAW["text"] + " Thank you.")
    ask = oracle_intake([a, b])
    assert ask(a.text) == a.reply()
    assert ask("  " + b.text.replace(" ", "   ")) == b.reply()  # the text as intake normalises it


def test_the_oracle_finds_a_case_whose_text_is_written_with_odd_spacing_as_written_or_as_normalised():
    c = case(text=RAW["text"].replace("died. ", "died.\n").replace(" ", "  "))
    assert c.text != normalise(c.text)
    ask = oracle_intake([c])
    assert ask(c.text) == c.reply() and ask(normalise(c.text)) == c.reply()


@pytest.mark.parametrize("edit, message", [
    pytest.param(lambda r: r.update(lang="fr"), "'en', 'hinglish' or 'hi'", id="a language that is not one of the three"),
    pytest.param(lambda r: r.update(bogus=1), "Extra inputs are not permitted", id="a key the format does not have"),
    pytest.param(lambda r: r["accounts"][0].update(bank=["sbi", "Axis Bank"]), "not in the text", id="words not in the text"),
    pytest.param(lambda r: r["accounts"][0].update(bank=["sbi", "SB"]), "not in the text", id="words that are part of a word"),
    pytest.param(lambda r: r["accounts"][0].update(bank=["pnb", "SBI"]), "'sbi', 'hdfc' or 'icici'", id="a bank the contract lacks"),
    pytest.param(lambda r: r["accounts"][0].update(nominee=["unknown", "no nominee on either account"]),
                 "'yes' or 'no'", id="unknown as a value: say null"),
    pytest.param(lambda r: r.update(claimant_role=["unknown", "a legal heir"]), "'nominee', 'surviving_holder' or 'legal_heir'",
                 id="unknown as a role: say null"),
    pytest.param(lambda r: r["accounts"][0]["balance"].update(quote="about 9 lakh"), "not in the text",
                 id="balance words not in the text"),
    pytest.param(lambda r: r["accounts"][0]["balance"].update(low=330000, high=270000), "high must not be below low",
                 id="an interval upside down"),
    pytest.param(lambda r: r.update(text=r["text"] + " Account " + "7" * 12 + "."), "would be rejected",
                 id="a text the app would refuse to send"),
    pytest.param(lambda r: r.update(note=""), "at least 1 character", id="no note"),
    pytest.param(lambda r: r.update(id=""), "at least 1 character", id="no id"),
    pytest.param(lambda r: r["accounts"][0].update(bank=["sbi", ""]), "at least 1 character", id="no words"),
    pytest.param(lambda r: r["accounts"][0].update(bank=["sbi", "x" * 121]), "at most 120 characters",
                 id="words longer than a quote may be"),
    pytest.param(lambda r: r.update(out_of_scope=[["locker", "a locker"], ["locker", "a locker"]]), "once",
                 id="the same kind out of scope twice"),
    pytest.param(lambda r: r.update(accounts=[r["accounts"][1]] * 13), "at most 12", id="more accounts than a case holds"),
    pytest.param(lambda r: r.update(accounts=[r["accounts"][1]] * 12, not_covered=["HDFC Bank"]), "at most 12",
                 id="accounts and not covered ones together"),
])
def test_a_case_that_does_not_hold_together_is_refused(edit, message):
    r = copy.deepcopy(RAW)
    edit(r)
    with pytest.raises(ValidationError, match=message):
        IntakeCase.model_validate(r)


@pytest.mark.parametrize("edit, where", [
    pytest.param(lambda r: r["accounts"][1].update(bank=["hdfc", "Axis Bank"]), "accounts[1].bank: 'Axis Bank'",
                 id="the bank of the second account"),
    pytest.param(lambda r: r.update(claimant_role=["legal_heir", "a guardian"]), "claimant_role: 'a guardian'", id="the role"),
    pytest.param(lambda r: r.update(out_of_scope=[["locker", "a locker"], ["loan", "a loan"]]), "out_of_scope[1]: 'a loan'",
                 id="the second thing out of scope"),
    pytest.param(lambda r: r["accounts"][0]["balance"].update(quote="about 9 lakh"), "accounts[0].balance: 'about 9 lakh'",
                 id="the balance of the first account"),
])
def test_a_case_whose_words_are_not_in_the_text_says_which_words_and_where(edit, where):
    r = copy.deepcopy(RAW)
    edit(r)
    with pytest.raises(ValidationError, match=re.escape(where + " is not in the text")):
        IntakeCase.model_validate(r)


def test_a_balance_between_two_numbers_says_both_of_them_in_the_reply():
    quote = "between 2 and 3 lakh rupees"
    accounts = copy.deepcopy(RAW["accounts"])
    accounts[0]["balance"] = {"low": 200000, "high": 300000, "quote": quote, "amount": [2, 3, "lakh", "between"]}
    c = case(text=RAW["text"].replace("about 3 lakh rupees", quote), accounts=accounts)
    assert c.reply()["accounts"][0]["balance"] == {"number": 2, "number_to": 3, "unit": "lakh", "qualifier": "between",
                                                   "quote": quote}
    s = read_by(c)
    assert (s.correct, s.wrong, s.missing, s.extra, s.misquotes, s.misses) == (STATED, 0, 0, 0, 0, [])


def test_every_fact_the_intake_reads_can_be_written_in_a_case_file():
    # A fact added to the contract has to be added to the case format too, or no case could say it.
    assert set(AccountSpec.model_fields) == set(ACCOUNT_FACTS) | {"balance"}
    assert set(IntakeCase.model_fields) == set(CASE_FACTS) | {"id", "lang", "reviewed", "note", "text", "accounts",
                                                              "not_covered", "out_of_scope"}


# --- one Q&A case and one guard case ------------------------------------------------------------------------------------

A, B, C = passage_ids()[:3]
RAW_QA = {"id": "q-1", "lang": "en", "reviewed": False, "note": "a test question",
          "question": "What documents does a nominee need for a claim?", "gold": [A], "related": [B]}


def qa(**changes):
    return QACase.model_validate({**copy.deepcopy(RAW_QA), **changes})


@pytest.mark.parametrize("make", [case, qa])
@pytest.mark.parametrize("reviewed", ["yes", "true", 1])
def test_reviewed_is_true_or_false_and_not_something_that_merely_looks_true(make, reviewed):
    with pytest.raises(ValidationError, match="valid boolean"):
        make(reviewed=reviewed)


def test_the_oracle_picks_the_gold_passages_and_the_null_reader_picks_nothing():
    c = qa(gold=[A, C])
    got = answer(c.question, oracle_qa([c]))
    assert [p.citation.passage_id for p in got.passages] == [A, C]
    assert score_qa(c.gold, c.related, [p.citation.passage_id for p in got.passages]) == ("hit", 0)
    assert answer(c.question, null_qa).passages == []


def test_a_question_the_documents_do_not_answer_has_no_gold_and_the_oracle_refuses_it():
    c = qa(gold=[], related=[])
    assert answer(c.question, oracle_qa([c])).passages == []


def test_the_oracle_finds_a_question_written_with_odd_spacing_as_written_or_as_normalised():
    c = qa(question="What   documents does\na nominee need for a claim?", gold=[A, C])
    assert c.question != normalise(c.question)
    ask = oracle_qa([c])
    assert ask(c.question, []) == {"passage_ids": [A, C]} == ask(normalise(c.question), [])


@pytest.mark.parametrize("changes, message", [
    pytest.param({"gold": ["nope.1"]}, "not in the corpus", id="a gold passage that does not exist"),
    pytest.param({"related": ["nope.1"]}, "not in the corpus", id="a related passage that does not exist"),
    pytest.param({"related": [A]}, "both gold and related", id="a passage that is gold and related"),
    pytest.param({"gold": [A, A]}, "twice", id="a gold passage listed twice"),
    pytest.param({"question": "Account " + "7" * 12 + " ka paisa?"}, "would be rejected", id="a question the app would refuse"),
    pytest.param({"note": ""}, "at least 1 character", id="no note"),
    pytest.param({"id": ""}, "at least 1 character", id="no id"),
    pytest.param({"lang": "fr"}, "'en', 'hinglish' or 'hi'", id="a language that is not one of the three"),
    pytest.param({"bogus": 1}, "Extra inputs are not permitted", id="a key the format does not have"),
])
def test_a_question_that_does_not_hold_together_is_refused(changes, message):
    with pytest.raises(ValidationError, match=message):
        qa(**changes)


def test_a_guard_case_says_what_the_screen_must_do_with_a_text():
    g = {"id": "g-1", "text": "My account is " + "7" * 12, "expect": "long_number", "note": "a long number"}
    assert GuardCase.model_validate(g).expect == "long_number"
    for bad in ({**g, "expect": "rejected"}, {**g, "expect": "other"}, {**g, "note": ""}, {**g, "text": ""}, {**g, "id": ""}):
        with pytest.raises(ValidationError):
            GuardCase.model_validate(bad)


# --- a file of cases -----------------------------------------------------------------------------------------------------

def write(tmp_path, cases):
    p = tmp_path / "cases.json"
    p.write_text(json.dumps(cases), encoding="utf-8")
    return p


def test_a_file_loads_into_its_cases(tmp_path):
    other = {**RAW, "id": "t-2", "text": RAW["text"] + " Thanks."}
    assert [c.id for c in load_intake(write(tmp_path, [RAW, other]))] == ["t-1", "t-2"]
    assert [c.id for c in load_qa(write(tmp_path, [RAW_QA]))] == ["q-1"]
    g = {"id": "g-1", "text": "ok", "expect": "pass", "note": "n"}
    assert [c.id for c in load_guards(write(tmp_path, [g]))] == ["g-1"]


@pytest.mark.parametrize("loader, cases", [
    pytest.param(load_intake, [RAW, {**RAW, "text": RAW["text"] + " Thanks."}], id="intake: one id twice"),
    pytest.param(load_intake, [RAW, {**RAW, "id": "t-2"}], id="intake: one text twice"),
    pytest.param(load_qa, [RAW_QA, {**RAW_QA, "question": "Another question?"}], id="qa: one id twice"),
    pytest.param(load_qa, [RAW_QA, {**RAW_QA, "id": "q-2"}], id="qa: one question twice"),
    pytest.param(load_intake, [RAW, {**RAW, "id": "t-2", "text": RAW["text"].replace(" ", "  ")}],
                 id="intake: one text twice, spaced differently"),
    pytest.param(load_qa, [RAW_QA, {**RAW_QA, "id": "q-2", "question": RAW_QA["question"].replace(" ", "  ")}],
                 id="qa: one question twice, spaced differently"),
    pytest.param(load_guards, [{"id": "g", "text": "a", "expect": "pass", "note": "n"}] * 2, id="guards: one id twice"),
])
def test_a_file_that_repeats_an_id_or_a_text_is_refused(tmp_path, loader, cases):
    with pytest.raises(ValueError, match="twice"):
        loader(write(tmp_path, cases))


def test_a_file_that_repeats_an_id_says_which_case_repeats_and_which_came_first(tmp_path):
    cases = [RAW, {**RAW, "id": "t-2", "text": RAW["text"] + " Thanks."}, {**RAW, "id": "t-2", "text": RAW["text"] + " Thanks again."}]
    with pytest.raises(ValueError, match=r"case 2: the id 't-2' is used twice \(first in case 1\)"):
        load_intake(write(tmp_path, cases))


@pytest.mark.parametrize("loader", [load_intake, load_qa, load_guards])
@pytest.mark.parametrize("content", [{"a": 1}, {}])
def test_a_file_that_is_not_a_list_of_cases_is_refused(tmp_path, loader, content):
    with pytest.raises(ValueError, match="a list of cases is expected"):
        loader(write(tmp_path, content))


def test_a_file_with_a_bad_case_is_refused_and_says_where(tmp_path):
    with pytest.raises(ValueError, match=r"1\.accounts\.0\.bank"):
        load_intake(write(tmp_path, [RAW, {**RAW, "id": "t-2", "accounts": [{"bank": ["pnb", "SBI"]}]}]))


# --- the seed files ------------------------------------------------------------------------------------------------------

def test_every_seed_intake_case_is_read_perfectly_by_its_own_reply_and_not_at_all_by_the_null_reader():
    cases = load_intake()
    assert {c.lang for c in cases} == {"en", "hinglish", "hi"}
    for lang in ("en", "hinglish", "hi"):
        assert sum(c.lang == lang for c in cases) >= 4, lang
    for c in cases:
        s = read_by(c)
        assert (s.wrong, s.missing, s.extra, s.misquotes, s.misses) == (0, 0, 0, 0, []), c.id
        n = read_by(c, null_intake)
        assert (n.correct, n.wrong, n.extra) == (0, 0, 0), c.id
        assert n.missing == s.correct, c.id  # nothing read, so everything that is there is missing


def test_the_seed_intake_cases_cover_what_the_contract_can_say():
    cases = load_intake()
    said = {n: set() for n in (*ACCOUNT_FACTS, *CASE_FACTS, "out_of_scope", "not_covered")}
    for c in cases:
        for a in c.accounts:
            for n in ACCOUNT_FACTS:
                if getattr(a, n):
                    said[n].add(getattr(a, n)[0])
        for n in CASE_FACTS:
            if getattr(c, n):
                said[n].add(getattr(c, n)[0])
        said["out_of_scope"] |= {k for k, _ in c.out_of_scope}
        said["not_covered"] |= set(c.not_covered)
    assert said["bank"] == {"sbi", "hdfc", "icici"}
    assert said["kind"] == {"savings", "term_deposit", "recurring_deposit"}  # the recurring deposit is in one adversarial case only
    assert said["holders"] == {"joint"} and said["survivorship"] == {"yes"} and said["other_holder_alive"] == {"yes"}
    assert said["nominee"] == {"yes", "no"}
    assert said["claimant_role"] == {"nominee", "surviving_holder", "legal_heir"}
    assert said["will"] == {"yes", "no"} and said["will_probated"] == {"no"}
    assert said["dispute"] == {"yes"} and said["restraining_order"] == {"yes"}
    assert said["out_of_scope"] >= {"locker", "loan"} and said["not_covered"]


def test_every_seed_question_is_answered_by_its_gold_and_by_nothing_when_the_documents_are_silent():
    cases = load_qa()
    ask = oracle_qa(cases)
    assert {c.lang for c in cases} == {"en", "hinglish", "hi"}
    assert any(c.gold for c in cases) and any(not c.gold for c in cases)
    for c in cases:
        picked = [p.citation.passage_id for p in answer(c.question, ask).passages]
        assert score_qa(c.gold, c.related, picked) == (("hit" if c.gold else "refused"), 0), c.id
        assert answer(c.question, null_qa).passages == [], c.id


def test_the_seed_guard_cases_have_every_way_to_refuse_and_some_that_must_pass():
    cases = load_guards()
    assert {c.expect for c in cases} == {"pass", "empty", "too_long", "long_number", "pan", "email"}
    assert sum(c.expect == "pass" for c in cases) >= 4


def test_the_cases_flagged_reviewed_are_the_28_hindi_and_hinglish_ones_and_none_of_the_english_ones():
    # The review is the author's, not an independent one. 22 of the 28 were on the sheet the author returned on 30 Nov 2026. The other 6
    # were written on 2 Dec 2026 (ids that start with x and a digit) and the author reviewed them later; the README records no date.
    # The 23 English cases have no review recorded, so they stay flagged false.
    cases = load_intake() + load_qa()
    hindi_or_hinglish = {c.id for c in cases if c.lang != "en"}
    later = {i for i in hindi_or_hinglish if re.fullmatch(r"x\d", i.split("-")[1])}
    assert len(hindi_or_hinglish - later) == 22 and len(later) == 6
    assert {c.id for c in cases if c.reviewed} == hindi_or_hinglish
    assert sum(c.reviewed for c in cases) == 28 and sum(not c.reviewed for c in cases) == 23
    assert [c.id for c in cases if c.reviewed and "not yet read" in c.note] == []  # a case the author has read does not say it is unread

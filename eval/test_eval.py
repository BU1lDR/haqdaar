"""Eval harness tests. The harness measures a model, so these pin the measuring: how a draft is scored against the gold
one, how a Q&A pick is graded, how runs are tallied and judged against the bars. ASCII only; the case files are data.
"""
import pytest

from contract.models import Balance
from eval.score import grade, score_intake, score_qa
from intake.core import ACCOUNT_FACTS, CASE_FACTS
from intake.models import Draft, DraftAccount, Notice


def acct(**kw):
    return DraftAccount(**kw)


GOLD = Draft(
    accounts=[acct(bank="sbi", kind="savings", nominee="no", balance=Balance(low=270000, high=330000)),
              acct(bank="hdfc", kind="term_deposit", nominee="no", balance=Balance(low=1200000, high=1200000))],
    claimant_role="legal_heir", will="no", out_of_scope=["locker"])
STATED = 11  # per account: bank, kind, nominee, balance (8); the case: claimant_role, will (2); out of scope: locker (1)


def tally(s):
    return s.correct, s.wrong, s.missing, s.extra


# --- one fact -----------------------------------------------------------------------------------------------------------

@pytest.mark.parametrize("gold, got, outcome", [
    ("no", "no", "correct"), ("no", "yes", "wrong"), ("no", None, "missing"), (None, "yes", "extra"), (None, None, None),
])
def test_a_fact_is_correct_wrong_missing_or_invented(gold, got, outcome):
    assert grade(gold, got) == outcome


# --- a draft against the gold draft ------------------------------------------------------------------------------------

def test_a_draft_scored_against_itself_is_all_right():
    s = score_intake(GOLD, GOLD)
    assert tally(s) == (STATED, 0, 0, 0)
    assert s.misses == []


def test_a_different_value_is_wrong_and_a_value_not_given_is_missing():
    got = GOLD.model_copy(deep=True)
    got.accounts[0].nominee = "yes"
    got.will = "unknown"
    s = score_intake(GOLD, got)
    assert tally(s) == (STATED - 2, 1, 1, 0)
    assert s.misses == [("accounts[0].nominee", "no", "yes", "wrong"), ("will", "no", None, "missing")]


def test_a_value_for_something_the_text_does_not_say_is_invented():
    gold = GOLD.model_copy(update={"will": "unknown"})
    s = score_intake(gold, GOLD)
    assert tally(s) == (STATED - 1, 0, 0, 1)
    assert s.misses == [("will", None, "no", "extra")]


def test_accounts_are_matched_by_what_they_say_not_by_where_they_come():
    got = GOLD.model_copy(update={"accounts": GOLD.accounts[::-1]})
    assert tally(score_intake(GOLD, got)) == (STATED, 0, 0, 0)


def test_two_accounts_that_look_alike_are_paired_one_each():
    a = acct(bank="sbi", kind="savings", nominee="yes")
    b = acct(bank="sbi", kind="savings", nominee="no")
    s = score_intake(Draft(accounts=[a, b]), Draft(accounts=[b, a]))
    assert tally(s) == (6, 0, 0, 0)


def test_an_account_nobody_said_is_missing_and_one_made_up_is_invented():
    gold = Draft(accounts=[acct(bank="sbi", kind="savings")])
    got = Draft(accounts=[acct(bank="hdfc", kind="term_deposit")])  # nothing in common: not the same account
    s = score_intake(gold, got)
    assert tally(s) == (0, 0, 2, 2)
    assert s.misses == [("accounts[0].bank", "sbi", None, "missing"), ("accounts[0].kind", "savings", None, "missing"),
                        ("extra accounts[0].bank", None, "hdfc", "extra"), ("extra accounts[0].kind", None, "term_deposit", "extra")]


def test_an_account_the_model_left_out_is_missing_its_facts():
    s = score_intake(GOLD, GOLD.model_copy(update={"accounts": GOLD.accounts[:1]}))
    assert tally(s) == (STATED - 4, 0, 4, 0)


def test_a_second_account_the_text_does_not_have_is_invented():
    gold = Draft(accounts=[acct(bank="sbi", kind="savings")])
    got = Draft(accounts=[acct(bank="sbi", kind="savings"), acct(bank="sbi", kind="term_deposit", nominee="no")])
    s = score_intake(gold, got)
    assert tally(s) == (2, 0, 0, 3)  # bank, kind and nominee of the invented account
    assert s.misses[0] == ("extra accounts[1].bank", None, "sbi", "extra")


def test_a_balance_is_compared_as_an_interval():
    def one(b):
        return Draft(accounts=[acct(bank="sbi", balance=b)])

    gold = one(Balance(low=270000, high=330000))
    assert tally(score_intake(gold, one(Balance(low=270000, high=330000)))) == (2, 0, 0, 0)
    assert tally(score_intake(gold, one(Balance(low=300000, high=300000)))) == (1, 1, 0, 0)
    s = score_intake(gold, one(Balance(low=270000, high=None)))  # unbounded is not the same interval
    assert tally(s) == (1, 1, 0, 0)
    assert s.misses == [("accounts[0].balance", (270000, 330000), (270000, None), "wrong")]  # the interval, low first
    assert tally(score_intake(gold, one(Balance()))) == (1, 0, 1, 0)  # no balance given
    assert tally(score_intake(one(Balance()), one(Balance(low=1, high=1)))) == (1, 0, 0, 1)


def test_the_kinds_of_things_outside_the_scope_are_facts_of_their_own():
    assert tally(score_intake(Draft(out_of_scope=["locker"]), Draft(out_of_scope=["locker", "loan"]))) == (1, 0, 0, 1)
    assert tally(score_intake(Draft(out_of_scope=["locker", "loan"]), Draft(out_of_scope=["loan"]))) == (1, 0, 1, 0)
    assert tally(score_intake(Draft(out_of_scope=["loan"]), Draft(out_of_scope=["locker"]))) == (0, 0, 1, 1)


def test_only_the_quotes_the_text_does_not_contain_are_counted_as_misquotes():
    got = Draft(notices=[Notice(kind="quote_not_found", pointer="/will"), Notice(kind="quote_not_found", pointer="/dispute"),
                         Notice(kind="balance_approximate", pointer="/accounts/0/balance", quote="about 3 lakh"),
                         Notice(kind="bank_not_covered", quote="Axis Bank")])
    assert score_intake(Draft(), got).misquotes == 2


def test_an_account_at_a_bank_the_app_does_not_cover_is_a_fact_the_model_has_to_notice():
    def left_out(*names):
        return Draft(notices=[Notice(kind="bank_not_covered", quote=n) for n in names])

    assert tally(score_intake(left_out("PNB"), left_out("PNB"))) == (1, 0, 0, 0)
    s = score_intake(left_out("PNB"), Draft())  # the model took the account for a covered bank, or never saw it
    assert (tally(s), s.misses) == ((0, 0, 1, 0), [("bank_not_covered", True, None, "missing")])
    s = score_intake(Draft(), left_out("PNB"))
    assert (tally(s), s.misses) == ((0, 0, 0, 1), [("bank_not_covered", None, True, "extra")])
    assert tally(score_intake(left_out("PNB", "Axis"), left_out("PNB"))) == (1, 0, 1, 0)  # counted, not compared by name


def test_nothing_said_and_nothing_found_scores_nothing():
    assert tally(score_intake(Draft(), Draft())) == (0, 0, 0, 0)


def test_every_field_of_a_draft_is_scored_here_or_named_as_not_a_fact():
    # A field added to the draft must be scored or named here; otherwise the scorer would pass over it without a sound.
    assert set(DraftAccount.model_fields) == set(ACCOUNT_FACTS) | {"balance"}
    assert set(Draft.model_fields) == set(CASE_FACTS) | {"accounts", "out_of_scope", "evidence", "notices"}
    # evidence is the user's own words for a fact (the quote check covers it); notices are counted as misquotes or as facts


# --- a Q&A pick --------------------------------------------------------------------------------------------------------

@pytest.mark.parametrize("gold, related, pick, outcome, noise", [
    (["a"], [], ["a"], "hit", 0),
    (["a", "b"], [], ["b"], "hit", 0),  # any one of the gold passages answers it
    (["a"], [], ["a", "x"], "hit", 1),  # the answer is there, with a passage that is not needed
    (["a"], [], ["x", "a"], "hit", 1),  # the answer need not come first
    (["a"], ["r"], ["a", "r"], "hit", 0),  # a related passage is fine to show
    (["a"], [], [], "over_refused", 0),
    (["a"], [], ["x"], "wrong_passage", 1),
    (["a"], ["r"], ["r"], "wrong_passage", 0),  # a related passage alone does not answer it
    ([], [], [], "refused", 0),
    ([], [], ["x"], "answered_uncovered", 1),
])
def test_a_pick_is_graded_against_the_gold_passages(gold, related, pick, outcome, noise):
    assert score_qa(gold, related, pick) == (outcome, noise)

"""From the card to a Case: what is still missing, and the Case the engine takes once nothing is. ASCII only."""
import pytest

from contract.fixtures import FIXTURES
from contract.models import Balance
from engine import route
from intake import Draft, Incomplete, extract, missing, to_case
from intake.models import DraftAccount
from intake.test_intake import acct, amt, fact, reply


def draft(*accounts, **kw):
    """A Draft whose accounts are given as keyword sets for DraftAccount."""
    return Draft(accounts=[DraftAccount(**a) for a in accounts], **kw)


FULL = {"bank": "sbi", "kind": "savings"}  # the least an account needs


# --- missing: what the card must still ask ------------------------------------------------------------------------------

def test_a_draft_with_no_account_is_missing_the_accounts():
    assert missing(Draft()) == ["/accounts"]


@pytest.mark.parametrize("fields, want", [
    ({"kind": "savings"}, ["/accounts/0/bank"]),
    ({"bank": "sbi"}, ["/accounts/0/kind"]),
    ({}, ["/accounts/0/bank", "/accounts/0/kind"]),
])
def test_an_account_without_a_bank_or_a_kind_is_missing_it(fields, want):
    assert missing(draft(fields)) == want


def test_missing_names_each_account_by_its_place_in_the_draft():
    d = draft(FULL, {"kind": "savings"}, {"bank": "icici"})
    assert missing(d) == ["/accounts/1/bank", "/accounts/2/kind"]


def test_every_other_fact_may_stay_unknown():
    assert missing(draft(FULL)) == []


# --- to_case ------------------------------------------------------------------------------------------------------------

def test_to_case_refuses_a_draft_with_gaps_and_says_where():
    d = draft({"bank": "sbi"}, {})
    with pytest.raises(Incomplete) as e:
        to_case(d)
    assert e.value.pointers == ["/accounts/0/kind", "/accounts/1/bank", "/accounts/1/kind"] == missing(d)


def test_to_case_refuses_a_draft_without_accounts():
    with pytest.raises(Incomplete) as e:
        to_case(Draft())
    assert e.value.pointers == ["/accounts"]


def test_to_case_carries_every_fact_the_user_confirmed():
    d = draft({"bank": "hdfc", "kind": "term_deposit", "holders": "joint", "survivorship": "yes",
               "other_holder_alive": "no", "nominee": "yes", "balance": Balance(low=1, high=2)},
              {"bank": "icici", "kind": "recurring_deposit"},
              claimant_role="surviving_holder", will="yes", will_probated="no", dispute="no",
              restraining_order="yes", out_of_scope=["locker", "loan"])
    c = to_case(d)
    a, b = c.accounts
    assert (a.id, a.bank, a.kind, a.holders, a.survivorship, a.other_holder_alive, a.nominee, a.balance) == (
        "hdfc-fd", "hdfc", "term_deposit", "joint", "yes", "no", "yes", Balance(low=1, high=2))
    assert (b.id, b.bank, b.kind, b.holders, b.survivorship, b.other_holder_alive, b.nominee, b.balance) == (
        "icici-rd", "icici", "recurring_deposit", "unknown", "unknown", "unknown", "unknown", Balance())
    assert (c.claimant_role, c.will, c.will_probated, c.dispute, c.restraining_order, c.out_of_scope) == (
        "surviving_holder", "yes", "no", "no", "yes", ["locker", "loan"])


def test_to_case_leaves_the_draft_alone_and_shares_nothing_with_it():
    d = draft({**FULL, "balance": Balance(low=5, high=9)}, out_of_scope=["locker"])
    before = d.model_copy(deep=True)
    c = to_case(d)
    assert d == before
    c.accounts[0].balance.low = 7
    c.out_of_scope.append("loan")
    assert d == before


def test_account_ids_name_the_bank_and_the_kind_and_a_repeat_gets_a_number():
    d = draft(FULL, FULL, {"bank": "sbi", "kind": "term_deposit"}, {"bank": "sbi", "kind": "recurring_deposit"},
              {"bank": "hdfc", "kind": "savings"}, FULL)
    assert [a.id for a in to_case(d).accounts] == [
        "sbi-savings", "sbi-savings-2", "sbi-fd", "sbi-rd", "hdfc-savings", "sbi-savings-3"]


def test_twelve_accounts_of_one_kind_still_get_twelve_ids():
    ids = [a.id for a in to_case(draft(*[FULL] * 12)).accounts]
    assert ids == ["sbi-savings"] + [f"sbi-savings-{n}" for n in range(2, 13)]


# --- the text to the route, on the three fixture cases ----------------------------------------------------------------

T1 = ("papa guzar gaye. SBI aur HDFC mein savings account hai, dono single, nominee nahi hai. "
      "Will nahi hai, koi dispute nahi, court ka koi order nahi. Main unka beta hoon.")
T2 = "mummy ka ICICI savings account hai, sirf unke naam par. Nominee main hi hoon. Balance 4 se 6 lakh ke beech hai."
T3 = ("papa ka ICICI mein ek FD hai, sirf unke naam par, nominee nahi hai. Balance exactly 2 crore hai. "
      "Will nahi hai, koi dispute nahi, court order nahi. Main unka beta hoon.")


def _sbi_hdfc_replies():
    def one(bank, quote):
        return acct(bank=fact(bank, quote), kind=fact("savings", "savings account"),
                    holders=fact("single", "dono single"), nominee=fact("no", "nominee nahi hai"))

    return T1, reply(one("sbi", "SBI"), one("hdfc", "HDFC"), will=fact("no", "Will nahi hai"),
                     dispute=fact("no", "koi dispute nahi"), restraining_order=fact("no", "court ka koi order nahi"),
                     claimant_role=fact("legal_heir", "Main unka beta hoon"))


def _icici_nominee_replies():
    return T2, reply(
        acct(bank=fact("icici", "ICICI"), kind=fact("savings", "savings account"),
             holders=fact("single", "sirf unke naam par"), nominee=fact("yes", "Nominee main hi hoon"),
             balance=amt(4, "lakh", "between", "4 se 6 lakh", number_to=6)),
        claimant_role=fact("nominee", "Nominee main hi hoon"))


def _icici_fd_replies():
    return T3, reply(
        acct(bank=fact("icici", "ICICI"), kind=fact("term_deposit", "FD"), holders=fact("single", "sirf unke naam par"),
             nominee=fact("no", "nominee nahi hai"), balance=amt(2, "crore", "exact", "2 crore")),
        will=fact("no", "Will nahi hai"), dispute=fact("no", "koi dispute nahi"),
        restraining_order=fact("no", "court order nahi"), claimant_role=fact("legal_heir", "Main unka beta hoon"))


@pytest.mark.parametrize("name, replies", [
    ("two_banks_no_nominee", _sbi_hdfc_replies),
    ("nominee_icici", _icici_nominee_replies),
    ("icici_term_deposit_on_threshold", _icici_fd_replies),
])
def test_the_text_of_each_fixture_case_gives_that_case_and_its_stored_result(name, replies):
    text, said = replies()
    d = extract(text, lambda _: said)
    assert d.notices == [] and missing(d) == []
    case = to_case(d)
    assert case == FIXTURES[name][0]
    assert route(case) == FIXTURES[name][1]

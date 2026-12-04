"""The rule engine: no model call, only the case and the dated sources.

Run from the repo root: python -m pytest contract engine
"""
import re
from collections import Counter

import pytest

from contract.citations import passage_text
from contract.fixtures import FIXTURES
from contract.models import Account, Balance, Case
from contract.test_fixtures import (FACT_OF, NUMBER, _amounts, _annexes, _citation_lists, _claims, _resolve, _squash,
                                    quote_problems)
from contract.walk import iter_branches, iter_docs
from engine import Unsupported, route
from engine.data import SBI_HDFC_SPECS
from engine.rules import TEXTS

NOMINEE, UP, ABOVE, DISPUTE = ("nominee_or_survivor", "legal_heir_up_to_limit", "legal_heir_above_limit",
                               "disputed_or_restrained")
WILL_P, WILL_N = "will_with_probate", "will_without_probate"


def acct(bank, id=None, kind="savings", nominee="no", low=0, high=None, holders="single", survivorship="unknown",
         other_holder_alive="unknown"):
    return Account(id=id or f"{bank}-{kind}", bank=bank, kind=kind, holders=holders, nominee=nominee,
                   survivorship=survivorship, other_holder_alive=other_holder_alive, balance=Balance(low=low, high=high))


def joint(bank, **more):
    """A joint account with a survivorship clause, one holder alive."""
    return acct(bank, holders="joint", survivorship="yes", other_holder_alive="yes", **more)


def make(*accounts, **facts):
    base = {"claimant_role": "legal_heir", "will": "no", "dispute": "no", "restraining_order": "no"}
    return Case(accounts=list(accounts), **{**base, **facts})


GRID = {  # cases that between them make the engine say every text it has
    "sbi_unknown": make(acct("sbi")),
    "sbi_small": make(acct("sbi", low=100_000, high=100_000)),
    "sbi_large": make(acct("sbi", low=2_000_000, high=3_000_000)),
    "sbi_on_limit": make(acct("sbi", low=1_500_000, high=1_500_000)),
    "sbi_range": make(acct("sbi", low=1_000_000, high=2_000_000)),
    "hdfc_floor": make(acct("hdfc", low=3_000_000, high=3_000_000)),
    "hdfc_small": make(acct("hdfc", low=100_000, high=100_000)),
    "icici_range": make(acct("icici", low=10_000_000, high=30_000_000)),
    "icici_small": make(acct("icici", low=100_000, high=200_000)),
    "icici_large": make(acct("icici", low=30_000_000, high=40_000_000)),
    "two_sbi_and_hdfc": make(acct("sbi", id="s1", low=900_000, high=900_000), acct("sbi", id="s2", low=900_000, high=900_000),
                             acct("hdfc", low=3_000_000, high=3_000_000)),
    "term_deposits": make(acct("sbi", kind="term_deposit"), acct("hdfc", kind="term_deposit"),
                          acct("icici", kind="term_deposit")),
    "recurring_deposits": make(acct("hdfc", kind="recurring_deposit"), acct("icici", kind="recurring_deposit")),
    "everything_out_of_scope": make(acct("sbi"), out_of_scope=["locker", "current_account", "loan", "safe_custody", "other"]),
    "sbi_dispute": make(acct("sbi", low=100_000, high=100_000), dispute="yes"),
    "hdfc_dispute_unknown": make(acct("hdfc"), dispute="unknown", restraining_order="unknown"),
    "icici_court_order": make(acct("icici"), restraining_order="yes"),
    "nominee_no_route": make(acct("icici", kind="term_deposit", nominee="yes"), restraining_order="yes"),
    "sbi_nominee": make(acct("sbi", nominee="yes"), claimant_role="nominee"),
    "hdfc_nominee_term_deposit_and_a_will": make(acct("hdfc", kind="term_deposit", nominee="yes"), claimant_role="nominee",
                                                 will="yes"),
    "sbi_nominee_and_claimant_unknown": make(acct("sbi", nominee="unknown"), claimant_role="unknown", dispute="unknown"),
    "sbi_will": make(acct("sbi"), will="yes"),
    "hdfc_will_with_probate": make(acct("hdfc"), will="yes", will_probated="yes"),
    "sbi_will_without_probate": make(acct("sbi"), will="yes", will_probated="no"),
    "icici_will": make(acct("icici"), will="yes"),
    "icici_will_with_probate": make(acct("icici"), will="yes", will_probated="yes"),
    "icici_will_without_probate": make(acct("icici"), will="yes", will_probated="no"),
    "hdfc_will_unknown_and_everything_else_too": make(acct("hdfc", nominee="unknown", low=100_000, high=100_000),
                                                      claimant_role="unknown", will="unknown", dispute="unknown",
                                                      restraining_order="unknown"),
    "sbi_survivor": make(joint("sbi"), claimant_role="surviving_holder"),
    "sbi_survivor_of_a_joint_term_deposit": make(joint("sbi", kind="term_deposit"), claimant_role="surviving_holder"),
    "hdfc_survivor_of_a_joint_term_deposit": make(joint("hdfc", kind="term_deposit"), claimant_role="surviving_holder"),
    "icici_survivor_of_a_joint_term_deposit": make(joint("icici", kind="term_deposit"), claimant_role="surviving_holder"),
    "hdfc_survivor_and_a_court_order": make(joint("hdfc"), claimant_role="surviving_holder", restraining_order="yes"),
    "icici_joint_account_and_everything_unknown": make(acct("icici", holders="joint"), claimant_role="unknown",
                                                       restraining_order="unknown"),
}


def _problems(case, result):
    """What is wrong with a result, by the same claim checks that hold the fixtures (contract/test_fixtures.py)."""
    found, facts = [], case.model_dump()
    index = {a.id: i for i, a in enumerate(case.accounts)}
    for text, citations in _claims(result):
        source = " ".join(passage_text(c.passage_id) + " " + c.locator for c in citations)
        quoted = _squash(" ".join(passage_text(c.passage_id) for c in citations))
        if text.hi and Counter(NUMBER.findall(text.hi)) != Counter(NUMBER.findall(text.en)):
            found.append(("hindi numbers", text.en))
        if not _amounts(text.en) <= _amounts(source):
            found.append(("amount", text.en))
        for s in (text.en, text.hi or ""):
            if not set(NUMBER.findall(s)) <= set(NUMBER.findall(source)):
                found.append(("number", s))
        found += quote_problems(text, quoted)
    for citations in _citation_lists(result):
        ids = [c.passage_id for c in citations]
        if len(ids) != len(set(ids)):
            found.append(("duplicate citation", ids))
    for *_, doc in iter_docs(result):
        if not any(_squash(doc.name) in _squash(passage_text(c.passage_id)) for c in doc.citations):
            found.append(("doc name", doc.name))
        if doc.form:
            label = re.compile(r"(?<!\w)" + re.escape(doc.form) + r"(?!\w)")
            if not any(label.search(passage_text(c.passage_id) + " " + c.locator) for c in doc.citations):
                found.append(("doc form", doc.form))
            annexes = _annexes(doc.citations)
            if annexes and doc.form not in {f"Annex {a}" for a in annexes}:
                found.append(("doc annex", doc.name, doc.form))
    for plan, branch in iter_branches(result):
        for c in branch.conditions:
            if list(c.facts) != [FACT_OF[c.key].format(i=index[plan.account_id])]:
                found.append(("fact", plan.account_id, c.key))
            elif c.status == "met" and "unknown" in [_resolve(facts, p) for p in c.facts]:
                found.append(("met on an unknown fact", c.key))
    return found


@pytest.mark.parametrize("name", FIXTURES)
def test_route_gives_the_fixture_result_for_the_fixture_case(name):
    case, want = FIXTURES[name]
    assert route(case) == want


@pytest.mark.parametrize("name", GRID)
def test_every_claim_the_engine_makes_is_the_sources_own(name):
    assert _problems(GRID[name], route(GRID[name])) == []


def test_the_grid_makes_the_engine_say_every_text_it_has():
    said = {t.en for r in [f[1] for f in FIXTURES.values()] + [route(c) for c in GRID.values()] for t, _ in _claims(r)}
    for key, entry in TEXTS.items():
        head = entry["en"].split("{items}")[0]
        assert any(s.startswith(head) if "{items}" in entry["en"] else s == entry["en"] for s in said), key


@pytest.mark.parametrize("bank, low, high, routes, status, kind", [
    ("sbi", 0, None, [UP, ABOVE], "unknown", "unknown"),
    ("sbi", 100_000, 100_000, [UP], "met", "met"),
    ("sbi", 0, 1_499_999, [UP], "met", "met"),
    ("sbi", 0, 1_500_000, [UP, ABOVE], "unknown", "boundary_rbi"),
    ("sbi", 1_500_000, 1_500_000, [UP, ABOVE], "unknown", "boundary_rbi"),
    ("sbi", 1_500_000, None, [UP, ABOVE], "unknown", "boundary_rbi"),
    ("sbi", 1_000_000, 2_000_000, [UP, ABOVE], "unknown", "range"),
    ("sbi", 1_500_001, None, [ABOVE], "met", "met"),
    ("hdfc", 100_000, 100_000, [UP], "met", "met"),
    ("hdfc", 3_000_000, 3_000_000, [UP, ABOVE], "unknown", "floor"),
    ("hdfc", 1_500_000, 1_500_000, [UP, ABOVE], "unknown", "floor"),
    ("icici", 5_000_000, 6_000_000, [UP], "met", "met"),
    ("icici", 30_000_000, 40_000_000, [ABOVE], "met", "met"),
    ("icici", 20_000_000, 20_000_000, [UP, ABOVE], "unknown", "boundary"),
    ("icici", 10_000_000, 30_000_000, [UP, ABOVE], "unknown", "range"),
])
def test_the_balance_decides_which_legal_heir_routes_stay_and_how_it_is_put(bank, low, high, routes, status, kind):
    plan = route(make(acct(bank, low=low, high=high))).plans[0]
    assert [b.route for b in plan.branches] == routes
    for branch in plan.branches:
        side = "up" if branch.route == UP else "above"
        balance = [c for c in branch.conditions if c.key.startswith("balance_")]
        assert [(c.status, c.text.en) for c in balance] == [(status, TEXTS[f"cond.{side}.{kind}"]["en"])]
    assert ("threshold_boundary" in [n.kind for n in plan.notes]) is kind.startswith("boundary")
    assert ("threshold_not_stated" in [n.kind for n in plan.notes]) is (bank == "hdfc")


@pytest.mark.parametrize("bank, low, high, up, above", [
    ("hdfc", 3_000_000, 3_000_000, ["rbi.287", "rbi.288", "hdfc.policy.5.i.d"], ["rbi.290", "hdfc.policy.5.i.d"]),
    ("sbi", 1_500_000, 1_500_000, ["rbi.287", "rbi.288", "rbi.290"], ["rbi.287", "rbi.288", "rbi.290"]),
    ("sbi", 1_000_000, 2_000_000, ["rbi.287", "rbi.288"], ["rbi.290"]),
    ("icici", 10_000_000, 30_000_000, ["icici.policy.3.1.1.b.i", "rbi.287"], ["icici.policy.3.1.1.b.ii", "rbi.290"]),
])
def test_the_balance_condition_cites_the_passages_that_decide_it(bank, low, high, up, above):
    plan = route(make(acct(bank, low=low, high=high))).plans[0]
    ids = {b.route: [c.passage_id for x in b.conditions if x.key.startswith("balance_") for c in x.citations]
           for b in plan.branches}
    assert ids == {UP: up, ABOVE: above}


def test_balances_at_one_bank_are_added_up_and_the_note_says_so():
    result = route(make(acct("sbi", id="s1", low=900_000, high=900_000), acct("sbi", id="s2", low=900_000, high=900_000),
                        acct("hdfc", low=900_000, high=900_000)))
    s1, s2, hdfc = result.plans
    for plan in (s1, s2):  # 1,800,000 together: above the limit, though each is below it
        assert [b.route for b in plan.branches] == [ABOVE]
        assert [n.kind for n in plan.notes] == ["aggregation_unstated"]
        assert [c.passage_id for c in plan.notes[0].citations] == ["rbi.287"]
    assert [b.route for b in hdfc.branches] == [UP]  # another bank's account is not added in
    assert "aggregation_unstated" not in [n.kind for n in hdfc.notes]


def test_an_account_whose_nominee_will_be_paid_is_left_out_of_the_sum_and_one_that_might_have_one_counts_at_most():
    # claimant unknown: the nominee account takes the nominee route, the other account the legal-heir routes
    left_out = route(make(acct("icici", id="a", nominee="yes", low=40_000_000, high=40_000_000),
                          acct("icici", id="b", low=900_000, high=900_000), claimant_role="unknown"))
    assert [[b.route for b in p.branches] for p in left_out.plans] == [["nominee_or_survivor"], [UP]]
    assert "aggregation_unstated" not in [n.kind for p in left_out.plans for n in p.notes]
    might = route(make(acct("icici", id="a", nominee="unknown", low=40_000_000, high=40_000_000),
                       acct("icici", id="b", low=900_000, high=900_000)))
    for plan in might.plans:  # 900,000 for certain, 40,900,000 at most: either side of the limit is possible
        assert [b.route for b in plan.branches] == [UP, ABOVE]
        assert {c.status for b in plan.branches for c in b.conditions if c.key.startswith("balance_")} == {"unknown"}
        assert [n.kind for n in plan.notes] == ["aggregation_unstated"]


def test_no_note_about_adding_accounts_up_when_no_balance_is_stated():
    plans = route(make(acct("sbi", id="s1"), acct("sbi", id="s2"))).plans
    assert [[n.kind for n in p.notes] for p in plans] == [[], []]


def test_an_account_that_may_have_a_nominee_adds_its_upper_end_to_the_sum_and_never_its_lower_end():
    # b is 20,000,000 for certain; a is at most 1 more. The sum runs 20,000,000 to 20,000,001: the limit is its low end.
    plan = route(make(acct("icici", id="a", nominee="unknown", low=0, high=1),
                      acct("icici", id="b", low=20_000_000, high=20_000_000))).plans[0]
    assert [b.route for b in plan.branches] == [UP, ABOVE]
    assert [n.kind for n in plan.notes] == ["threshold_boundary", "aggregation_unstated"]


def test_a_balance_at_another_bank_is_never_added_in_whichever_bank_comes_first_in_the_alphabet():
    plans = route(make(acct("sbi", low=100_000, high=100_000), acct("hdfc", low=100_000, high=100_000),
                       acct("icici", low=40_000_000, high=40_000_000))).plans
    assert [[b.route for b in p.branches] for p in plans] == [[UP], [UP], [ABOVE]]


def test_two_accounts_whose_low_ends_are_zero_still_say_they_were_added_up_when_a_high_end_is_stated():
    plans = route(make(acct("icici", id="a", low=0, high=500_000), acct("icici", id="b", low=0, high=500_000))).plans
    assert [([b.route for b in p.branches], [n.kind for n in p.notes]) for p in plans] == [([UP], ["aggregation_unstated"])] * 2


def test_a_term_deposit_carries_the_premature_closure_note_and_a_recurring_deposit_says_the_sources_are_silent():
    plans = {p.account_id: p for p in route(make(
        acct("sbi", kind="term_deposit"), acct("icici", kind="term_deposit"),
        acct("hdfc", kind="recurring_deposit"), acct("sbi", id="sbi-plain"))).plans}
    notes = {k: [(n.kind, [c.passage_id for c in n.citations]) for n in p.notes] for k, p in plans.items()}
    assert notes["sbi-term_deposit"] == [("term_deposit_premature", ["rbi.296"])]
    assert notes["icici-term_deposit"] == [("term_deposit_premature", ["rbi.296", "icici.policy.7.1.11"])]
    assert notes["hdfc-recurring_deposit"] == [("threshold_not_stated", ["hdfc.policy.5.i.d"]), ("not_stated", ["rbi.283"])]
    assert notes["sbi-plain"] == []


def test_what_the_guidance_leaves_out_is_said_once_after_the_banks_policy_note():
    def said(*words):
        return [(n.kind, n.text.en) for n in route(make(acct("sbi"), out_of_scope=list(words))).notes if n.kind != "at_the_counter"]
    head = "This guidance covers savings accounts, term deposits and recurring deposits only. It does not cover "
    tail = ". Ask the bank about those."
    assert said() == [("bank_policy_governs", TEXTS["policy"]["en"])]
    assert said("locker")[1:] == [("out_of_scope", head + "lockers" + tail)]
    assert said("current_account", "locker")[1:] == [("out_of_scope", head + "current accounts and lockers" + tail)]
    assert said("current_account", "locker", "loan")[1:] == [
        ("out_of_scope", head + "current accounts, lockers and loans" + tail)]
    assert said("safe_custody")[1:] == [("out_of_scope", head + "articles in safe custody" + tail)]
    assert said("other")[1:] == [("out_of_scope", head + "other products" + tail)]
    assert said("current_account", "locker", "safe_custody", "loan", "other")[1:] == [
        ("out_of_scope", head + "current accounts, lockers, articles in safe custody, loans and other products" + tail)]
    assert said("locker", "locker")[1:] == said("locker")[1:]
    assert route(make(acct("sbi"), out_of_scope=["locker"])).notes[1].citations == []


def test_every_result_ends_with_the_note_on_what_the_branch_gives_and_it_says_no_more_than_rbi_317():
    for case in (make(acct("sbi")), make(acct("sbi"), acct("hdfc"), acct("icici"), out_of_scope=["locker", "loan"])):
        notes = route(case).notes
        assert [n.kind for n in notes].count("at_the_counter") == 1 and notes[-1].kind == "at_the_counter"
        assert [c.passage_id for c in notes[-1].citations] == ["rbi.317"]
        assert notes[-1].text.en == TEXTS["note.at_the_counter"]["en"]
    en, hi = TEXTS["note.at_the_counter"]["en"], TEXTS["note.at_the_counter"]["hi"]
    # RBI 317 gives an acknowledgment and a confirmation and says nothing of dates, copies or originals: neither does the note
    assert "acknowledg" in en and "confirm" in en
    assert not re.search(r"\b(?:dated?|copy|copies|originals?|photocopies|attested)\b|\d", en + hi, re.I)


def test_every_text_the_engine_has_comes_with_its_hindi():
    assert [key for key, entry in TEXTS.items() if not entry.get("hi")] == []


def test_the_hindi_of_what_the_guidance_leaves_out_is_filled_in_like_the_english():
    words = {"current_account": "चालू खाते", "locker": "लॉकर", "safe_custody": "सुरक्षित अभिरक्षा में रखी वस्तुएँ",
             "loan": "ऋण", "other": "अन्य उत्पाद"}
    head, tail = TEXTS["note.out_of_scope"]["hi"].split("{items}")

    def said(*keys):
        return route(make(acct("sbi"), out_of_scope=list(keys))).notes[1].text.hi
    for key, hindi in words.items():
        assert said(key) == head + hindi + tail, key
    assert said("current_account", "locker") == head + "चालू खाते और लॉकर" + tail
    assert said("current_account", "locker", "loan") == head + "चालू खाते, लॉकर और ऋण" + tail
    assert said(*words) == head + "चालू खाते, लॉकर, सुरक्षित अभिरक्षा में रखी वस्तुएँ, ऋण और अन्य उत्पाद" + tail
    assert said("locker", "locker") == said("locker")
    assert "{" not in said(*words)


@pytest.mark.parametrize("facts, want", [
    ({"dispute": "yes", "restraining_order": "no"}, [("no_nomination", "met"), ("contest", "met")]),
    ({"dispute": "no", "restraining_order": "yes"}, [("no_nomination", "met"), ("court_order", "met")]),
    ({"dispute": "yes", "restraining_order": "yes"}, [("no_nomination", "met"), ("contest", "met"), ("court_order", "met")]),
    ({"dispute": "yes", "restraining_order": "unknown"},
     [("no_nomination", "met"), ("contest", "met"), ("court_order", "unknown")]),
    ({"dispute": "unknown", "restraining_order": "no"}, [("no_nomination", "met"), ("contest", "unknown")]),
    ({"dispute": "no", "restraining_order": "unknown"}, [("no_nomination", "met"), ("court_order", "unknown")]),
    ({"dispute": "unknown", "restraining_order": "unknown"},
     [("no_nomination", "met"), ("contest", "unknown"), ("court_order", "unknown")]),
])
def test_the_contested_claim_route_stays_on_any_one_alternative_the_case_does_not_rule_out(facts, want):
    branches = [b for b in route(make(acct("sbi"), **facts)).plans[0].branches if b.route == DISPUTE]
    assert [[(c.key, c.status) for c in b.conditions] for b in branches] == [want]


def test_the_contested_claim_route_is_dropped_when_there_is_neither_a_dispute_nor_a_court_order():
    for bank in ("sbi", "hdfc", "icici"):
        assert DISPUTE not in [b.route for b in route(make(acct(bank))).plans[0].branches]


@pytest.mark.parametrize("bank", ["sbi", "hdfc", "icici"])
def test_a_dispute_leaves_the_contested_claim_route_alone_and_with_it_no_limit(bank):
    plan = route(make(acct(bank, low=100_000, high=100_000), dispute="yes")).plans[0]
    assert [b.route for b in plan.branches] == [DISPUTE]
    assert plan.threshold is None
    assert plan.notes == []


@pytest.mark.parametrize("bank", ["sbi", "hdfc", "icici"])
def test_a_restraining_order_puts_the_claim_on_hold_at_every_bank(bank):
    plan = route(make(acct(bank), restraining_order="yes")).plans[0]
    assert [b.route for b in plan.branches] == [DISPUTE]
    assert [(n.kind, [c.passage_id for c in n.citations], n.text.en) for n in plan.notes] == [
        ("claim_on_hold", ["rbi.293"], TEXTS["note.claim_on_hold"]["en"])]


@pytest.mark.parametrize("bank", ["sbi", "hdfc", "icici"])
def test_routes_come_in_the_order_nominee_legal_heir_then_contested(bank):
    plan = route(make(acct(bank, nominee="unknown"), claimant_role="unknown", dispute="unknown")).plans[0]
    assert [b.route for b in plan.branches] == [NOMINEE, UP, ABOVE, DISPUTE]


@pytest.mark.parametrize("bank, cites, papers, proof", [
    ("sbi", ["rbi.293", "sbi.i-b.note2"], ["probate", "court_order"], ["sbi.i-b.note2"]),
    ("hdfc", ["rbi.293", "hdfc.i-b.note2"], ["probate", "court_order"], ["hdfc.i-b.note2"]),
    ("icici", ["icici.policy.3.1.1.d", "rbi.293"],
     ["probate", "succession_certificate", "letter_of_administration", "court_order"], ["icici.policy.3.1.1.d"]),
])
def test_the_contested_claim_checklist_is_the_banks_own_list_with_one_of_the_courts_papers(bank, cites, papers, proof):
    branch = route(make(acct(bank), dispute="yes")).plans[0].branches[0]
    keys = [(item.need, [d.key for d in item.docs]) for item in branch.checklist]
    want = [("required", ["claim_form"]), ("required", ["death_proof"]), ("required", ["ovd"]), ("required", papers)]
    assert keys == want + ([("required", ["acknowledgement_receipt"])] if bank == "icici" else [])
    one_of = [d for item in branch.checklist for d in item.docs if d.key in papers]
    assert [[c.passage_id for c in d.citations] for d in one_of] == [proof] * len(papers)
    assert [c.passage_id for c in branch.citations] == cites
    assert branch.alternatives == []
    assert [n.kind for n in branch.notes] == ([] if bank == "icici" else ["sources_differ"])


def test_the_icici_contested_claim_checklist_names_each_paper_and_form_as_the_bank_does():
    # the claim check only needs a name to occur in a cited passage, and 'Annex 2' does
    branch = route(make(acct("icici"), dispute="yes")).plans[0].branches[0]
    assert [[(d.name, d.form) for d in item.docs] for item in branch.checklist] == [
        [("Claim form duly filled in and signed by the claimant(s)", "Annex 2")],
        [("Death certificate of the deceased depositor(s)", None)],
        [("Officially Valid Document of the claimant(s)", None)],
        [("Probate WILL", None), ("Succession certificate", None), ("Letter of Administration", None),
         ("Court order", None)],
        [("Acknowledgement Receipt for deposit accounts", "Annex 10")],
    ]


@pytest.mark.parametrize("bank", ["sbi", "hdfc"])
def test_the_sbi_and_hdfc_contested_claim_checklist_names_the_two_papers_the_bank_names(bank):
    branch = route(make(acct(bank), dispute="yes")).plans[0].branches[0]
    assert [[(d.name, d.form) for d in item.docs] for item in branch.checklist[3:]] == [
        [("Probate of the Will", None), ("Order/ Decree from Competent Court", None)],
    ]


@pytest.mark.parametrize("bank", ["sbi", "hdfc"])
def test_a_note_says_rbi_names_more_contested_claim_papers_than_the_bank_does_with_both_citations(bank):
    # README decision 1: the checklist shows the bank's version, a sources_differ note states what RBI says
    note, = route(make(acct(bank), dispute="yes")).plans[0].branches[0].notes
    assert (note.kind, note.text.en) == ("sources_differ", TEXTS["note.dispute_papers_differ"]["en"])
    assert [c.passage_id for c in note.citations] == ["rbi.293", f"{bank}.i-b.note2"]


def test_when_the_sources_give_no_route_the_plan_says_so_and_the_other_accounts_are_still_answered():
    nominee, other = route(make(acct("icici", nominee="yes"), acct("sbi", id="s"))).plans
    assert nominee.branches == []
    assert [(n.kind, n.citations, n.text.en) for n in nominee.notes] == [("not_stated", [], TEXTS["note.no_route"]["en"])]
    assert [b.route for b in other.branches] == [UP, ABOVE]


def test_the_notes_of_a_plan_come_in_a_fixed_order():
    plan = route(make(acct("icici", kind="term_deposit", nominee="yes"), restraining_order="yes")).plans[0]
    assert plan.branches == []
    assert [n.kind for n in plan.notes] == ["claim_on_hold", "not_stated", "term_deposit_premature"]


@pytest.mark.parametrize("bank", ["sbi", "hdfc", "icici"])
def test_a_nominee_on_record_keeps_the_nominee_route_and_gets_no_contested_claim_route(bank):
    # the sources do not say what a dispute among the heirs does to the nominees claim
    plan = route(make(acct(bank, nominee="yes"), claimant_role="nominee", dispute="yes")).plans[0]
    assert [b.route for b in plan.branches] == [NOMINEE]


@pytest.mark.parametrize("bank", ["sbi", "hdfc"])
def test_the_sbi_and_hdfc_nominee_checklist_is_the_banks_own_form_and_the_two_papers_rbi_names(bank):
    # a will and a balance of 5 crore change nothing for a nominee: no limit, no bond, no legal paper (RBI para 286)
    plan, = route(make(acct(bank, nominee="yes", low=50_000_000, high=50_000_000), claimant_role="nominee", will="yes")).plans
    branch, = plan.branches
    assert branch.route == NOMINEE and plan.threshold is None
    assert [(c.key, c.status) for c in branch.conditions] == [
        ("nominee_registered", "met"), ("claimant_is_nominee", "met"), ("no_restraining_order", "met")]
    assert [[c.passage_id for c in cond.citations] for cond in branch.conditions] == [
        ["rbi.284", f"{bank}.i-a.title"], [f"{bank}.i-a.decl"], ["rbi.284"]]
    assert [(item.need, [(d.key, d.name, d.form) for d in item.docs]) for item in branch.checklist] == [
        ("required", [("claim_form", "Application Form for Settlement of Claim in Deposit Accounts", "Annex I-A")]),
        ("required", [("death_proof", "Death certificate (of deceased customer)", None)]),
        ("required", [("ovd", "Officially Valid Document", None)]),
    ]
    assert [[[c.passage_id for c in d.citations] for d in item.docs] for item in branch.checklist] == [
        [[f"{bank}.i-a.title", "rbi.286"]], [[f"{bank}.i-a.6", "rbi.286"]], [[f"{bank}.i-a.6", "rbi.286"]]]
    assert branch.alternatives == []
    assert [(n.kind, [c.passage_id for c in n.citations]) for n in branch.notes] == [
        ("nominee_trustee", ["rbi.284"]), ("nominee_any_amount", ["rbi.286"])]
    assert [c.passage_id for c in branch.citations] == ["rbi.284", "rbi.286", f"{bank}.i-a.title"]


@pytest.mark.parametrize("account, claimant, word", [
    ({"holders": "unknown"}, "legal_heir", "not known"),
    ({"holders": "joint", "survivorship": "no"}, "surviving_holder", "no survivorship clause"),
    ({"holders": "joint", "survivorship": "yes"}, "legal_heir", "legal heir"),
    ({"holders": "joint", "survivorship": "yes"}, "nominee", "nominee"),
    ({"holders": "joint", "survivorship": "yes", "other_holder_alive": "no"}, "surviving_holder", "no other holder is alive"),
    ({"holders": "joint", "survivorship": "yes", "other_holder_alive": "no"}, "unknown", "have all died"),
    ({}, "surviving_holder", "in one name"),
    ({}, "nominee", "no nominee"),
])
def test_what_the_sources_in_hand_cannot_answer_yet_is_refused_in_plain_words(account, claimant, word):
    with pytest.raises(Unsupported, match=word):
        route(make(acct("sbi", **account), claimant_role=claimant))


def test_a_refusal_names_the_account():
    with pytest.raises(Unsupported, match="sbi-savings"):
        route(make(acct("sbi", holders="joint")))  # a legal heir (the case's default) claiming a joint account


def test_a_route_without_a_source_for_the_bank_is_a_refusal_too(monkeypatch):
    # every route has a spec at every bank today; this holds the guard for the day a route is added without one
    monkeypatch.delitem(SBI_HDFC_SPECS, NOMINEE)
    with pytest.raises(Unsupported, match="no sourced route"):
        route(make(acct("sbi", nominee="yes"), claimant_role="nominee"))


# ---- a will (RBI paras 291 and 292; Annex I-B of SBI and HDFC; ICICI policy 3.1.1(c) and Annex 2, Set 2 A)

BANKS3 = ["sbi", "hdfc", "icici"]


def _checklist(branch):
    return [(item.need, [(d.key, d.name, d.form) for d in item.docs]) for item in branch.checklist]


def _cited(branch):
    """The passage ids behind each document of each checklist item."""
    return [[[c.passage_id for c in d.citations] for d in item.docs] for item in branch.checklist]


def _notes(branch):
    return [(n.kind, [c.passage_id for c in n.citations]) for n in branch.notes]


@pytest.mark.parametrize("bank", BANKS3)
@pytest.mark.parametrize("probated, routes", [("yes", [WILL_P]), ("no", [WILL_N]), ("unknown", [WILL_P, WILL_N])])
def test_a_will_gets_the_route_for_its_probate_status_or_both_when_that_is_not_known(bank, probated, routes):
    # a will leaves no legal-heir route and no limit; the will, not the balance, decides
    plan, = route(make(acct(bank, low=100_000, high=100_000), will="yes", will_probated=probated)).plans
    assert [b.route for b in plan.branches] == routes
    assert plan.threshold is None
    assert plan.notes == []


@pytest.mark.parametrize("bank", BANKS3)
def test_the_will_routes_rest_on_these_facts_in_this_order(bank):
    plan, = route(make(acct(bank), will="yes")).plans
    facts = {b.route: [(c.key, c.status, c.facts) for c in b.conditions] for b in plan.branches}
    shared = [("no_nomination", "met", ["/accounts/0/nominee"]), ("will_exists", "met", ["/will"])]
    after = [("no_contest", "met", ["/dispute"]), ("no_restraining_order", "met", ["/restraining_order"])]
    assert facts == {
        WILL_P: shared + [("will_probated", "unknown", ["/will_probated"])] + after,
        WILL_N: shared + [("will_not_probated", "unknown", ["/will_probated"])] + after,
    }


@pytest.mark.parametrize("bank", BANKS3)
def test_a_fact_the_case_does_not_state_leaves_its_will_condition_unknown_and_one_it_states_is_met(bank):
    case = make(acct(bank, nominee="unknown"), claimant_role="unknown", will="unknown", will_probated="yes",
                dispute="unknown", restraining_order="unknown")
    branch, = [b for b in route(case).plans[0].branches if b.route == WILL_P]
    assert [(c.key, c.status) for c in branch.conditions] == [
        ("no_nomination", "unknown"), ("will_exists", "unknown"), ("will_probated", "met"), ("no_contest", "unknown"),
        ("no_restraining_order", "unknown")]


@pytest.mark.parametrize("bank", BANKS3)
def test_the_will_routes_come_after_the_legal_heir_routes_and_before_the_contested_one(bank):
    plan = route(make(acct(bank, nominee="unknown"), claimant_role="unknown", dispute="unknown", will="unknown")).plans[0]
    assert [b.route for b in plan.branches] == [NOMINEE, UP, ABOVE, WILL_P, WILL_N, DISPUTE]


@pytest.mark.parametrize("bank", BANKS3)
def test_a_will_that_may_exist_keeps_the_legal_heir_routes_beside_the_will_routes(bank):
    plan, = route(make(acct(bank, low=100_000, high=100_000), will="unknown")).plans
    assert [b.route for b in plan.branches] == [UP, WILL_P, WILL_N]
    status = {b.route: {c.key: c.status for c in b.conditions} for b in plan.branches}
    assert (status[UP]["no_will"], status[WILL_P]["will_exists"], status[WILL_N]["will_exists"]) == ("unknown",) * 3
    assert plan.threshold is not None  # the limit still decides the legal-heir route that stays


@pytest.mark.parametrize("bank", BANKS3)
@pytest.mark.parametrize("facts", [{"dispute": "yes"}, {"restraining_order": "yes"}, {"dispute": "yes", "restraining_order": "yes"}])
def test_a_will_that_is_contested_or_under_a_court_order_leaves_only_the_contested_claim_route(bank, facts):
    plan, = route(make(acct(bank), will="yes", will_probated="yes", **facts)).plans
    assert [b.route for b in plan.branches] == [DISPUTE]


@pytest.mark.parametrize("bank", BANKS3)
@pytest.mark.parametrize("will", ["yes", "unknown"])
def test_a_nominee_on_record_leaves_no_will_route_whatever_the_will_says(bank, will):
    plan, = route(make(acct(bank, nominee="yes"), claimant_role="nominee", will=will, will_probated="yes")).plans
    assert [b.route for b in plan.branches] == [NOMINEE]


@pytest.mark.parametrize("bank", BANKS3)
def test_no_will_means_no_will_route(bank):
    plan, = route(make(acct(bank, low=100_000, high=100_000), will="no")).plans
    assert [b.route for b in plan.branches] == [UP]


@pytest.mark.parametrize("bank", ["sbi", "hdfc"])
def test_the_sbi_and_hdfc_will_with_probate_checklist_is_the_banks_own_form_and_the_two_papers_rbi_names(bank):
    branch, = route(make(acct(bank), will="yes", will_probated="yes")).plans[0].branches
    assert branch.route == WILL_P
    assert _checklist(branch) == [
        ("required", [("claim_form", "Application Form for Settlement of Claim in Deposit Accounts", "Annex I-B")]),
        ("required", [("death_proof", "Death certificate (of deceased customer)", None)]),
        ("required", [("ovd", "Officially Valid Document", None)]),
        ("required", [("probate", "Probate of Will", None), ("letter_of_administration", "Letter of Administration", None)]),
    ]
    assert _cited(branch) == [
        [[f"{bank}.i-b.title", "rbi.291", "rbi.288"]],
        [[f"{bank}.i-b.6", "rbi.291", "rbi.288"]],
        [[f"{bank}.i-b.6", "rbi.291", "rbi.288"]],
        [[f"{bank}.i-b.6", "rbi.291"], [f"{bank}.i-b.6", "rbi.291"]],
    ]
    assert branch.alternatives == []
    assert _notes(branch) == [("not_stated", ["rbi.291"])]
    assert [c.passage_id for c in branch.citations] == ["rbi.291", f"{bank}.i-b.title"]
    assert [[c.passage_id for c in cond.citations] for cond in branch.conditions] == [
        [f"{bank}.i-b.title"], [f"{bank}.i-b.4.3"], [f"{bank}.i-b.4.3", "rbi.291"], [f"{bank}.i-b.4.2", "rbi.293"], ["rbi.293"]]


@pytest.mark.parametrize("bank", ["sbi", "hdfc"])
def test_the_sbi_and_hdfc_will_without_probate_checklist_adds_the_will_the_bond_and_the_letter_of_disclaimer(bank):
    branch, = route(make(acct(bank), will="yes", will_probated="no")).plans[0].branches
    assert branch.route == WILL_N
    assert _checklist(branch) == [
        ("required", [("claim_form", "Application Form for Settlement of Claim in Deposit Accounts", "Annex I-B")]),
        ("required", [("death_proof", "Death certificate (of deceased customer)", None)]),
        ("required", [("ovd", "Officially Valid Document", None)]),
        ("required", [("will_copy", "Will", None)]),
        ("required", [("indemnity_bond", "Bond of indemnity signed by Claimant(s)", "Annex I-C")]),
        ("if_applicable", [("disclaimer", "Letter of disclaimer/ no objection from non-claimant legal heir(s)", "Annex I-D")]),
    ]
    assert _cited(branch) == [
        [[f"{bank}.i-b.title", "rbi.291", "rbi.288"]],
        [[f"{bank}.i-b.6", "rbi.291", "rbi.288"]],
        [[f"{bank}.i-b.6", "rbi.291", "rbi.288"]],
        [[f"{bank}.i-b.4.3", "rbi.292"]],
        [[f"{bank}.i-b.6", f"{bank}.i-c.title", "rbi.292", "rbi.288"]],
        [[f"{bank}.i-b.6", f"{bank}.i-d.title", "rbi.292", "rbi.288"]],
    ]
    assert branch.alternatives == []
    assert _notes(branch) == [("not_stated", ["rbi.292"]), ("not_stated", [f"{bank}.i-b.note2"]),
                              ("not_stated", ["rbi.291"]),
                              ("document_formality", [f"{bank}.i-c.title", f"{bank}.i-d.title"])]
    assert [c.passage_id for c in branch.citations] == ["rbi.292", f"{bank}.i-b.4.3"]
    assert [[c.passage_id for c in cond.citations] for cond in branch.conditions] == [
        [f"{bank}.i-b.title"], [f"{bank}.i-b.4.3"], [f"{bank}.i-b.4.3", "rbi.292"], [f"{bank}.i-b.4.2", "rbi.292"], ["rbi.293"]]


def test_the_icici_will_with_probate_checklist_is_the_banks_own_list_with_one_of_its_court_papers():
    branch, = route(make(acct("icici"), will="yes", will_probated="yes")).plans[0].branches
    assert branch.route == WILL_P
    assert _checklist(branch) == [
        ("required", [("claim_form", "Claim form duly filled in and signed by the claimant(s)", "Annex 2")]),
        ("required", [("death_proof", "Death certificate of the deceased depositor(s)", None)]),
        ("required", [("ovd", "Officially Valid Document of the claimant(s)", None)]),
        ("required", [("probate", "Probate", None), ("succession_certificate", "Succession Certificate", None),
                      ("letter_of_administration", "Letter of Administration", None), ("court_order", "Court Order", None)]),
        ("required", [("acknowledgement_receipt", "Acknowledgement Receipt for deposit accounts", "Annex 10")]),
    ]
    c, a = "icici.policy.3.1.1.c", "icici.annex2.set2.a"
    assert _cited(branch) == [[[c, "icici.annex2.title"]], [[c]], [[c]], [[a]] * 4, [[c]]]
    assert branch.alternatives == []
    assert _notes(branch) == [("not_stated", [a]), ("not_stated", ["rbi.291"])]
    assert [x.passage_id for x in branch.citations] == [a, "rbi.291"]
    assert [[x.passage_id for x in cond.citations] for cond in branch.conditions] == [
        ["icici.annex2.title"], [c], [a], [c], ["rbi.293"]]


def test_the_icici_will_without_probate_checklist_is_the_banks_own_list_in_its_own_order():
    branch, = route(make(acct("icici"), will="yes", will_probated="no")).plans[0].branches
    assert branch.route == WILL_N
    assert _checklist(branch) == [
        ("required", [("claim_form", "Claim form duly filled in and signed by the claimant(s)", "Annex 2")]),
        ("required", [("will_copy", "WILL copy", None)]),
        ("required", [("death_proof", "Death certificate of the deceased depositor(s)", None)]),
        ("required", [("ovd", "Officially Valid Document of the claimant(s)", None)]),
        ("required", [("indemnity_bond", "Bond of indemnity signed by the claimant(s)", "Annex 3")]),
        ("if_applicable", [("disclaimer", "Letter of disclaimer/ no objection from non-claimant legal heir(s)", "Annex 4")]),
        ("required", [("acknowledgement_receipt", "Acknowledgement Receipt for deposit accounts", "Annex 10")]),
    ]
    c = "icici.policy.3.1.1.c"
    assert _cited(branch) == [[[c, "icici.annex2.title"]], [[c]], [[c]], [[c]], [[c, "icici.annex3.title"]],
                              [[c, "icici.annex4.title"]], [[c]]]
    assert branch.alternatives == []
    assert _notes(branch) == [("not_stated", ["rbi.292"]), ("not_stated", ["icici.annex2.note2"]),
                              ("not_stated", ["rbi.291"]),
                              ("document_formality", ["icici.annex3.title", "icici.annex4.title"])]
    assert [x.passage_id for x in branch.citations] == [c, "rbi.292"]
    assert [[x.passage_id for x in cond.citations] for cond in branch.conditions] == [
        ["icici.annex2.title"], [c], [c, "icici.annex2.set2.a"], [c], ["rbi.293"]]


@pytest.mark.parametrize("bank", BANKS3)
def test_the_will_without_probate_route_says_the_bank_decides_and_the_sources_do_not_say_how(bank):
    branch, = route(make(acct(bank), will="yes", will_probated="no")).plans[0].branches
    note = branch.notes[0]
    assert note.kind == "not_stated" and [c.passage_id for c in note.citations] == ["rbi.292"]
    en = note.text.en.lower()
    assert "discretion" in en and "genuine" in en and "dispute" in en and "ask the branch" in en
    assert note.text.hi


def test_the_icici_note_says_its_annex_can_be_read_two_ways_and_which_reading_the_checklist_takes():
    branch, = route(make(acct("icici"), will="yes", will_probated="yes")).plans[0].branches
    note = branch.notes[0]
    en = note.text.en.lower()
    assert note.kind == "not_stated" and "two ways" in en and "ask the branch" in en and "first reading" in en
    assert note.text.hi


# ---- the surviving holder of a joint account (RBI paras 284 to 286 and 297; Annex I-A of SBI and HDFC; ICICI policy 3.1.1(a) and
# Annex 1). One route for the survivor, on the same form and papers as the nominee's: the sources name the two side by side.

SURVIVOR = {"claimant_role": "surviving_holder"}


@pytest.mark.parametrize("bank", BANKS3)
def test_a_surviving_holder_gets_the_nominees_forms_and_papers_on_conditions_of_their_own_and_no_other_route(bank):
    # RBI 286: no legal paper and no bond whatever the amount, so a balance of 5 crore, a will and a dispute change nothing
    plan, = route(make(joint(bank, low=50_000_000, high=50_000_000), will="yes", dispute="yes", **SURVIVOR)).plans
    branch, = plan.branches
    assert branch.route == NOMINEE and plan.threshold is None
    assert [(c.key, c.status, c.facts) for c in branch.conditions] == [
        ("joint_survivorship", "met", ["/accounts/0/survivorship"]),
        ("claimant_is_survivor", "met", ["/claimant_role"]),
        ("no_restraining_order", "met", ["/restraining_order"])]
    nominee, = route(make(acct(bank, nominee="yes"), claimant_role="nominee")).plans[0].branches
    assert _checklist(branch) == _checklist(nominee) and _cited(branch) == _cited(nominee)
    assert branch.alternatives == [] and branch.citations == nominee.citations


@pytest.mark.parametrize("bank, survivorship, claimant", [
    ("sbi", ["rbi.284", "sbi.i-a.title"], ["sbi.i-a.decl"]),
    ("hdfc", ["rbi.284", "hdfc.i-a.title"], ["hdfc.i-a.decl"]),
    ("icici", ["icici.policy.3.1.1.a.i-iii"], ["icici.policy.3.1.1.a.i-iii"]),
])
def test_the_survivor_conditions_cite_the_passages_that_name_the_survivor(bank, survivorship, claimant):
    branch, = route(make(joint(bank), **SURVIVOR)).plans[0].branches
    assert [[c.passage_id for c in cond.citations] for cond in branch.conditions] == [survivorship, claimant, ["rbi.284"]]


@pytest.mark.parametrize("bank", BANKS3)
def test_a_surviving_holder_is_told_the_payment_comes_as_a_trustee_and_that_no_legal_paper_can_be_asked_for(bank):
    branch, = route(make(joint(bank), **SURVIVOR)).plans[0].branches
    assert _notes(branch) == [("nominee_trustee", ["rbi.284"]), ("nominee_any_amount", ["rbi.286"])]
    assert [n.text.en for n in branch.notes] == [TEXTS["note.survivor_trustee"]["en"], TEXTS["note.nominee_any_amount"]["en"]]


@pytest.mark.parametrize("bank", BANKS3)
def test_a_court_order_leaves_a_joint_account_no_route_and_a_note_that_the_claim_is_on_hold(bank):
    plan, = route(make(joint(bank), restraining_order="yes", **SURVIVOR)).plans
    assert plan.branches == [] and [n.kind for n in plan.notes] == ["claim_on_hold", "not_stated"]


@pytest.mark.parametrize("bank", BANKS3)
def test_a_joint_account_with_the_other_facts_unknown_keeps_the_survivor_route_each_unknown_fact_shown_as_unknown(bank):
    plan, = route(make(acct(bank, holders="joint"), claimant_role="unknown", restraining_order="unknown")).plans
    branch, = plan.branches
    assert branch.route == NOMINEE
    assert [(c.key, c.status) for c in branch.conditions] == [
        ("joint_survivorship", "unknown"), ("claimant_is_survivor", "unknown"), ("no_restraining_order", "unknown")]


@pytest.mark.parametrize("bank, kind, ids", [
    ("sbi", "joint_term_deposit_consent", ["rbi.297"]),
    ("hdfc", "sources_differ", ["rbi.297", "hdfc.policy.5.i.h"]),  # HDFC's own policy differs from RBI's para 297
    ("icici", "joint_term_deposit_consent", ["rbi.297", "icici.policy.3.1.1.a.iv"]),
])
def test_a_joint_term_deposit_adds_what_the_sources_say_on_closing_it_early_after_the_note_every_term_deposit_gets(bank, kind, ids):
    plan, = route(make(joint(bank, kind="term_deposit"), **SURVIVOR)).plans
    assert [n.kind for n in plan.notes] == ["term_deposit_premature", kind]
    assert [c.passage_id for c in plan.notes[1].citations] == ids


def test_the_joint_term_deposit_note_is_only_for_a_joint_term_deposit():
    savings, = route(make(joint("sbi"), **SURVIVOR)).plans
    single, = route(make(acct("sbi", kind="term_deposit"))).plans
    assert [n.kind for n in savings.notes] == [] and [n.kind for n in single.notes] == ["term_deposit_premature"]


def test_a_joint_account_that_goes_to_the_survivor_is_not_added_to_the_legal_heir_sum_of_the_banks_single_accounts():
    # claimant unknown: the joint account takes the survivor route and the single account the legal-heir routes
    both = make(acct("sbi", id="j", holders="joint", survivorship="yes", low=900_000, high=900_000),
                acct("sbi", id="s", low=900_000, high=900_000), claimant_role="unknown")
    joint_plan, single_plan = route(both).plans
    assert [b.route for b in joint_plan.branches] == [NOMINEE]
    assert [b.route for b in single_plan.branches] == [UP]  # 900,000 on its own is below the limit; added to the other it would not be
    assert "aggregation_unstated" not in [n.kind for n in single_plan.notes]

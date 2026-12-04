"""What the copilot's model reads and what its answer shows, both made from the engine's results and nothing else.

`project` is the compact English view of one result that goes to the model. `compare` is how a changed case's result differs
from the case as it stands, worked out in code from two results, together with the citations that stand behind the difference.
The model never writes either of them."""
import json
import re
from collections import Counter

import pytest

from contract import models
from contract.citations import cite, collect, passage_text
from contract.fixtures import FIXTURES
from contract.walk import iter_branches, iter_docs
from extras.copilot.summary import compare, project

NAMES = list(FIXTURES)
SBI, HDFC = "sbi-savings", "hdfc-savings"
ABOVE, UP_TO = "legal_heir_above_limit", "legal_heir_up_to_limit"


def result_of(name="two_banks_no_nominee"):
    return FIXTURES[name][1].model_copy(deep=True)


def plan_of(result, account_id):
    return next(p for p in result.plans if p.account_id == account_id)


def branch_of(result, account_id, route):
    return next(b for b in plan_of(result, account_id).branches if b.route == route)


def keys_in(node):
    if isinstance(node, dict):
        for key, value in node.items():
            yield key
            yield from keys_in(value)
    elif isinstance(node, list):
        for value in node:
            yield from keys_in(value)


def item_of(doc_key, need):
    doc = models.Doc(key=doc_key, name="A document", citations=[cite("rbi.290"), cite("rbi.287")])
    return models.ChecklistItem(need=need, docs=[doc])


# ---- the compact view the model reads ------------------------------------------------------------------------------

def view_items(view):
    out = []
    for account in view["accounts"]:
        for route in account["routes"]:
            at = (account["account_id"], route["route"])
            for item in route["checklist"]:
                out.append((*at, None, item["need"], tuple((d["key"], d["name"], d.get("form")) for d in item["docs"])))
            for number, package in enumerate(route["alternatives"]):
                for item in package:
                    out.append((*at, number, item["need"], tuple((d["key"], d["name"], d.get("form")) for d in item["docs"])))
    return out


def result_items(result):
    out = []
    for plan, branch in iter_branches(result):
        at = (plan.account_id, branch.route)
        for item in branch.checklist:
            out.append((*at, None, item.need, tuple((d.key, d.name, d.form) for d in item.docs)))
        for number, package in enumerate(branch.alternatives):
            for item in package:
                out.append((*at, number, item.need, tuple((d.key, d.name, d.form) for d in item.docs)))
    return out


@pytest.mark.parametrize("name", NAMES)
def test_every_item_of_the_result_is_in_the_view_once_with_its_documents_grouped_as_they_were(name):
    """More than one document in an item means any one of them will do, so the grouping must survive."""
    result = result_of(name)
    assert view_items(project(result)) == result_items(result)
    assert sum(len(item[4]) for item in result_items(result)) == len(list(iter_docs(result)))


@pytest.mark.parametrize("name", NAMES)
def test_the_view_keeps_the_order_of_accounts_and_routes(name):
    result, view = result_of(name), project(result_of(name))
    assert [(a["account_id"], a["bank"], a["kind"]) for a in view["accounts"]] == [(p.account_id, p.bank, p.kind) for p in result.plans]
    for account, plan in zip(view["accounts"], result.plans):
        assert [r["route"] for r in account["routes"]] == [b.route for b in plan.branches]


def texts(result):
    """Every note, then every condition, then every threshold text of the result, in English, in reading order."""
    notes = [(n.kind, n.text.en) for n in result.notes]
    for plan in result.plans:
        notes += [(n.kind, n.text.en) for n in plan.notes]
        for branch in plan.branches:
            notes += [(n.kind, n.text.en) for n in branch.notes]
    conditions = [(c.key, c.status, c.text.en) for _, b in iter_branches(result) for c in b.conditions]
    thresholds = [(p.threshold.inr, p.threshold.basis, p.threshold.text.en) for p in result.plans if p.threshold]
    return notes, conditions, thresholds


def view_texts(view):
    notes = [(n["kind"], n["text"]) for n in view["notes"]]
    conditions, thresholds = [], []
    for account in view["accounts"]:
        notes += [(n["kind"], n["text"]) for n in account["notes"]]
        if account["threshold"]:
            thresholds.append((account["threshold"]["inr"], account["threshold"]["basis"], account["threshold"]["text"]))
        for route in account["routes"]:
            notes += [(n["kind"], n["text"]) for n in route["notes"]]
            conditions += [(c["key"], c["status"], c["text"]) for c in route["conditions"]]
    return notes, conditions, thresholds


@pytest.mark.parametrize("name", NAMES)
def test_every_note_condition_and_threshold_is_in_the_view_in_english(name):
    result = result_of(name)
    got, want = view_texts(project(result)), texts(result)
    assert Counter(got[0]) == Counter(want[0]) and Counter(got[1]) == Counter(want[1]) and got[2] == want[2]
    assert sum(map(len, want)) > 0


def test_the_view_has_the_shape_the_system_prompt_describes():
    result = result_of("nominee_icici")
    notes = result.plans[0].branches[0].notes
    assert project(result) == {
        "notes": [{"kind": "bank_policy_governs", "text": result.notes[0].text.en},
                  {"kind": "at_the_counter", "text": result.notes[1].text.en}],
        "accounts": [{
            "account_id": "icici-savings", "bank": "icici", "kind": "savings", "threshold": None, "notes": [],
            "routes": [{
                "route": "nominee_or_survivor",
                "conditions": [
                    {"key": "nominee_registered", "status": "met", "text": "A nominee is registered on the account"},
                    {"key": "claimant_is_nominee", "status": "met", "text": "The claimant is the registered nominee"},
                    {"key": "no_restraining_order", "status": "unknown",
                     "text": "No court order restrains the payment as on the date of settlement"}],
                "checklist": [
                    {"need": "required", "docs": [{"key": "claim_form", "name": "Claim form duly signed by the nominee(s)", "form": "Annex 1"}]},
                    {"need": "required", "docs": [{"key": "death_proof", "name": "Death certificate of the deceased depositor(s)"}]},
                    {"need": "required", "docs": [{"key": "ovd", "name": "Officially Valid Document of the nominee/ survivor"}]},
                    {"need": "required", "docs": [{"key": "acknowledgement_receipt", "name": "Acknowledgement Receipt for deposit accounts", "form": "Annex 10"}]}],
                "alternatives": [],
                "notes": [{"kind": "nominee_trustee", "text": notes[0].text.en}, {"kind": "nominee_any_amount", "text": notes[1].text.en}],
            }],
        }],
    }


def test_a_threshold_is_in_the_view_with_its_basis_and_text():
    result = result_of()
    accounts = {a["account_id"]: a for a in project(result)["accounts"]}
    for plan in result.plans:
        assert accounts[plan.account_id]["threshold"] == {"inr": plan.threshold.inr, "basis": plan.threshold.basis, "text": plan.threshold.text.en}
    assert accounts[SBI]["threshold"]["basis"] == "bank_stated" and accounts[HDFC]["threshold"]["basis"] == "rbi_floor"


@pytest.mark.parametrize("name", NAMES)
def test_the_view_has_no_citation_no_hindi_and_no_fact_pointer(name):
    view = project(result_of(name))
    assert {"citations", "citation", "passage_id", "source", "source_title", "locator", "as_of", "hi", "en", "facts"}.isdisjoint(keys_in(view))
    assert not re.search("[\u0900-\u097f]", json.dumps(view, ensure_ascii=False))


@pytest.mark.parametrize("name", NAMES)
def test_the_view_is_plain_json(name):
    view = project(result_of(name))
    assert json.loads(json.dumps(view)) == view


@pytest.mark.parametrize("name", NAMES)
def test_the_view_is_much_smaller_than_the_result(name):
    """Measured on the three fixtures: about a fifth of the result's JSON (the citations and the Hindi are most of it)."""
    result = result_of(name)
    full = json.dumps(result.model_dump(mode="json"), separators=(",", ":"), ensure_ascii=False)
    small = json.dumps(project(result), separators=(",", ":"), ensure_ascii=False)
    assert len(small) * 2 < len(full)


@pytest.mark.parametrize("name", NAMES)
def test_making_the_view_changes_nothing(name):
    result = result_of(name)
    before = result.model_dump(mode="json")
    project(result)
    assert result.model_dump(mode="json") == before


# ---- how one result differs from another ---------------------------------------------------------------------------

def route_gone():
    after = result_of()
    plan = plan_of(after, SBI)
    plan.branches = [b for b in plan.branches if b.route != ABOVE]
    return result_of(), after


def route_gone_documents_kept():
    """The lower route goes. Every document it listed is still listed by the other route, so only the route is lost."""
    after = result_of()
    plan = plan_of(after, SBI)
    plan.branches = [b for b in plan.branches if b.route != UP_TO]
    return result_of(), after


def route_new():
    after = result_of()
    copy = branch_of(after, SBI, UP_TO).model_copy(deep=True)
    copy.route = "will_with_probate"
    plan_of(after, SBI).branches.append(copy)
    return result_of(), after


def document_new():
    after = result_of()
    branch_of(after, SBI, UP_TO).checklist.append(item_of("court_order", "if_applicable"))
    return result_of(), after


def account_gone():
    after = result_of()
    after.plans = after.plans[:1]
    return result_of(), after


def account_new():
    before = result_of()
    before.plans = before.plans[:1]
    return before, result_of()


def without_routes(result, account_id):
    """The same result, but the account has no route at all: the rules found none and say so in a note."""
    out = result.model_copy(deep=True)
    plan = plan_of(out, account_id)
    plan.branches = []
    plan.notes = [models.Note(kind="not_stated", text=models.Text(en="The documents do not say."))]
    return models.CaseResult.model_validate(out.model_dump(mode="json"))  # assignment is unchecked, so check the whole result


def empty_account_new():
    before = result_of()
    before.plans = before.plans[:1]
    return before, without_routes(result_of(), HDFC)


def empty_account_gone():
    before, after = empty_account_new()
    return after, before


SCENARIOS = {"route_gone": route_gone, "route_gone_documents_kept": route_gone_documents_kept, "route_new": route_new,
             "document_new": document_new, "account_gone": account_gone, "account_new": account_new}


def test_the_same_result_twice_differs_in_nothing_and_cites_nothing():
    for name in NAMES:
        assert compare(result_of(name), result_of(name)) == ({"accounts": []}, [])


def test_a_route_that_goes_is_reported_with_the_documents_only_it_needed_and_the_passages_behind_them():
    diff, citations = compare(*route_gone())
    assert diff == {"accounts": [{
        "account_id": SBI, "bank": "sbi", "kind": "savings",
        "routes": {"added": [], "removed": [ABOVE]},
        "docs": {"added": [], "removed": [{"key": "surety_bond", "needs": ["bank_may_ask"]},
                                          {"key": "succession_certificate", "needs": ["required"]}]},
    }]}
    # the route's own passages first, then the passages of each document that went, each passage once
    assert citations == [cite(i) for i in ("rbi.290", "sbi.i-b.title", "sbi.i-b.6", "sbi.i-c.title", "sbi.i-c.fn")]


def test_a_route_that_goes_alone_is_a_difference_though_every_document_it_listed_stays():
    """The what-if panel counts a lost route as a change even when no document is lost with it."""
    diff, citations = compare(*route_gone_documents_kept())
    assert diff == {"accounts": [{
        "account_id": SBI, "bank": "sbi", "kind": "savings",
        "routes": {"added": [], "removed": [UP_TO]},
        "docs": {"added": [], "removed": []},
    }]}
    assert citations == [cite(i) for i in ("rbi.287", "rbi.288", "sbi.i-b.title")]


def test_a_route_that_comes_is_reported_and_so_are_its_passages_but_no_document_that_was_already_listed():
    diff, citations = compare(*route_new())
    assert diff == {"accounts": [{
        "account_id": SBI, "bank": "sbi", "kind": "savings",
        "routes": {"added": ["will_with_probate"], "removed": []},
        "docs": {"added": [], "removed": []},
    }]}
    assert citations == [cite(i) for i in ("rbi.287", "rbi.288", "sbi.i-b.title")]


def test_a_document_that_comes_is_reported_with_its_need_and_its_passages():
    diff, citations = compare(*document_new())
    assert diff == {"accounts": [{
        "account_id": SBI, "bank": "sbi", "kind": "savings",
        "routes": {"added": [], "removed": []},
        "docs": {"added": [{"key": "court_order", "needs": ["if_applicable"]}], "removed": []},
    }]}
    assert citations == [cite("rbi.290"), cite("rbi.287")]


def test_the_needs_of_a_document_are_the_distinct_ones_in_the_order_they_are_met_packages_included():
    before, after = result_of(), result_of()
    first, second = branch_of(after, SBI, UP_TO), branch_of(after, SBI, ABOVE)
    first.checklist.append(item_of("court_order", "if_applicable"))
    second.checklist.append(item_of("court_order", "required"))
    second.alternatives[0].append(item_of("court_order", "if_applicable"))  # met before: not listed twice
    second.alternatives[1].append(item_of("court_order", "bank_may_ask"))
    diff, citations = compare(before, after)
    assert diff["accounts"][0]["docs"]["added"] == [{"key": "court_order", "needs": ["if_applicable", "required", "bank_may_ask"]}]
    assert citations == [cite("rbi.290"), cite("rbi.287")]  # the same two passages, four times over, are listed once


def test_a_change_of_need_alone_is_not_a_difference():
    """Documents are matched by key, as the what-if panel matches them."""
    before, after = result_of(), result_of()
    item = next(i for i in branch_of(after, SBI, UP_TO).checklist if i.docs[0].key == "disclaimer")
    assert item.need == "if_applicable"
    item.need = "required"
    assert compare(before, after) == ({"accounts": []}, [])


def test_an_account_that_is_gone_is_reported_with_everything_it_had():
    before, after = account_gone()
    diff, citations = compare(before, after)
    (entry,) = diff["accounts"]
    gone = plan_of(before, HDFC)
    assert (entry["account_id"], entry["bank"], entry["kind"]) == (HDFC, "hdfc", "savings")
    assert entry["routes"] == {"added": [], "removed": [b.route for b in gone.branches]}
    assert entry["docs"]["added"] == []
    had = dict.fromkeys(doc.key for plan, _branch, _package, _item, doc in iter_docs(before) if plan.account_id == HDFC)
    assert [d["key"] for d in entry["docs"]["removed"]] == list(had)
    assert {"key": "surety_bond", "needs": ["bank_may_ask"]} in entry["docs"]["removed"]
    assert citations and {c.passage_id for c in citations} <= {c.passage_id for c in collect(gone)}


def test_an_account_that_is_new_is_reported_with_everything_it_has():
    before, after = account_new()
    diff, citations = compare(before, after)
    (entry,) = diff["accounts"]
    new = plan_of(after, HDFC)
    assert (entry["account_id"], entry["bank"], entry["kind"]) == (HDFC, "hdfc", "savings")
    assert entry["routes"] == {"added": [b.route for b in new.branches], "removed": []}
    assert entry["docs"]["removed"] == []
    assert {"key": "surety_bond", "needs": ["bank_may_ask"]} in entry["docs"]["added"]
    assert citations and {c.passage_id for c in citations} <= {c.passage_id for c in collect(new)}


def test_an_account_with_no_route_is_listed_when_it_comes_and_when_it_goes_with_nothing_to_cite():
    """The what-if panel lists a new or gone account even when nothing is in it. There is then no passage to show."""
    entry = {"account_id": HDFC, "bank": "hdfc", "kind": "savings",
             "routes": {"added": [], "removed": []}, "docs": {"added": [], "removed": []}}
    assert compare(*empty_account_new()) == ({"accounts": [entry]}, [])
    assert compare(*empty_account_gone()) == ({"accounts": [entry]}, [])


def ids_of(before, after):
    return [a["account_id"] for a in compare(before, after)[0]["accounts"]]


def test_accounts_come_in_the_order_of_the_new_result():
    before, after = result_of(), result_of()
    for plan in after.plans:
        plan.branches = [b for b in plan.branches if b.route != ABOVE]
    assert ids_of(before, after) == [SBI, HDFC]
    after.plans.reverse()
    assert ids_of(before, after) == [HDFC, SBI]


def test_accounts_only_the_old_result_had_come_last_in_the_old_results_order():
    before, after = result_of(), result_of()
    after.plans = []
    assert ids_of(before, after) == [SBI, HDFC]
    before.plans.reverse()
    assert ids_of(before, after) == [HDFC, SBI]
    before.plans.reverse()
    after.plans = [plan_of(before, HDFC).model_copy(deep=True)]  # kept, and changed by losing a route
    after.plans[0].branches = [b for b in after.plans[0].branches if b.route != ABOVE]
    assert ids_of(before, after) == [HDFC, SBI]


def test_only_the_accounts_that_changed_are_listed():
    diff, _ = compare(*route_gone())
    assert [a["account_id"] for a in diff["accounts"]] == [SBI]


@pytest.mark.parametrize("name", SCENARIOS)
def test_every_citation_is_a_passage_of_one_of_the_two_results_and_of_the_corpus_and_comes_once(name):
    before, after = SCENARIOS[name]()
    _, citations = compare(before, after)
    assert citations
    known = collect(before) + collect(after)
    for citation in citations:
        assert citation in known
        assert passage_text(citation.passage_id)
        assert citation == cite(citation.passage_id)
    assert len({c.passage_id for c in citations}) == len(citations)


@pytest.mark.parametrize("name", SCENARIOS)
def test_comparing_changes_neither_result(name):
    before, after = SCENARIOS[name]()
    kept = before.model_dump(mode="json"), after.model_dump(mode="json")
    compare(before, after)
    assert (before.model_dump(mode="json"), after.model_dump(mode="json")) == kept


@pytest.mark.parametrize("name", SCENARIOS)
def test_the_difference_is_plain_json_and_the_citations_are_citations(name):
    diff, citations = compare(*SCENARIOS[name]())
    assert json.loads(json.dumps(diff)) == diff
    assert all(isinstance(c, models.Citation) for c in citations)

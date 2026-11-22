"""The fixtures: invented cases with the result the engine must give, checked against the corpus they cite.

Run from the repo root: python -m pytest contract
"""
import json
import re
from pathlib import Path

import pytest

from contract.citations import cite, collect, corpus_retrieved, passage_text
from contract.fixtures import FIXTURES, NoFixture, fixture_route, generated_files
from contract.models import Account, Balance, Case, CaseResult
from contract.walk import iter_branches, iter_docs

HERE = Path(__file__).resolve().parent
NUMBER = re.compile(r"\d+(?:,\d+)*")
QUOTED = re.compile(r"(?<!\w)'([^']+)'(?!\w)")  # 'like this'; the lookarounds leave apostrophes (SBI's) alone
NAMES = list(FIXTURES)


def _squash(s):
    return " ".join(s.split())


def _notes(result):
    yield from result.notes
    for plan in result.plans:
        yield from plan.notes
    for _, branch in iter_branches(result):
        yield from branch.notes


def _claims(result):
    """(Text, citations) for every Threshold, Condition and Note in a result."""
    for note in _notes(result):
        yield note.text, note.citations
    for plan in result.plans:
        if plan.threshold:
            yield plan.threshold.text, plan.threshold.citations
    for _, branch in iter_branches(result):
        for c in branch.conditions:
            yield c.text, c.citations


def _resolve(obj, pointer):
    for part in pointer.strip("/").split("/"):
        obj = obj[int(part)] if isinstance(obj, list) else obj[part]
    return obj


def test_the_three_fixtures_are_the_ones_the_demo_and_the_extras_rely_on():
    assert NAMES == ["two_banks_no_nominee", "nominee_icici", "icici_term_deposit_on_threshold"]


@pytest.mark.parametrize("name", NAMES)
def test_each_plan_matches_its_account_and_carries_the_corpus_date(name):
    case, result = FIXTURES[name]
    assert [(p.account_id, p.bank, p.kind) for p in result.plans] == [(a.id, a.bank, a.kind) for a in case.accounts]
    assert result.corpus_retrieved == corpus_retrieved()


@pytest.mark.parametrize("name", NAMES)
def test_every_citation_is_exactly_what_the_corpus_gives(name):
    cites = collect(FIXTURES[name][1])
    assert cites
    assert all(c == cite(c.passage_id) for c in cites)


@pytest.mark.parametrize("name", NAMES)
def test_every_doc_name_and_form_is_the_sources_own_words(name):
    docs = [doc for *_, doc in iter_docs(FIXTURES[name][1])]
    assert docs
    for doc in docs:
        assert any(_squash(doc.name) in _squash(passage_text(c.passage_id)) for c in doc.citations), doc.name
        if doc.form:
            label = re.compile(r"(?<!\w)" + re.escape(doc.form) + r"(?!\w)")
            assert any(label.search(passage_text(c.passage_id) + " " + c.locator) for c in doc.citations), doc.form


@pytest.mark.parametrize("name", NAMES)
def test_every_number_in_a_claim_is_in_the_passages_that_claim_cites(name):
    for text, citations in _claims(FIXTURES[name][1]):
        allowed = set(NUMBER.findall(" ".join(passage_text(c.passage_id) + " " + c.locator for c in citations)))
        for s in (text.en, text.hi):
            assert set(NUMBER.findall(s)) <= allowed, s


def test_every_quoted_phrase_in_a_claim_is_the_sources_own_words():
    quoted = 0
    for name in NAMES:
        for text, citations in _claims(FIXTURES[name][1]):
            source = _squash(" ".join(passage_text(c.passage_id) for c in citations))
            for s in (text.en, text.hi):
                for phrase in QUOTED.findall(s):
                    quoted += 1
                    assert _squash(phrase) in source, (name, phrase)
    assert quoted  # a check that finds nothing to check proves nothing


@pytest.mark.parametrize("name", NAMES)
def test_every_text_has_a_hindi_draft(name):
    texts = [t for t, _ in _claims(FIXTURES[name][1])]
    assert texts
    assert all(t.hi for t in texts)


@pytest.mark.parametrize("name", NAMES)
def test_condition_facts_point_into_the_case_and_a_met_condition_rests_on_known_facts(name):
    case, result = FIXTURES[name]
    facts = case.model_dump()
    conditions = [c for _, branch in iter_branches(result) for c in branch.conditions]
    assert conditions
    for c in conditions:
        values = [_resolve(facts, pointer) for pointer in c.facts]
        if c.status == "met":
            assert "unknown" not in values, c.key


def test_each_fixture_gives_the_routes_its_facts_leave_open():
    both = ["legal_heir_up_to_limit", "legal_heir_above_limit"]
    got = {name: {p.account_id: [b.route for b in p.branches] for p in r.plans} for name, (_, r) in FIXTURES.items()}
    assert got == {
        "two_banks_no_nominee": {"sbi-savings": both, "hdfc-savings": both},
        "nominee_icici": {"icici-savings": ["nominee_or_survivor"]},
        "icici_term_deposit_on_threshold": {"icici-fd": both},
    }


def test_thresholds_are_the_banks_own_figure_or_the_rbi_floor():
    got = {
        p.account_id: (p.threshold.inr, p.threshold.basis) if p.threshold else None
        for _, r in FIXTURES.values()
        for p in r.plans
    }
    assert got == {
        "sbi-savings": (1_500_000, "bank_stated"),
        "hdfc-savings": (1_500_000, "rbi_floor"),
        "icici-savings": None,
        "icici-fd": (20_000_000, "bank_stated"),
    }


def test_between_them_the_fixtures_show_every_shape_a_screen_must_draw():
    results = [r for _, r in FIXTURES.values()]
    branches = [b for r in results for _, b in iter_branches(r)]
    rows = [row for r in results for row in iter_docs(r)]
    assert any(b.alternatives for b in branches)
    assert any(len(item.docs) > 1 for _, _, _, item, _ in rows)
    assert {item.need for _, _, _, item, _ in rows} >= {"required", "if_applicable", "bank_may_ask"}
    assert {p.threshold.basis for r in results for p in r.plans if p.threshold} == {"bank_stated", "rbi_floor"}
    assert {c.status for b in branches for c in b.conditions} == {"met", "unknown"}
    assert {n.kind for r in results for n in _notes(r)} >= {
        "threshold_boundary", "threshold_not_stated", "document_formality", "nominee_trustee", "nominee_any_amount",
        "term_deposit_premature", "not_stated", "bank_policy_governs",
    }


def test_fixture_route_returns_the_stored_result_for_each_fixture_case():
    for case, result in FIXTURES.values():
        assert fixture_route(case) == result


def test_fixture_route_hands_out_a_deep_copy_and_matches_by_value():
    case, result = FIXTURES[NAMES[0]]
    snapshot = result.model_dump_json()
    fixture_route(case).plans.pop()
    got = fixture_route(case)
    got.plans[0].branches[0].checklist.clear()
    got.notes.clear()
    assert result.model_dump_json() == snapshot
    assert fixture_route(case.model_copy(deep=True)) == result


def test_fixture_route_refuses_any_variant_of_a_fixture_case():
    case, _ = FIXTURES[NAMES[0]]
    for change in (dict(will="yes"), dict(will_probated="yes"), dict(dispute="yes"), dict(restraining_order="yes"),
                   dict(claimant_role="nominee"), dict(out_of_scope=["locker"])):
        with pytest.raises(NoFixture):
            fixture_route(case.model_copy(update=change))
    first = case.accounts[0]
    for change in (dict(nominee="yes"), dict(holders="joint"), dict(balance=Balance(low=1, high=2)), dict(id="other")):
        variant = case.model_copy(update={"accounts": [first.model_copy(update=change), *case.accounts[1:]]})
        with pytest.raises(NoFixture):
            fixture_route(variant)


def test_fixture_route_refuses_a_case_it_has_no_fixture_for():
    with pytest.raises(NoFixture):
        fixture_route(Case(accounts=[Account(id="x", bank="sbi", kind="savings")]))


def test_the_committed_json_is_what_the_code_generates():
    want = generated_files()
    for rel, text in want.items():
        assert json.loads((HERE / rel).read_text(encoding="utf-8")) == json.loads(text), rel
    have = {p.relative_to(HERE).as_posix() for p in (HERE / "fixtures").glob("*.json")}
    assert have == {rel for rel in want if rel.startswith("fixtures/")}


@pytest.mark.parametrize("name", NAMES)
def test_the_committed_files_load_back_as_the_models(name):
    case = Case.model_validate_json((HERE / "fixtures" / f"{name}.case.json").read_text(encoding="utf-8"))
    result = CaseResult.model_validate_json((HERE / "fixtures" / f"{name}.result.json").read_text(encoding="utf-8"))
    assert (case, result) == FIXTURES[name]

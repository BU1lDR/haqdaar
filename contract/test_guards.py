"""Boundary tests for the guards in models.py: one edge at a time, so a loosened guard fails a test.

Run from the repo root: python -m pytest contract
"""
import json
from pathlib import Path
from typing import get_args

import pytest
from pydantic import ValidationError

from contract import models
from contract.citations import cite
from contract.models import Balance, Case, CaseResult, Citation, Condition, Note, Text
from contract.test_contract import _acct, _doc, _plan

HERE = Path(__file__).resolve().parent
BAD_CHARS = ["<", ">", "\x00", "\t", "\r", "\n", "\x1f", "\x7f", *"०१२३४५६७८९"]
UNCITED = {"bank_policy_governs", "out_of_scope", "not_stated"}
VOCABULARIES = {
    "Bank": ("sbi", "hdfc", "icici"),
    "AccountKind": ("savings", "term_deposit", "recurring_deposit"),
    "Tri": ("yes", "no", "unknown"),
    "Holders": ("single", "joint", "unknown"),
    "ClaimantRole": ("nominee", "surviving_holder", "legal_heir", "unknown"),
    "OutOfScope": ("current_account", "locker", "safe_custody", "loan", "other"),
    "Need": ("required", "if_applicable", "bank_may_ask"),
    "Route": (
        "nominee_or_survivor", "legal_heir_up_to_limit", "legal_heir_above_limit",
        "will_with_probate", "will_without_probate", "disputed_or_restrained",
    ),
    "DocKey": (
        "claim_form", "death_proof", "ovd", "indemnity_bond", "surety_bond", "disclaimer",
        "legal_heir_certificate", "independent_declaration", "succession_certificate", "probate",
        "letter_of_administration", "court_order", "will_copy", "acknowledgement_receipt",
    ),
    "NoteKind": (
        "threshold_boundary", "threshold_not_stated", "aggregation_unstated", "sources_differ", "not_stated",
        "claim_on_hold", "nominee_trustee", "nominee_any_amount", "term_deposit_premature",
        "joint_term_deposit_consent", "document_formality", "out_of_scope", "bank_policy_governs",
    ),
}


def _refuses(make, **kw):
    try:
        make(**kw)
    except ValidationError:
        return True
    return False


@pytest.mark.parametrize("ch", BAD_CHARS)
def test_every_string_a_person_reads_refuses_markup_control_and_devanagari_digit_characters(ch):
    c, s = cite("rbi.288").model_dump(), f"a{ch}b"
    assert _refuses(Text, en=s)
    assert _refuses(Text, en="x", hi=s)
    assert _refuses(_doc, name=s)
    assert _refuses(_doc, form=s)
    assert _refuses(Citation, **{**c, "source_title": s})
    assert _refuses(Citation, **{**c, "locator": s})


def test_lengths_stop_at_their_limits():
    c = cite("rbi.288").model_dump()
    Text(en="x" * 800, hi="x" * 800)
    assert _refuses(Text, en="x" * 801)
    assert _refuses(Text, en="x", hi="x" * 801)
    _doc(name="x" * 200)
    assert _refuses(_doc, name="x" * 201)
    _doc(form="x" * 40)
    assert _refuses(_doc, form="x" * 41)
    assert _refuses(_doc, form="")
    for field in ("source_title", "locator"):
        Citation(**{**c, field: "x" * 300})
        assert _refuses(Citation, **{**c, field: "x" * 301})
        assert _refuses(Citation, **{**c, field: ""})


def test_a_citation_has_a_safe_id_a_safe_source_and_a_year_month_or_day():
    c = cite("rbi.288").model_dump()
    for ok in ({"passage_id": "a" * 64}, {"source": "a" * 64}, {"as_of": None}, {"as_of": "2025"},
               {"as_of": "2025-06"}, {"as_of": "2025-06-18"}):
        Citation(**{**c, **ok})
    for bad in ({"passage_id": ""}, {"passage_id": "a b"}, {"passage_id": "-a"}, {"passage_id": "a" * 65},
                {"source": ""}, {"source": "A"}, {"source": "a b"}, {"source": "a" * 65},
                {"as_of": "2025-6"}, {"as_of": "25"}, {"as_of": "2025-06-18-01"}, {"as_of": "x2025"},
                {"as_of": "2025x"}, {"as_of": "2025-06-18\n"}, {"as_of": ""}):
        assert _refuses(Citation, **{**c, **bad}), bad


def test_every_passage_in_the_corpus_gives_a_valid_citation():
    corpus = json.loads((HERE.parent / "corpus" / "passages.json").read_text(encoding="utf-8"))
    ids = [p["id"] for p in corpus["passages"]]
    assert ids
    assert all(cite(i).passage_id == i for i in ids)


def test_account_ids_and_lists_stop_at_their_limits():
    for ok in ("a", "0", "a-b_c", "a" * 32):
        _acct(id=ok)
    for bad in ("", "A", "Sbi", "-a", "_a", "a b", "a.b", "a/b", "a\n", "a" * 33):
        assert _refuses(_acct, id=bad), bad
    Case(accounts=[_acct(id=f"a{i}") for i in range(12)])
    Case(accounts=[_acct()], out_of_scope=["current_account", "locker", "safe_custody", "loan", "other"])
    assert _refuses(Case, accounts=[_acct()], out_of_scope=["other"] * 6)
    assert _refuses(Case, accounts=[_acct()], out_of_scope=["bank"])


def test_a_balance_may_sit_on_either_limit_and_a_known_amount_has_low_equal_to_high():
    for ok in (dict(low=0, high=0), dict(low=5, high=5), dict(low=0, high=10**12), dict(low=10**12, high=10**12)):
        Balance(**ok)
    for bad in (dict(low="5"), dict(low=5.0), dict(low=True), dict(high=2.5), dict(high="9"), dict(high=-1)):
        assert _refuses(Balance, **bad), bad


def test_every_fact_defaults_to_unknown():
    a, c = _acct(), Case(accounts=[_acct()])
    assert [a.holders, a.survivorship, a.other_holder_alive, a.nominee] == ["unknown"] * 4
    assert [c.claimant_role, c.will, c.will_probated, c.dispute, c.restraining_order] == ["unknown"] * 5
    assert c.out_of_scope == []


def test_the_vocabularies_are_pinned_and_every_value_is_documented():
    readme = (HERE / "README.md").read_text(encoding="utf-8")
    for name, values in VOCABULARIES.items():
        assert get_args(getattr(models, name)) == values, name
        for value in values:
            assert f"`{value}`" in readme, (name, value)


@pytest.mark.parametrize("kind", get_args(models.NoteKind))
def test_a_note_needs_a_citation_unless_it_is_one_of_the_three_disclaimers(kind):
    if kind in UNCITED:
        Note(kind=kind, text=Text(en="x"))
    else:
        assert _refuses(Note, kind=kind, text=Text(en="x"))


def test_sources_differ_needs_two_sources_not_two_passages_of_one_source():
    assert _refuses(Note, kind="sources_differ", text=Text(en="x"), citations=[cite("rbi.288"), cite("rbi.287")])


@pytest.mark.parametrize(
    "pointer,ok",
    [("/will", True), ("/accounts/0/balance", True), ("/a_b/9", True), ("will", False), ("", False), ("/", False),
     ("/will/", False), ("//will", False), ("/Will", False), ("/will ", False), ("/will\n", False), ("/a-b", False)],
)
def test_a_fact_pointer_is_a_slash_path_of_lowercase_names_and_indices(pointer, ok):
    kw = dict(key="k", status="met", text=Text(en="x"), facts=[pointer], citations=[cite("rbi.287")])
    assert _refuses(Condition, **kw) is not ok


def test_a_condition_needs_a_snake_case_key_facts_and_citations():
    ok = dict(key="no_will", status="met", text=Text(en="x"), facts=["/will"], citations=[cite("rbi.287")])
    Condition(**{**ok, "key": "a" * 40})
    for bad in ({"key": ""}, {"key": "No_will"}, {"key": "1a"}, {"key": "a-b"}, {"key": "a" * 41},
                {"facts": []}, {"citations": []}):
        assert _refuses(Condition, **{**ok, **bad}), bad


def test_a_plan_without_branches_needs_a_not_stated_note_specifically():
    assert _refuses(_plan, branches=[], notes=[Note(kind="out_of_scope", text=Text(en="x"))])


def test_a_result_holds_one_to_twelve_plans_and_an_iso_date():
    def make(n, date="2026-11-21"):
        return dict(corpus_retrieved=date, plans=[_plan(account_id=f"a{i}") for i in range(n)])

    CaseResult(**make(1))
    CaseResult(**make(12))
    assert _refuses(CaseResult, **make(0))
    assert _refuses(CaseResult, **make(13))
    for bad in ("2026-11-21x", "x2026-11-21", "2026-1-21", "2026-11-21\n", "26-11-21", ""):
        assert _refuses(CaseResult, **make(1, bad)), bad

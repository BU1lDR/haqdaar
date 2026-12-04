"""Tests for the data contract. Run from the repo root: python -m pytest contract"""
import pytest
from pydantic import ValidationError

from contract.models import Account, Balance, Case


def _acct(**kw):
    base = dict(id="sbi-savings", bank="sbi", kind="savings")
    return Account(**{**base, **kw})


def test_case_round_trips_through_json():
    case = Case(accounts=[_acct(holders="single", nominee="no")], claimant_role="legal_heir")
    assert Case.model_validate_json(case.model_dump_json()) == case


def test_unknown_balance_is_zero_to_unbounded_by_default():
    b = _acct().balance
    assert (b.low, b.high) == (0, None)


@pytest.mark.parametrize(
    "bad",
    [dict(low=-1), dict(low=5, high=4), dict(low=0, high=10**12 + 1), dict(low=1.5)],
)
def test_balance_rejects_bad_values(bad):
    with pytest.raises(ValidationError):
        Balance(**bad)


def test_case_forbids_unknown_fields():
    with pytest.raises(ValidationError):
        Case(accounts=[_acct()], aadhaar="x")
    with pytest.raises(ValidationError):
        Account(id="a", bank="sbi", kind="savings", account_number="1")


def test_case_needs_one_to_twelve_accounts_with_unique_safe_ids():
    with pytest.raises(ValidationError):
        Case(accounts=[])
    with pytest.raises(ValidationError):
        Case(accounts=[_acct(id=f"a{i}") for i in range(13)])
    with pytest.raises(ValidationError):
        Case(accounts=[_acct(), _acct()])
    with pytest.raises(ValidationError):
        Case(accounts=[_acct(id="has space")])
    with pytest.raises(ValidationError):
        Case(accounts=[_acct(id="<script>")])


def test_vocabularies_reject_values_outside_them():
    with pytest.raises(ValidationError):
        _acct(bank="axis")
    with pytest.raises(ValidationError):
        _acct(kind="current")
    with pytest.raises(ValidationError):
        Case(accounts=[_acct()], will="maybe")


# ---- result models -----------------------------------------------------------------------------
from contract.citations import cite  # noqa: E402
from contract.models import (  # noqa: E402
    AccountPlan, Branch, ChecklistItem, Condition, CaseResult, Doc, Note, Text, Threshold, CONTRACT_VERSION,
)


def _doc(**kw):
    base = dict(key="claim_form", name="Claim form", citations=[cite("rbi.288")])
    return Doc(**{**base, **kw})


def _item(**kw):
    return ChecklistItem(**{**dict(need="required", docs=[_doc()]), **kw})


def _branch(**kw):
    base = dict(route="legal_heir_up_to_limit", checklist=[_item()], citations=[cite("rbi.288")])
    return Branch(**{**base, **kw})


def _plan(**kw):
    base = dict(account_id="sbi-savings", bank="sbi", kind="savings", branches=[_branch()])
    return AccountPlan(**{**base, **kw})


def _case(**kw):
    return Case(accounts=[_acct()], **kw)


def _note(**kw):
    return Note(**{**dict(kind="not_stated", text=Text(en="x"), citations=[cite("rbi.287")]), **kw})


def _condition(**kw):
    base = dict(key="k", status="met", text=Text(en="x"), facts=["/will"], citations=[cite("rbi.287")])
    return Condition(**{**base, **kw})


def _threshold(**kw):
    base = dict(inr=1, basis="bank_stated", text=Text(en="x"), citations=[cite("rbi.287")])
    return Threshold(**{**base, **kw})


def _refuses(make, **kw):
    """True when make(**kw) raises a ValidationError: the one question every guard test asks."""
    try:
        make(**kw)
    except ValidationError:
        return True
    return False


def test_text_is_plain_and_english_is_required():
    assert Text(en="x").hi is None
    assert Text(en="x", hi="दावा फॉर्म").hi == "दावा फॉर्म"  # real Devanagari passes
    bad_texts = (
        dict(en=""), dict(en="   "), dict(en="a <b>bold</b> claim"), dict(en="x", hi=""), dict(en="x", hi="<i>"),
        dict(en="a\nb"), dict(en="x" * 801),
        dict(en="x", hi="१५ लाख"),  # Devanagari digits would slip past the number check against the sources
    )
    for bad in bad_texts:
        with pytest.raises(ValidationError):
            Text(**bad)


def test_claims_need_a_citation_but_disclaimers_do_not():
    with pytest.raises(ValidationError):
        Note(kind="threshold_boundary", text=Text(en="x"), citations=[])
    for kind in ("bank_policy_governs", "out_of_scope", "not_stated"):
        Note(kind=kind, text=Text(en="x"))


def test_a_formality_note_and_a_nominee_any_amount_note_are_claims_about_a_source():
    Note(kind="document_formality", text=Text(en="x"), citations=[cite("rbi.288")])
    Note(kind="nominee_any_amount", text=Text(en="x"), citations=[cite("rbi.286")])
    for kind in ("document_formality", "nominee_any_amount"):
        with pytest.raises(ValidationError):
            Note(kind=kind, text=Text(en="x"))


def test_sources_differ_needs_two_different_sources():
    c = cite("rbi.288")
    with pytest.raises(ValidationError):
        Note(kind="sources_differ", text=Text(en="x"), citations=[c, c])
    Note(kind="sources_differ", text=Text(en="x"), citations=[c, cite("icici.policy.3.1.1.b.i")])


def test_a_doc_needs_a_citation_and_an_item_needs_a_doc():
    with pytest.raises(ValidationError):
        _doc(citations=[])
    with pytest.raises(ValidationError):
        ChecklistItem(need="required", docs=[])
    with pytest.raises(ValidationError):
        _doc(key="passport")


def test_a_condition_is_met_or_unknown_never_false():
    ok = dict(key="no_will", text=Text(en="x"), facts=["/will"], citations=[cite("rbi.287")])
    Condition(status="met", **ok)
    Condition(status="unknown", **ok)
    with pytest.raises(ValidationError):
        Condition(status="false", **ok)
    with pytest.raises(ValidationError):
        Condition(status="met", **{**ok, "facts": ["will"]})


def test_a_threshold_needs_a_source():
    ok = dict(inr=1500000, basis="rbi_floor", text=Text(en="x"))
    Threshold(citations=[cite("rbi.283")], **ok)
    with pytest.raises(ValidationError):
        Threshold(citations=[], **ok)
    with pytest.raises(ValidationError):
        Threshold(citations=[cite("rbi.283")], **{**ok, "basis": "guess"})


def test_alternatives_are_two_or_more_packages_never_one():
    _branch(alternatives=[[_item()], [_item()]])
    with pytest.raises(ValidationError):
        _branch(alternatives=[[_item()]])
    with pytest.raises(ValidationError):
        _branch(alternatives=[[_item()], []])


def test_a_route_appears_once_per_plan():
    with pytest.raises(ValidationError):
        _plan(branches=[_branch(), _branch()])
    _plan(branches=[_branch(), _branch(route="legal_heir_above_limit")])


def test_a_plan_without_branches_says_why():
    with pytest.raises(ValidationError):
        _plan(branches=[])
    _plan(branches=[], notes=[Note(kind="not_stated", text=Text(en="not in my sources"))])


def test_a_result_carries_the_contract_version_and_corpus_date():
    r = CaseResult(corpus_retrieved="2026-11-21", plans=[_plan()])
    assert r.contract_version == CONTRACT_VERSION
    with pytest.raises(ValidationError):
        CaseResult(corpus_retrieved="21 Nov", plans=[_plan()])
    with pytest.raises(ValidationError):
        CaseResult(corpus_retrieved="2026-11-21", plans=[_plan(), _plan()])


def test_a_branch_needs_a_citation_and_a_checklist():
    with pytest.raises(ValidationError):
        _branch(citations=[])
    with pytest.raises(ValidationError):
        _branch(checklist=[])


def test_a_result_from_another_contract_version_is_refused():
    # "0", "1" and "" sort below "2" as text, "3" above it, "10" below it as text but above it as a number: refusal must not depend on
    # how the other version compares
    for other in ("0", "1", "3", "10", ""):
        assert _refuses(CaseResult, contract_version=other, corpus_retrieved="2026-11-21", plans=[_plan()]), other
    CaseResult(contract_version=CONTRACT_VERSION, corpus_retrieved="2026-11-21", plans=[_plan()])


def test_every_document_key_has_a_label_and_nothing_else_does():
    from typing import get_args

    from contract.docinfo import DOC_INFO
    from contract.models import DocKey

    assert set(DOC_INFO) == set(get_args(DocKey))
    assert all(info.label.hi for info in DOC_INFO.values())
    assert all(info.hi_reviewed for info in DOC_INFO.values())  # the Hindi reviewer flips this, not me: the author did, on 30 Nov 2026 (not an independent review)

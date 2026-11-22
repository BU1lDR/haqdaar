"""The two loops every consumer of a CaseResult needs, written once."""
from contract.citations import cite
from contract.models import AccountPlan, Branch, CaseResult, ChecklistItem, Doc, Note, Text
from contract.walk import iter_branches, iter_docs


def _item(*keys, need="required"):
    return ChecklistItem(need=need, docs=[Doc(key=k, name=k, citations=[cite("rbi.288")]) for k in keys])


def _branch(route, checklist, alternatives=()):
    return Branch(route=route, checklist=checklist, alternatives=list(alternatives), citations=[cite("rbi.288")])


def _result():
    a = AccountPlan(account_id="a", bank="sbi", kind="savings", branches=[
        _branch("legal_heir_up_to_limit", [_item("claim_form"), _item("death_proof", "ovd")]),
        _branch(
            "legal_heir_above_limit",
            [_item("claim_form")],
            [[_item("succession_certificate"), _item("indemnity_bond")],
             [_item("legal_heir_certificate", "independent_declaration")]],
        ),
    ])
    b = AccountPlan(account_id="b", bank="hdfc", kind="savings", branches=[
        _branch("legal_heir_up_to_limit", [_item("claim_form")]),
    ])
    return CaseResult(corpus_retrieved="2026-11-21", plans=[a, b])


def test_iter_branches_follows_result_order():
    got = [(plan.account_id, branch.route) for plan, branch in iter_branches(_result())]
    assert got == [
        ("a", "legal_heir_up_to_limit"), ("a", "legal_heir_above_limit"), ("b", "legal_heir_up_to_limit"),
    ]


def test_iter_docs_gives_the_common_checklist_first_then_each_package_by_index():
    got = [(plan.account_id, branch.route, package, doc.key) for plan, branch, package, _, doc in iter_docs(_result())]
    assert got == [
        ("a", "legal_heir_up_to_limit", None, "claim_form"),
        ("a", "legal_heir_up_to_limit", None, "death_proof"),
        ("a", "legal_heir_up_to_limit", None, "ovd"),
        ("a", "legal_heir_above_limit", None, "claim_form"),
        ("a", "legal_heir_above_limit", 0, "succession_certificate"),
        ("a", "legal_heir_above_limit", 0, "indemnity_bond"),
        ("a", "legal_heir_above_limit", 1, "legal_heir_certificate"),
        ("a", "legal_heir_above_limit", 1, "independent_declaration"),
        ("b", "legal_heir_up_to_limit", None, "claim_form"),
    ]


def test_the_docs_of_an_any_one_of_item_come_with_the_same_item():
    rows = [(item, doc.key) for _, _, package, item, doc in iter_docs(_result()) if package == 1]
    assert [key for _, key in rows] == ["legal_heir_certificate", "independent_declaration"]
    assert rows[0][0] is rows[1][0]


def test_a_plan_with_no_branch_yields_nothing():
    plan = AccountPlan(account_id="a", bank="sbi", kind="savings", notes=[Note(kind="not_stated", text=Text(en="x"))])
    result = CaseResult(corpus_retrieved="2026-11-21", plans=[plan])
    assert list(iter_branches(result)) == []
    assert list(iter_docs(result)) == []

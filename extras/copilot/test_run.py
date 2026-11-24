"""One call of the copilot's tool: the arguments the model sent, the case they change, the rules' answer for the changed case,
and the two things made from it: the record the user is shown (what was assumed, how the answer differs, the passages behind
the difference) and the text the model reads. The route function here is a stand-in that answers only the cases it was given."""
import copy
import json

import pytest

from contract import models
from contract.citations import cite
from contract.fixtures import FIXTURES, NoFixture
from extras.copilot import tools
from extras.copilot.summary import compare, project
from extras.copilot.tools import ChangeError

MARKER = "marker-4271"
CASE, RESULT = FIXTURES["two_banks_no_nominee"]
SBI, ABOVE = "sbi-savings", "legal_heir_above_limit"
WILL = {"will": "yes"}
CHANGED = models.Case.model_validate({**CASE.model_dump(mode="json"), **WILL})


def without_route(result, account_id, route):
    out = result.model_copy(deep=True)
    plan = next(p for p in out.plans if p.account_id == account_id)
    plan.branches = [b for b in plan.branches if b.route != route]
    return out


AFTER = without_route(RESULT, SBI, ABOVE)


def table(*pairs):
    """A route function that answers only the cases it was given, with copies of the results it was given, and keeps its calls."""
    calls = []

    def route(case):
        calls.append(case)
        for known, result in pairs:
            if known == case:
                return result.model_copy(deep=True)
        raise NoFixture(MARKER)

    route.calls = calls
    return route


def go(arguments, route=None, no_route=(NoFixture,)):
    return tools.run(arguments, CASE, RESULT, route or table((CASE, RESULT), (CHANGED, AFTER)), no_route)


def keys_in(node):
    if isinstance(node, dict):
        for key, value in node.items():
            yield key
            yield from keys_in(value)
    elif isinstance(node, list):
        for value in node:
            yield from keys_in(value)


def test_no_changes_read_the_case_as_it_stands():
    route = table((CASE, RESULT))
    record, content = go({}, route)
    assert record == {"assumed": [], "diff": {"accounts": []}, "citations": []}
    assert route.calls == [CASE] and route.calls[0] is not CASE
    assert json.loads(content) == {"assumed": [], "diff": {"accounts": []}, "result": project(RESULT)}


def test_a_changed_case_is_answered_by_the_route_function_and_compared_with_the_case_as_it_stands():
    route = table((CASE, RESULT), (CHANGED, AFTER))
    record, _ = go(WILL, route)
    diff, citations = compare(RESULT, AFTER)
    assert diff["accounts"][0]["routes"]["removed"] == [ABOVE] and citations  # the stand-in's answer really differs
    assert route.calls == [CHANGED]
    assert record == {
        "assumed": [{"fact": "will", "account_id": None, "from": "no", "to": "yes"}],
        "diff": diff,
        "citations": [c.model_dump(mode="json") for c in citations],
    }


def test_the_model_reads_what_was_assumed_how_the_answer_differs_and_the_whole_answer_in_compact_json():
    record, content = go(WILL)
    assert json.loads(content) == {"assumed": record["assumed"], "diff": record["diff"], "result": project(AFTER)}
    assert "₹" in content  # the rupee sign is sent as itself, not as an escape
    assert content == json.dumps(json.loads(content), separators=(",", ":"), ensure_ascii=False)


def test_what_the_model_reads_has_no_citation_no_hindi_and_no_fact_pointer():
    _, content = go(WILL)
    assert {"citations", "citation", "passage_id", "source", "source_title", "locator", "as_of", "hi", "en", "facts"}.isdisjoint(
        keys_in(json.loads(content)))


def test_a_change_that_alters_nothing_in_the_answer_is_still_assumed_and_shows_no_difference():
    record, _ = go(WILL, table((CASE, RESULT), (CHANGED, RESULT)))
    assert record["assumed"] == [{"fact": "will", "account_id": None, "from": "no", "to": "yes"}]
    assert record["diff"] == {"accounts": []} and record["citations"] == []


def test_the_record_is_plain_json_and_its_citations_are_passages_of_the_corpus():
    record, _ = go(WILL)
    assert json.loads(json.dumps(record)) == record
    assert record["citations"]
    for citation in record["citations"]:
        assert citation == cite(citation["passage_id"]).model_dump(mode="json")


def test_a_case_the_rules_have_no_answer_for_is_an_error_that_repeats_nothing():
    with pytest.raises(ChangeError) as caught:
        go(WILL, table((CASE, RESULT)))
    assert str(caught.value) == "the rules have no answer for that case"
    assert caught.value.__suppress_context__  # the stand-in's own message, which may hold a value, is not shown with it


def test_a_class_named_as_no_route_counts_with_its_subclasses():
    class Gone(KeyError):
        pass

    def route(case):
        raise Gone(MARKER)

    with pytest.raises(ChangeError, match="no answer"):
        go({}, route, no_route=(KeyError,))


@pytest.mark.parametrize("error", [ValueError(MARKER), LookupError(MARKER), RuntimeError(MARKER), NoFixture(MARKER)],
                         ids=lambda e: type(e).__name__)
def test_any_other_failure_of_the_route_function_passes_through_unchanged(error):
    def route(case):
        raise error

    with pytest.raises(type(error)) as caught:
        go({}, route, no_route=(KeyError,))
    assert caught.value is error


def test_no_class_named_as_no_route_means_every_failure_passes_through():
    with pytest.raises(NoFixture):
        go(WILL, table((CASE, RESULT)), no_route=())


@pytest.mark.parametrize("answer", [None, {}, RESULT.model_dump(mode="json"), MARKER, CASE])
def test_an_answer_that_is_not_a_result_is_a_type_error_that_repeats_nothing(answer):
    with pytest.raises(TypeError) as caught:
        go({}, lambda case: answer)
    assert MARKER not in str(caught.value)


@pytest.mark.parametrize("arguments", [
    None, [], "will=yes", '{"will": "yes"}', {"bank": "sbi"}, {"will": "maybe"}, {"accounts": [{"account_id": "nope", "nominee": "yes"}]},
])
def test_arguments_that_cannot_be_used_are_refused_before_the_rules_are_asked(arguments):
    route = table((CASE, RESULT))
    with pytest.raises(ChangeError):
        go(arguments, route)
    assert route.calls == []


def test_neither_the_case_nor_the_base_nor_the_arguments_are_changed():
    arguments = {"will": "yes", "accounts": [{"account_id": SBI, "nominee": "yes"}]}
    kept = copy.deepcopy(arguments), CASE.model_dump(mode="json"), RESULT.model_dump(mode="json")
    go(arguments, lambda case: AFTER.model_copy(deep=True))
    assert (arguments, CASE.model_dump(mode="json"), RESULT.model_dump(mode="json")) == kept

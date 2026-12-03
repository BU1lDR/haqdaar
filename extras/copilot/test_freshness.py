"""The copilot's second tool, source_freshness: which sources an answer rests on, and what the daily read says about each of them.

The model is told nothing a date or a figure could be taken from, and routes.py drops its words whenever the tool ran: the days come from
the daily read's status in the app's own words (extras/stamps.py), never from the model. This file pins the parts that make the list: the
tool's declaration and its fixed reply, which sources an answer rests on (checked against a second way of finding them: a regex over the
result's JSON text), and the line each source gets."""
import json
import re

import pytest

from contract.fixtures import FIXTURES
from extras import stamps
from extras.copilot import explain, freshness, tools

CITATION = re.compile(r'\{"passage_id":"([^"]+)","source":"([^"]+)","source_title":"((?:[^"\\]|\\.)*)"')

SBI_FORMS = "State Bank of India, Revised Deceased Claim Forms for Deposits and Safe Deposit Lockers (Annex I-A to I-E)"
ICICI_POLICY = "ICICI Bank, Customer Service Policy - Deceased Depositors Policy along with Nomination Rules"
ICICI_ANNEX_1 = "ICICI Bank, Annex 1 (claim form for accounts with nominee / survivorship clause)"
RBI_PAGE = "Reserve Bank of India (Commercial Banks - Responsible Business Conduct) Directions, 2025, RBI/2025-26/170 (Updated as on October 1, 2026)"

STATUS = {
    "live": {
        "sbi-forms": {"date": "2026-12-03", "bad": ["sbi.i-a.1"], "unread": ["sbi.i-b.2"]},
        "hdfc-i-b": {"date": "2026-12-02", "bad": [], "unread": []},
    },
    "hand": {
        "icici-policy": {"date": "2026-12-01", "how": "copy"},
        "rbi-170md-web-page": {"date": "2026-12-03", "how": "page"},
    },
    "titles": {},
}
NO_CHECK = {"en": stamps.none("en"), "hi": stamps.none("hi")}


def by_text(result):
    """{source: (title, [passage ids])} by a second route: a regex over the JSON text, in order of first appearance."""
    text = json.dumps(result.model_dump(mode="json"), ensure_ascii=False, separators=(",", ":"))
    order = {}
    for passage, source, title in CITATION.findall(text):
        entry = order.setdefault(source, (json.loads(f'"{title}"'), []))
        if passage not in entry[1]:
            entry[1].append(passage)
    return order


def citation(passage, source, title="A source"):
    return {"passage_id": passage, "source": source, "source_title": title, "locator": "1", "as_of": None}


def record(*citations):
    return {"assumed": {}, "diff": {"accounts": []}, "citations": list(citations)}


class Dumped:
    """Stands in for a CaseResult: all `cited` asks of its first argument is the JSON-shaped dump."""

    def __init__(self, data):
        self.data = data

    def model_dump(self, mode):
        assert mode == "json"
        return self.data


# ---- the tool as the model sees it ------------------------------------------------------------------------------------------------

def test_the_tool_has_a_name_of_its_own_and_takes_nothing():
    assert freshness.TOOL_NAME == "source_freshness" and freshness.TOOL_NAME != tools.TOOL_NAME
    spec = freshness.tool_spec()
    assert spec == {"name": "source_freshness", "description": freshness.DESCRIPTION,
                    "input_schema": {"type": "object", "properties": {}, "additionalProperties": False}}
    spec["input_schema"]["properties"]["x"] = 1  # whoever changes the copy it was given changes nobody else's
    assert freshness.tool_spec()["input_schema"] == {"type": "object", "properties": {}, "additionalProperties": False}


@pytest.mark.parametrize("text", [freshness.DESCRIPTION, freshness.CONTENT], ids=["description", "content"])
def test_what_the_model_reads_about_the_tool_holds_no_date_and_no_figure(text):
    assert isinstance(text, str) and text and text.isascii() and text == text.strip()
    assert not re.search("[0-9]", text) and explain._figures(text) == set()


def test_the_model_is_told_not_to_say_whether_anything_is_current():
    content = json.loads(freshness.CONTENT)  # the tool's reply is JSON, like the route tool's
    assert isinstance(content, dict) and content
    assert "Do not say" in freshness.CONTENT and "current" in freshness.CONTENT
    assert "does not say whether anything is current" in freshness.DESCRIPTION


def test_the_model_is_told_that_the_app_shows_the_days_in_its_own_words():
    listed = json.loads(freshness.CONTENT)["listed"]  # what the model reads in place of the list: that the app, not it, shows the days
    assert "app shows" in listed and "last checked" in listed and "own words" in listed


# ---- which sources an answer rests on ------------------------------------------------------------------------------------------------

@pytest.mark.parametrize("name", list(FIXTURES))
def test_the_sources_are_the_ones_the_citations_name_in_the_order_they_first_appear(name):
    _, result = FIXTURES[name]
    expected = by_text(result)
    got = freshness.cited(result, [])
    assert len(expected) >= 3
    assert got == expected
    assert list(got) == list(expected)  # a dict compares equal in any order, and the order is the list the page shows


def test_the_scenarios_add_their_own_sources_after_those_of_the_case():
    _, result = FIXTURES["nominee_icici"]
    base = by_text(result)
    got = freshness.cited(result, [record(
        citation("new.1", "new-source", "A new source"),
        citation("icici.annex1.other", "icici-annex-1", "A title that is not the first"),
        citation("new.1", "new-source", "A new source"),
    )])
    assert list(got) == [*base, "new-source"]
    assert got["new-source"] == ("A new source", ["new.1"])
    assert got["icici-annex-1"] == (base["icici-annex-1"][0], [*base["icici-annex-1"][1], "icici.annex1.other"])


@pytest.mark.parametrize("data, expected", [
    ({"a": [{"x": citation("p.1", "s-1", "One")}, [citation("p.2", "s-1", "Other")]]}, {"s-1": ("One", ["p.1", "p.2"])}),
    ([citation("p.1", "s-1", "One"), citation("p.1", "s-1", "One")], {"s-1": ("One", ["p.1"])}),
    ({"passage_id": "p.1"}, {}),
    ({"source": "s-1"}, {}),
    ({"passage_id": 5, "source": "s-1"}, {}),
    ({"passage_id": "p.1", "source": ["s-1"]}, {}),
    ({"passage_id": None, "source": None}, {}),
    ({"passage_id": "p.1", "source": "s-1"}, {"s-1": ("s-1", ["p.1"])}),
    ({"passage_id": "p.1", "source": "s-1", "source_title": 7}, {"s-1": ("s-1", ["p.1"])}),
    ({"passage_id": "p.1", "source": "s-1", "source_title": "  "}, {"s-1": ("s-1", ["p.1"])}),
    ("passage_id", {}),
    (None, {}),
    ({}, {}),
], ids=["nested", "twice", "no source", "no passage", "passage is a number", "source is a list", "both none", "no title", "title is a number",
        "title is blank", "text", "none", "empty"])
def test_a_citation_is_a_mapping_with_a_passage_and_a_source_and_nothing_else_is(data, expected):
    assert freshness.cited(Dumped(data), []) == expected


def test_what_a_scenario_holds_that_is_not_a_citation_adds_no_source():
    got = freshness.cited(Dumped({}), [None, 5, "x", {"citations": "no"}, {"citations": [None, {"passage_id": "p.1"}]}, record(citation("p.2", "s-2"))])
    assert got == {"s-2": ("A source", ["p.2"])}


# ---- the line for one source ------------------------------------------------------------------------------------------------

@pytest.mark.parametrize("source, passages, expected", [
    ("hdfc-i-b", ["hdfc.i-b.title", "hdfc.i-b.6"], ("stamp.found", "2026-12-02")),
    ("sbi-forms", ["sbi.i-b.1"], ("stamp.found", "2026-12-03")),
    ("sbi-forms", ["sbi.i-b.1", "sbi.i-a.1"], ("stamp.missing", "2026-12-03")),
    ("sbi-forms", ["sbi.i-a.1", "sbi.i-b.2"], ("stamp.missing", "2026-12-03")),
    ("sbi-forms", ["sbi.i-b.1", "sbi.i-b.2"], None),
    ("sbi-forms", ["sbi.i-b.2"], None),
    ("icici-policy", ["icici.policy.1", "icici.policy.2"], ("stamp.hand.copy", "2026-12-01")),
    ("rbi-170md-web-page", ["rbi.283"], ("stamp.hand.page", "2026-12-03")),
    ("hdfc-policy", ["hdfc.policy.5.i.d"], None),
    ("hdfc-i-b", [], None),
], ids=["found", "one passage found", "one not found", "not found beats not judged", "one not judged", "all not judged", "by hand: copy",
        "by hand: page", "no check", "no passages"])
def test_a_source_is_as_well_checked_as_its_least_checked_passage(source, passages, expected):
    assert freshness.line_for(STATUS, source, passages) == expected


@pytest.mark.parametrize("status", [None, "live", 5, [], {}, {"live": 5, "hand": "x"}, {"live": {"hdfc-i-b": {"date": "yesterday", "bad": [], "unread": []}}}])
def test_a_status_that_is_not_one_leaves_nothing_to_say(status):
    assert freshness.line_for(status, "hdfc-i-b", ["hdfc.i-b.6"]) is None


# ---- the list ------------------------------------------------------------------------------------------------

def test_each_source_gets_its_own_line_in_both_languages():
    _, result = FIXTURES["nominee_icici"]
    assert freshness.report(STATUS, result, []) == [
        {"title": ICICI_POLICY, "text": {"en": "Checked by hand 2026-12-01: same words as the bank's file.",
                                         "hi": stamps.say("stamp.hand.copy", "hi", "2026-12-01")}},
        {"title": RBI_PAGE, "text": {"en": "Checked by hand 2026-12-03: the page shows the same date and version.",
                                     "hi": stamps.say("stamp.hand.page", "hi", "2026-12-03")}},
        {"title": ICICI_ANNEX_1, "text": {"en": "No recent check on record.", "hi": stamps.NONE["hi"]}},
    ]


def test_a_source_the_daily_read_did_not_find_says_so_and_the_others_keep_their_own_lines():
    _, result = FIXTURES["two_banks_no_nominee"]
    status = {"live": {"sbi-forms": {"date": "2026-12-03", "bad": ["sbi.i-b.6"], "unread": []},
                       "hdfc-i-b": {"date": "2026-12-02", "bad": [], "unread": []}},
              "hand": {"rbi-170md-web-page": {"date": "2026-12-03", "how": "page"}}}
    got = {item["title"]: item["text"] for item in freshness.report(status, result, [])}
    assert len(got) == 7
    assert got[SBI_FORMS] == {"en": stamps.say("stamp.missing", "en", "2026-12-03"), "hi": stamps.say("stamp.missing", "hi", "2026-12-03")}
    assert got["HDFC Bank, Annex I-B (claim form: cases other than nomination or joint account with survivorship clause)"]["en"] == \
        "Checked 2026-12-02: still in the bank's file."
    assert got[RBI_PAGE]["en"] == "Checked by hand 2026-12-03: the page shows the same date and version."
    assert [t for title, t in got.items() if title.startswith("HDFC Bank, Comprehensive")] == [NO_CHECK]


@pytest.mark.parametrize("status", [None, "live", 5, [], {}, {"live": 5, "hand": "x"}])
def test_a_status_that_is_not_one_leaves_every_source_with_no_check_on_record(status):
    _, result = FIXTURES["two_banks_no_nominee"]
    got = freshness.report(status, result, [])
    assert len(got) == 7 and all(item["text"] == NO_CHECK for item in got)


def test_a_line_holds_a_title_and_its_two_texts_and_nothing_else():
    _, result = FIXTURES["icici_term_deposit_on_threshold"]
    got = freshness.report(STATUS, result, [])
    assert len(got) == 6
    for item in got:
        assert set(item) == {"title", "text"} and set(item["text"]) == {"en", "hi"}
        assert all(isinstance(v, str) and v for v in (item["title"], *item["text"].values()))
    assert json.loads(json.dumps(got, ensure_ascii=False)) == got  # plain data, ready to send


def test_the_scenarios_sources_are_listed_too():
    _, result = FIXTURES["nominee_icici"]
    got = freshness.report(STATUS, result, [record(citation("x.1", "icici-policy", "ignored"), citation("y.1", "hdfc-i-b", "HDFC Annex"))])
    assert [item["title"] for item in got] == [ICICI_POLICY, RBI_PAGE, ICICI_ANNEX_1, "HDFC Annex"]
    assert got[-1]["text"]["en"] == "Checked 2026-12-02: still in the bank's file."

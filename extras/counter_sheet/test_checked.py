"""The day each file was last checked, printed under each clause the sheet cites (the daily read of the sources, on paper).

The sheet is printed and its page has no script, so the lines are written by the server from the daily read's status (Checks.status(), the
same as GET /api/checks), in the words the page uses for its stamps (extras/stamps.py; a test there keeps the two the same). A sheet with no
status, or one that says nothing usable, is the sheet it always was. The sheet never names who read the file."""
import re

import pytest

from contract.citations import collect
from contract.fixtures import FIXTURES
from extras import stamps
from extras.counter_sheet.render import LANGS, render_sheet
from extras.counter_sheet.test_render import printed_for, result_of
from extras.counter_sheet.testdom import parse

DEVANAGARI = re.compile("[\u0900-\u097f]")
CHECKS = {
    "live": {
        "sbi-forms": {"date": "2026-12-03", "bad": [], "unread": []},
        "hdfc-i-b": {"date": "2026-12-02", "bad": ["hdfc.i-b.6"], "unread": ["hdfc.i-b.title"]},
    },
    "hand": {"rbi-170md-web-page": {"date": "2026-12-03", "how": "page"}, "icici-policy": {"date": "2026-12-01", "how": "copy"}},
    "titles": {"sbi-forms": "State Bank of India forms"},
}
NAME = "two_banks_no_nominee"  # plan 1 is SBI (every passage found), plan 2 is HDFC (one passage not found, one the reader could not judge, the rest never read)
LINE = re.compile(r'<p class="cite-checked"[^>]*>.*?</p>\n', re.S)


def clauses(result, lang="en", checks=CHECKS):
    """Every clause the sheets print, as (source, passage, the checked lines under it), sheet by sheet."""
    doc = parse(render_sheet(result, lang, checks))
    out = []
    for sheet, plan in zip(doc.find_all("section", "sheet"), result.plans):
        by_id = {c.passage_id: c for c in printed_for(result, plan)}
        out.append([(by_id[li.attrs["data-passage"]].source, li.attrs["data-passage"], li) for li in sheet.find_all("li", "clause")])
    return out


def lines_in(li):
    return li.find_all("p", "cite-checked")


@pytest.mark.parametrize("lang", LANGS)
@pytest.mark.parametrize("odd", [
    None, {}, {"live": {}, "hand": {}, "titles": {}}, 5, "live", [], {"live": 5, "hand": []},
    {"live": {"sbi-forms": {"date": "<script>", "bad": ["sbi.i-b.6"], "unread": []}}},
    {"live": {"sbi-forms": {"date": "2026-02-30", "bad": ["sbi.i-b.6"], "unread": []}}},
    {"live": {"sbi-forms": {"date": "2026-12-03", "bad": "sbi.i-b.6", "unread": []}}},
    {"hand": {"rbi-170md-web-page": {"date": "2026-12-03", "how": "scan"}}},
])
def test_with_no_checks_or_checks_that_say_nothing_usable_the_sheet_is_the_one_it_always_was(odd, lang):
    for name in sorted(FIXTURES):
        result = result_of(name)
        plain = render_sheet(result, lang)
        assert render_sheet(result, lang, odd) == plain
        assert "cite-checked" not in plain


@pytest.mark.parametrize("lang", LANGS)
def test_the_checked_lines_are_all_the_sheet_gains(lang):
    gained = 0
    for name in sorted(FIXTURES):
        result = result_of(name)
        with_lines = render_sheet(result, lang, CHECKS)
        assert LINE.sub("", with_lines) == render_sheet(result, lang)
        gained += len(LINE.findall(with_lines))
    assert gained > 10  # the checks reach many clauses of the fixtures, so the comparison above was not empty


def test_a_clause_says_the_day_its_file_was_last_checked_in_the_pages_own_words():
    sheets = clauses(result_of(NAME))
    seen = set()
    for sheet in sheets:
        for source, passage, li in sheet:
            want = stamps.stamp_for(CHECKS, source, passage)
            found = lines_in(li)
            if want is None:
                assert found == [], (source, passage)
                continue
            key, day = want
            (line,) = found
            assert line.text() == stamps.say(key, "en", day), (source, passage)
            assert line.attrs["data-state"] == key.split(".")[1]
            seen.add(key)
    assert seen == {"stamp.found", "stamp.missing", "stamp.hand.page"}  # this result reaches three of the four lines


def test_the_english_words_are_these():
    by_passage = {passage: li for sheet in clauses(result_of(NAME)) for _, passage, li in sheet}
    assert lines_in(by_passage["sbi.i-b.6"])[0].text() == "Checked 2026-12-03: still in the bank's file."
    assert lines_in(by_passage["hdfc.i-b.6"])[0].text() == (
        "Checked 2026-12-02: not found in the bank's file. It may have changed. Ask the branch what applies now.")
    assert lines_in(by_passage["rbi.290"])[0].text() == "Checked by hand 2026-12-03: the page shows the same date and version."
    assert [lines_in(by_passage[p]) for p in ("hdfc.i-b.title", "hdfc.policy.5.i.d", "hdfc.i-c.title")] == [[], [], []]


def test_the_line_comes_last_in_its_clause_right_after_the_documents_own_words():
    for sheet in clauses(result_of(NAME)):
        for source, passage, li in sheet:
            tags = [(c.tag, c.classes) for c in li.children if not isinstance(c, str)]
            expected = [("p", ["cite-head"]), ("blockquote", ["cite-text"])]
            if stamps.stamp_for(CHECKS, source, passage):
                expected.append(("p", ["cite-checked"]))
            assert tags == expected, (source, passage)


def test_a_file_not_found_again_is_marked_so_it_can_be_told_apart_in_black_and_white():
    states = {li.attrs["data-passage"]: lines_in(li)[0].attrs["data-state"] for sheet in clauses(result_of(NAME)) for _, _, li in sheet if lines_in(li)}
    assert states["hdfc.i-b.6"] == "missing" and states["sbi.i-b.6"] == "found" and states["rbi.290"] == "hand"


def test_a_hindi_sheet_has_the_same_lines_in_hindi_and_an_english_sheet_has_no_hindi_in_them():
    hindi = clauses(result_of(NAME), "hi")
    english = clauses(result_of(NAME), "en")
    for sheet_hi, sheet_en in zip(hindi, english):
        for (source, passage, li), (_, _, li_en) in zip(sheet_hi, sheet_en):
            want = stamps.stamp_for(CHECKS, source, passage)
            if want is None:
                assert lines_in(li) == [] and lines_in(li_en) == []
                continue
            assert lines_in(li)[0].text() == stamps.say(want[0], "hi", want[1])
            assert DEVANAGARI.search(lines_in(li)[0].text())
            assert not DEVANAGARI.search(lines_in(li_en)[0].text())


@pytest.mark.parametrize("lang", LANGS)
def test_the_sheet_never_says_who_read_the_file(lang):
    for name in sorted(FIXTURES):
        assert "olostep" not in render_sheet(result_of(name), lang, CHECKS).lower()


def test_a_line_is_escaped_like_every_other_string_the_sheet_prints(monkeypatch):
    monkeypatch.setitem(stamps.LINES, "stamp.found", {"en": "<b>{date}</b> <script>x</script>", "hi": "<b>{date}</b>"})
    page = render_sheet(result_of(NAME), "en", CHECKS)
    assert "<script>" not in page and "<b>" not in page
    assert "&lt;b&gt;2026-12-03&lt;/b&gt; &lt;script&gt;x&lt;/script&gt;" in page


def test_a_clause_has_at_most_one_line_however_often_it_is_cited():
    result = result_of(NAME)
    assert len(collect(result.plans[0])) > len({c.passage_id for c in collect(result.plans[0])})  # this fixture cites clauses many times
    for sheet in clauses(result):
        assert all(len(lines_in(li)) <= 1 for _, _, li in sheet)

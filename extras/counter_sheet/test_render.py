"""The sheet renderer: a CaseResult in, one printable HTML document out."""
import re
import typing
from html import escape

import pytest

from contract.citations import cite, collect, passage_text
from contract.docinfo import DOC_INFO
from contract.fixtures import FIXTURES
from contract.models import Citation, Note, NoteKind, Route, Text
from extras.counter_sheet import strings
from extras.counter_sheet.render import render_sheet
from extras.counter_sheet.testdom import parse

DEVANAGARI = re.compile("[ऀ-ॿ]")
NEED_EN = {"required": "Required", "if_applicable": "If it applies to you", "bank_may_ask": "The bank may ask for this"}


def result_of(name):
    return FIXTURES[name][1]


def sheets_of(result, lang="en"):
    doc = parse(render_sheet(result, lang))
    return doc, doc.find_all("section", "sheet")


def branches_of(sheet):
    """The first part of each branch: its title and the papers to bring. What explains it is in mores_of."""
    return sheet.find_all("article", "branch")


def mores_of(sheet):
    """The second part of each branch, printed after the first page: why it applies and what to know."""
    return sheet.find_all("article", "branch-more")


def kids(el):
    """The elements directly inside this one, as (tag, first class)."""
    return [(c.tag, (c.classes or [None])[0]) for c in el.children if not isinstance(c, str)]


def with_branch(result, branch):
    """The first plan of this result, holding only this branch."""
    plan = result.plans[0].model_copy(update={"branches": [branch]})
    return result.model_copy(update={"plans": [plan]})


def test_a_complete_document_with_one_sheet_per_account():
    result = result_of("two_banks_no_nominee")
    html = render_sheet(result, "en")
    assert html.startswith("<!doctype html>")
    doc, sheets = sheets_of(result)
    assert doc.find("html").attrs["lang"] == "en"
    assert doc.find("title").text()
    assert any(m.attrs.get("charset", "").lower() == "utf-8" for m in doc.find_all("meta"))
    assert len(doc.find_all("h1")) == 1
    assert len(sheets) == len(result.plans) == 2
    assert "State Bank of India" in sheets[0].find("h2").text()
    assert "HDFC Bank" in sheets[1].find("h2").text()


def test_the_retrieval_date_is_on_the_page():
    result = result_of("nominee_icici")
    doc, _ = sheets_of(result)
    assert result.corpus_retrieved in doc.find("header").text()


def test_every_sheet_carries_the_banks_policy_notice():
    result = result_of("two_banks_no_nominee")
    policy = next(n for n in result.notes if n.kind == "bank_policy_governs")
    _, sheets = sheets_of(result)
    for sheet in sheets:
        assert policy.text.en in sheet.find("footer", "notice-policy").text()


def test_the_notice_survives_an_engine_that_forgot_it():
    result = result_of("nominee_icici").model_copy(update={"notes": []})
    _, sheets = sheets_of(result)
    notice = sheets[0].find("footer", "notice-policy").text()
    assert "not legal advice" in notice and "current policy governs" in notice


def test_only_english_and_hindi_are_accepted():
    with pytest.raises(ValueError):
        render_sheet(result_of("nominee_icici"), "fr")


def test_every_branch_of_a_plan_is_shown_with_a_title_of_its_own():
    result = result_of("two_banks_no_nominee")
    _, sheets = sheets_of(result)
    for sheet, plan in zip(sheets, result.plans):
        branches = branches_of(sheet)
        assert len(branches) == len(plan.branches) == 2
        titles = [b.find("h3").text() for b in branches]
        assert all(titles) and len(set(titles)) == 2


@pytest.mark.parametrize("lang", ["en", "hi"])
def test_every_route_has_its_own_title_and_the_title_holds_no_figure(lang):
    base = result_of("two_banks_no_nominee")
    titles = set()
    for route in typing.get_args(Route):
        result = with_branch(base, base.plans[0].branches[0].model_copy(update={"route": route}))
        _, sheets = sheets_of(result, lang)
        title = branches_of(sheets[0])[0].find("h3").text()
        assert title and not re.search(r"[0-9]", title)
        assert bool(DEVANAGARI.search(title)) == (lang == "hi")
        titles.add(title)
    assert len(titles) == len(typing.get_args(Route))


def test_the_decision_path_lists_every_condition_and_labels_each_one():
    result = result_of("two_banks_no_nominee")
    _, sheets = sheets_of(result)
    seen = {"met": 0, "unknown": 0}
    for sheet, plan in zip(sheets, result.plans):
        for el, branch in zip(mores_of(sheet), plan.branches):
            assert "Decision path" in [h.text() for h in el.find_all("h4")]
            items = el.find_all("li", "condition")
            assert len(items) == len(branch.conditions)
            for item, cond in zip(items, branch.conditions):
                assert cond.text.en in item.text()
                assert item.classes.count(cond.status) == 1
                assert item.find("span", "status").text() == {"met": "Met", "unknown": "Open question"}[cond.status]
                seen[cond.status] += 1
    assert all(seen.values())


def test_the_hindi_sheet_shows_the_hindi_of_a_condition_and_a_hindi_label():
    result = result_of("nominee_icici")
    _, sheets = sheets_of(result, "hi")
    items = mores_of(sheets[0])[0].find_all("li", "condition")
    for item, cond in zip(items, result.plans[0].branches[0].conditions):
        assert cond.text.hi in item.text()
        assert cond.text.en not in item.text()
        assert DEVANAGARI.search(item.find("span", "status").text())


def test_a_condition_with_no_hindi_shows_the_english_and_says_the_hindi_is_missing():
    result = result_of("nominee_icici")
    branch = result.plans[0].branches[0]
    cond = branch.conditions[0].model_copy(update={"text": Text(en=branch.conditions[0].text.en)})
    result = with_branch(result, branch.model_copy(update={"conditions": [cond]}))
    _, sheets = sheets_of(result, "hi")
    item = mores_of(sheets[0])[0].find("li", "condition")
    assert item.find("span", "no-hi").text()
    assert cond.text.en in item.text()
    assert any(s.attrs.get("lang") == "en" and cond.text.en in s.text() for s in item.find_all("span"))


def test_a_branch_with_no_conditions_has_no_empty_decision_path():
    result = result_of("nominee_icici")
    branch = result.plans[0].branches[0].model_copy(update={"conditions": []})
    _, sheets = sheets_of(with_branch(result, branch))
    assert sheets[0].find_all("li", "condition") == []
    assert "Decision path" not in [h.text() for h in sheets[0].find_all("h4")]


def docs_items(el):
    """The always-needed checklist of one branch (not its optional packages)."""
    return el.find("section", "docs").find_all("li", "item")


def test_every_checklist_item_is_listed_with_its_need_and_the_banks_own_document_names():
    result = result_of("two_banks_no_nominee")
    _, sheets = sheets_of(result)
    for sheet, plan in zip(sheets, result.plans):
        for el, branch in zip(branches_of(sheet), plan.branches):
            items = docs_items(el)
            assert len(items) == len(branch.checklist)
            for item, entry in zip(items, branch.checklist):
                assert item.classes.count(entry.need) == 1
                assert item.find("span", "need").text() == NEED_EN[entry.need]
                for doc in entry.docs:
                    assert doc.name in item.text()
                    assert doc.form is None or doc.form in item.text()


def test_an_item_with_several_documents_says_any_one_of_them_will_do():
    result = result_of("two_banks_no_nominee")
    _, sheets = sheets_of(result)
    branch = result.plans[0].branches[0]
    assert any(len(entry.docs) > 1 for entry in branch.checklist)
    for item, entry in zip(docs_items(branches_of(sheets[0])[0]), branch.checklist):
        marks = item.find_all("span", "any-one")
        if len(entry.docs) > 1:
            assert [m.text() for m in marks] == ["Any one of:"]
            assert len(item.find_all("li", "doc")) == len(entry.docs)
        else:
            assert marks == []


def test_a_document_the_bank_may_ask_for_is_never_shown_as_required():
    result = result_of("two_banks_no_nominee")
    _, sheets = sheets_of(result)
    asked = [i for i in docs_items(branches_of(sheets[0])[1]) if "bank_may_ask" in i.classes]
    assert asked
    for item in asked:
        label = item.find("span", "need").text()
        assert "Required" not in label and "may ask" in label
        assert "required" not in item.classes


def test_every_item_has_a_tick_box_that_a_screen_reader_skips():
    _, sheets = sheets_of(result_of("two_banks_no_nominee"))
    items = [i for b in branches_of(sheets[0]) for i in b.find_all("li", "item")]
    assert items
    for item in items:
        assert item.find("span", "box").attrs["aria-hidden"] == "true"


def test_the_hindi_sheet_names_each_document_in_hindi_beside_the_banks_english_name():
    result = result_of("two_banks_no_nominee")
    _, sheets = sheets_of(result, "hi")
    branch = result.plans[0].branches[0]
    for item, entry in zip(docs_items(branches_of(sheets[0])[0]), branch.checklist):
        assert DEVANAGARI.search(item.find("span", "need").text())
        for doc in entry.docs:
            assert DOC_INFO[doc.key].label.hi in item.text()
            names = [s for s in item.find_all("span", "doc-name") if s.text() == doc.name]
            assert len(names) == 1 and names[0].attrs.get("lang") == "en"


def test_alternatives_are_offered_as_options_of_which_exactly_one_is_needed():
    result = result_of("two_banks_no_nominee")
    _, sheets = sheets_of(result)
    plan = result.plans[0]
    assert [bool(b.alternatives) for b in plan.branches] == [False, True]
    for el, branch in zip(branches_of(sheets[0]), plan.branches):
        sections = el.find_all("section", "packages")
        if not branch.alternatives:
            assert sections == []
            continue
        assert len(sections) == 1
        assert sections[0].find("h4").text() == "Plus one of these options"
        packages = sections[0].find_all("li", "package")
        assert len(packages) == len(branch.alternatives)
        for pkg, items in zip(packages, branch.alternatives):
            assert pkg.find("p", "package-name").text()
            listed = pkg.find_all("li", "item")
            assert len(listed) == len(items)
            for li, entry in zip(listed, items):
                assert li.find("span", "need").text() == NEED_EN[entry.need]
                assert all(doc.name in li.text() for doc in entry.docs)


def with_plan(result, **update):
    """This result, holding only its first plan, with these fields of the plan replaced."""
    plan = result.plans[0].model_copy(update=update)
    return result.model_copy(update={"plans": [plan]})


def note_of(kind, words, hindi=None):
    """A note built without the contract's checks, so a kind that must cite can be shown here with no citation."""
    return Note.model_construct(kind=kind, text=Text(en=words, hi=hindi), citations=[])


def bare(result):
    """This result without the note every result carries on what the branch gives, for the tests that count the notes and
    the clauses for the whole claim."""
    return result.model_copy(update={"notes": [n for n in result.notes if n.kind != "at_the_counter"]})


def printed_for(result, plan):
    """What a sheet prints clauses for: what its account cites and what the notes for the whole claim cite."""
    return [*collect(plan), *collect(result.notes)]


def listed_notes(el, section_class):
    """The notes in one note section of an element, or [] when it has none."""
    found = el.find_all("section", section_class)
    assert len(found) <= 1
    return found[0].find_all("li", "note") if found else []


def test_the_threshold_is_shown_in_the_engines_words_and_says_whose_figure_it_is():
    result = result_of("two_banks_no_nominee")
    _, sheets = sheets_of(result)
    label = {}
    for sheet, plan in zip(sheets, result.plans):
        line = sheet.find("p", "threshold")
        assert plan.threshold.text.en in line.text()
        basis = line.find("span", "basis")
        assert basis.classes.count(plan.threshold.basis) == 1
        label[plan.threshold.basis] = basis.text()
    assert set(label) == {"bank_stated", "rbi_floor"}
    assert "RBI" not in label["bank_stated"]
    assert "RBI" in label["rbi_floor"] and "no figure" in label["rbi_floor"]


def test_the_sheet_never_prints_a_figure_of_its_own_for_the_threshold():
    result = result_of("two_banks_no_nominee")
    threshold = result.plans[0].threshold.model_copy(
        update={"inr": 4242424, "text": Text(en="The limit is in the bank's own words.")}
    )
    doc, _ = sheets_of(with_plan(result, threshold=threshold))
    assert not any(figure in doc.text() for figure in ("4242424", "4,242,424", "42,42,424"))


def test_the_hindi_sheet_words_the_threshold_basis_in_hindi():
    result = result_of("two_banks_no_nominee")
    threshold = result.plans[0].threshold.model_copy(update={"text": Text(en="Stated limit.", hi="बताई गई सीमा।")})
    _, sheets = sheets_of(with_plan(result, threshold=threshold), "hi")
    line = sheets[0].find("p", "threshold")
    assert "बताई गई सीमा।" in line.text() and "Stated limit." not in line.text()
    assert DEVANAGARI.search(line.find("span", "basis").text())


def test_a_plan_with_no_threshold_shows_none():
    _, sheets = sheets_of(result_of("nominee_icici"))
    assert sheets[0].find_all("p", "threshold") == []


def test_plan_notes_are_listed_under_the_account_in_the_engines_words():
    result = result_of("icici_term_deposit_on_threshold")
    _, sheets = sheets_of(result)
    plan = result.plans[0]
    assert len(plan.notes) >= 2
    shown = listed_notes(sheets[0], "plan-notes")
    assert len(shown) == len(plan.notes)
    for li, note in zip(shown, plan.notes):
        assert li.classes.count(note.kind) == 1
        assert note.text.en in li.text()


def test_branch_notes_are_listed_in_the_details_of_their_own_branch():
    result = result_of("two_banks_no_nominee")
    _, sheets = sheets_of(result)
    plan = result.plans[0]
    assert all(b.notes for b in plan.branches)
    for el, branch in zip(mores_of(sheets[0]), plan.branches):
        shown = listed_notes(el, "branch-notes")
        assert len(shown) == len(branch.notes)
        for li, note in zip(shown, branch.notes):
            assert li.classes.count(note.kind) == 1
            assert note.text.en in li.text()


def test_no_note_section_is_printed_when_there_is_no_note():
    base = bare(result_of("nominee_icici"))
    branch = base.plans[0].branches[0].model_copy(update={"notes": []})
    _, sheets = sheets_of(with_plan(base, notes=[], branches=[branch]))
    assert sheets[0].find_all("section", "plan-notes") == []
    assert sheets[0].find_all("section", "branch-notes") == []
    assert sheets[0].find_all("section", "case-notes") == []


@pytest.mark.parametrize("kind", typing.get_args(NoteKind))
def test_a_note_of_every_kind_is_shown_on_the_plan_and_on_the_branch(kind):
    base = result_of("nominee_icici")
    branch = base.plans[0].branches[0].model_copy(update={"notes": [note_of(kind, f"Branch words, {kind}.")]})
    _, sheets = sheets_of(with_plan(base, notes=[note_of(kind, f"Plan words, {kind}.")], branches=[branch]))
    (plan_li,) = listed_notes(sheets[0], "plan-notes")
    (branch_li,) = listed_notes(mores_of(sheets[0])[0], "branch-notes")
    assert plan_li.classes.count(kind) == 1 and f"Plan words, {kind}." in plan_li.text()
    assert branch_li.classes.count(kind) == 1 and f"Branch words, {kind}." in branch_li.text()


def test_a_note_in_hindi_shows_the_hindi_and_one_without_says_the_hindi_is_missing():
    base = result_of("nominee_icici")
    notes = [note_of("not_stated", "English words.", "हिंदी शब्द।"), note_of("not_stated", "Only English here.")]
    _, sheets = sheets_of(with_plan(base, notes=notes), "hi")
    first, second = listed_notes(sheets[0], "plan-notes")
    assert "हिंदी शब्द।" in first.text() and "English words." not in first.text()
    assert "Only English here." in second.text() and second.find("span", "no-hi").text()


@pytest.mark.parametrize("lang", ["en", "hi"])
def test_a_branch_note_that_cites_two_different_sources_points_at_both_clauses_and_has_no_hindi_to_show(lang):
    base = result_of("two_banks_no_nominee")
    first = collect(base.plans[0])[0]
    second = next(c for c in collect(base.plans[1]) if c.source != first.source)
    note = Note(kind="sources_differ", text=Text(en="The two sources name different papers."), citations=[first, second])
    _, sheets = sheets_of(with_branch(base, base.plans[0].branches[0].model_copy(update={"notes": [note]})), lang)
    (li,) = listed_notes(mores_of(sheets[0])[0], "branch-notes")
    assert li.classes.count("sources_differ") == 1
    assert len(set(numbers_in(li))) == 2
    assert behind(li, sheets[0]) == {first.passage_id, second.passage_id}
    assert bool(li.find_all("span", "no-hi")) == (lang == "hi")


def test_case_level_notes_other_than_the_policy_notice_are_shown_on_every_sheet():
    base = bare(result_of("two_banks_no_nominee"))
    extra = note_of("out_of_scope", "A current account is not covered here.")
    _, sheets = sheets_of(base.model_copy(update={"notes": [*base.notes, extra]}))
    for sheet in sheets:
        (li,) = listed_notes(sheet, "case-notes")
        assert li.classes.count("out_of_scope") == 1 and extra.text.en in li.text()
        assert "current policy governs" in sheet.find("footer", "notice-policy").text()
    _, plain = sheets_of(base)
    assert all(listed_notes(sheet, "case-notes") == [] for sheet in plain)


def test_a_sheet_reads_page_one_then_the_details():
    """Page one: account, limit, the account's notes, each branch's papers to bring, the notice. Then, on a page of their own:
    each branch's reasons and notes, the notes for the whole claim, the clauses."""
    base = result_of("icici_term_deposit_on_threshold")
    extra = note_of("out_of_scope", "A current account is not covered here.")
    _, sheets = sheets_of(base.model_copy(update={"notes": [*base.notes, extra]}))
    n = len(base.plans[0].branches)
    assert kids(sheets[0]) == [("h2", None), ("p", "threshold"), ("section", "plan-notes"), *[("article", "branch")] * n] + [
        ("footer", "notice-policy"),
        ("section", "details"),
    ]
    (details,) = sheets[0].find_all("section", "details")
    assert kids(details) == [*[("article", "branch-more")] * n, ("section", "case-notes"), ("section", "clauses")]


# What explains the papers (why a branch applies, what to know, where it is written) is not on page one.
AFTER_PAGE_ONE = (
    ("li", "condition"), ("p", "based-on"), ("section", "path"), ("section", "branch-notes"),
    ("section", "case-notes"), ("section", "clauses"), ("li", "clause"), ("blockquote", None),
)


@pytest.mark.parametrize("name", sorted(FIXTURES))
def test_page_one_holds_the_papers_to_bring_and_nothing_that_explains_them(name):
    _, sheets = sheets_of(result_of(name))
    for sheet in sheets:
        (details,) = sheet.find_all("section", "details")
        assert sum(len(docs_items(b)) for b in branches_of(sheet)) > 0
        for tag, cls in AFTER_PAGE_ONE:
            assert len(details.find_all(tag, cls)) == len(sheet.find_all(tag, cls)), f"{name}: <{tag}> {cls} is on page one"
        assert any(details.find_all(tag, cls) for tag, cls in AFTER_PAGE_ONE)  # the check looked at something
        assert details.find_all("p", "threshold") == [] and details.find_all("section", "plan-notes") == []


def test_a_claim_on_hold_is_said_on_page_one():
    """A court order stops the claim, so a page handed over alone must not leave it out."""
    note = note_of("claim_on_hold", "A court order restrains the claim.")
    _, sheets = sheets_of(with_plan(result_of("nominee_icici"), notes=[note]))
    assert len(sheets[0].find_all("section", "details")) == 1  # the sheet does have a second part
    (hold,) = sheets[0].find_all("li", "claim_on_hold")
    assert not any("details" in a.classes for a in hold.ancestors())


@pytest.mark.parametrize("lang", ["en", "hi"])
def test_each_branch_has_a_details_part_that_repeats_its_title_without_an_id_or_a_label(lang):
    for name in sorted(FIXTURES):
        result = result_of(name)
        _, sheets = sheets_of(result, lang)
        for sheet, plan in zip(sheets, result.plans):
            fronts, mores = branches_of(sheet), mores_of(sheet)
            assert len(fronts) == len(mores) == len(plan.branches)
            for front, more in zip(fronts, mores):
                title = more.find("h3")
                assert title.text() == front.find("h3").text()
                assert "id" not in title.attrs and "aria-labelledby" not in more.attrs


@pytest.mark.parametrize("lang", ["en", "hi"])
def test_page_one_of_every_sheet_shows_the_retrieval_date_above_the_policy_notice(lang):
    """The notice says the guidance is drawn from the documents retrieved on the date given: that date must be on the same page."""
    result = result_of("two_banks_no_nominee")
    _, sheets = sheets_of(result, lang)
    assert len(sheets) == 2
    for sheet in sheets:
        footer = sheet.find("footer", "notice-policy")
        assert footer.parent is sheet
        assert footer.find_all("p")[0].text() == f"{strings.UI[lang]['retrieved']}: {result.corpus_retrieved}"
        assert len(footer.find_all("p")) == 2


def test_a_branch_with_no_conditions_notes_or_citations_has_no_details_part():
    base = result_of("nominee_icici")
    assert len(mores_of(sheets_of(base)[1][0])) == 1  # an ordinary branch has one
    bare = base.plans[0].branches[0].model_copy(update={"conditions": [], "notes": [], "citations": []})
    _, sheets = sheets_of(with_branch(base, bare))
    assert len(branches_of(sheets[0])) == 1
    assert mores_of(sheets[0]) == []


def test_a_sheet_with_nothing_to_add_after_page_one_prints_no_details_section():
    """An empty section that starts a new page would print a blank page."""
    base = result_of("nominee_icici")
    assert len(sheets_of(base)[1][0].find_all("section", "details")) == 1  # an ordinary sheet has one
    _, sheets = sheets_of(with_plan(bare(base), threshold=None, branches=[], notes=[]))
    assert kids(sheets[0]) == [("h2", None), ("footer", "notice-policy")]


@pytest.mark.parametrize("name", sorted(FIXTURES))
def test_an_english_sheet_holds_no_hindi_text_anywhere(name):
    doc, _ = sheets_of(result_of(name))
    assert not DEVANAGARI.search(doc.text())


# ---- clauses: each statement points at the clauses behind it, and the sheet prints those clauses in the documents' words


def squash(s):
    """Whitespace as the test parser reports it."""
    return " ".join(s.split())


def numbers_in(el):
    """The clause numbers printed beside the statements inside one element, in reading order."""
    return [int(n) for s in el.find_all("span", "cites") for n in re.findall(r"\d+", s.text())]


def clause_ids(sheet):
    """Which passage each printed clause number stands for: {1: 'rbi.283', ...}."""
    return {
        int(re.search(r"\d+", li.find("span", "cite-no").text()).group()): li.attrs["data-passage"]
        for li in sheet.find_all("li", "clause")
    }


def behind(el, sheet):
    """The passages that the markers inside this element lead to."""
    ids = clause_ids(sheet)
    return {ids[n] for n in numbers_in(el)}


def ids_of(citations):
    return {c.passage_id for c in citations}


def check_item(sheet, li, entry):
    """Each document of one checklist item carries markers for that document's own citations."""
    shown = [li] if len(entry.docs) == 1 else li.find_all("li", "doc")
    assert len(shown) == len(entry.docs)
    for el, doc in zip(shown, entry.docs):
        assert behind(el, sheet) == ids_of(doc.citations)


def check_notes(sheet, shown, notes):
    assert len(shown) == len(notes)
    for li, note in zip(shown, notes):
        assert behind(li, sheet) == ids_of(note.citations)


def test_every_statement_has_markers_for_the_clauses_behind_it_and_only_those():
    for name in sorted(FIXTURES):
        result = result_of(name)
        _, sheets = sheets_of(result)
        for sheet, plan in zip(sheets, result.plans):
            if plan.threshold:
                assert behind(sheet.find("p", "threshold"), sheet) == ids_of(plan.threshold.citations)
            check_notes(sheet, listed_notes(sheet, "plan-notes"), plan.notes)
            assert len(branches_of(sheet)) == len(mores_of(sheet)) == len(plan.branches)
            for el, more, branch in zip(branches_of(sheet), mores_of(sheet), plan.branches):
                based_on = more.find("p", "based-on")
                assert based_on.text().startswith("Based on:")
                assert behind(based_on, sheet) == ids_of(branch.citations)
                for li, cond in zip(more.find_all("li", "condition"), branch.conditions):
                    assert behind(li, sheet) == ids_of(cond.citations)
                for li, entry in zip(docs_items(el), branch.checklist):
                    check_item(sheet, li, entry)
                for pkg, items in zip(el.find_all("li", "package"), branch.alternatives):
                    for li, entry in zip(pkg.find_all("li", "item"), items):
                        check_item(sheet, li, entry)
                check_notes(sheet, listed_notes(more, "branch-notes"), branch.notes)


def test_clause_numbers_run_from_one_in_reading_order_and_start_again_on_every_sheet():
    for name in sorted(FIXTURES):
        _, sheets = sheets_of(result_of(name))
        for sheet in sheets:
            ids = clause_ids(sheet)
            assert ids  # every fixture cites something, so every sheet prints clauses
            assert sorted(ids) == list(range(1, len(ids) + 1))
            assert [ids[k] for k in sorted(ids)] == [li.attrs["data-passage"] for li in sheet.find_all("li", "clause")]
            first_seen = []
            for n in numbers_in(sheet):
                if n not in first_seen:
                    first_seen.append(n)
            assert first_seen == list(range(1, len(ids) + 1))
            for marker in sheet.find_all("span", "cites"):
                shown = [int(n) for n in re.findall(r"\d+", marker.text())]
                assert shown == sorted(set(shown))


def test_each_sheet_lists_exactly_the_clauses_its_account_cites_and_each_one_once():
    for name in sorted(FIXTURES):
        result = result_of(name)
        _, sheets = sheets_of(result)
        for sheet, plan in zip(sheets, result.plans):
            printed = [li.attrs["data-passage"] for li in sheet.find_all("li", "clause")]
            assert len(printed) == len(set(printed))
            assert set(printed) == ids_of(printed_for(result, plan))
            assert sheet.find("section", "clauses").find("h3").text() == "Clauses cited"
            assert len(sheet.find("section", "clauses").find("ol", "clause-list").find_all("li", "clause")) == len(printed)
    plan = result_of("two_banks_no_nominee").plans[0]
    assert len(collect(plan)) > len(ids_of(collect(plan)))  # this fixture really does cite one clause many times


def test_each_clause_shows_its_source_where_in_it_and_the_documents_own_words():
    for name in sorted(FIXTURES):
        result = result_of(name)
        _, sheets = sheets_of(result)
        for sheet, plan in zip(sheets, result.plans):
            by_id = {c.passage_id: c for c in printed_for(result, plan)}
            printed = sheet.find_all("li", "clause")
            assert len(printed) == len(by_id)
            for li in printed:
                c = by_id[li.attrs["data-passage"]]
                assert li.find("span", "cite-source").text() == squash(c.source_title)
                assert li.find("span", "cite-locator").text() == squash(c.locator)
                assert li.find("blockquote").text() == squash(passage_text(c.passage_id))
                number, when = li.find("span", "cite-no").text(), li.find("span", "cite-asof").text()
                assert li.find("p", "cite-head").text() == f"{number} {squash(c.source_title)}, {squash(c.locator)} ({when})"


def test_a_clause_says_as_of_its_date_and_when_the_document_has_none_says_when_it_was_retrieved():
    seen = set()
    for name in sorted(FIXTURES):
        result = result_of(name)
        _, sheets = sheets_of(result)
        for sheet, plan in zip(sheets, result.plans):
            by_id = {c.passage_id: c for c in printed_for(result, plan)}
            for li in sheet.find_all("li", "clause"):
                c = by_id[li.attrs["data-passage"]]
                label = li.find("span", "cite-asof").text()
                if c.as_of:
                    assert label == f"as of {c.as_of}"
                else:
                    assert label == f"no date on the document; retrieved on {result.corpus_retrieved}"
                seen.add(bool(c.as_of))
    assert seen == {True, False}


def test_the_hindi_sheet_words_the_date_in_hindi_and_keeps_the_documents_own_words_in_english():
    result = result_of("two_banks_no_nominee")
    _, sheets = sheets_of(result, "hi")
    by_id = {c.passage_id: c for c in printed_for(result, result.plans[1])}
    seen = set()
    for li in sheets[1].find_all("li", "clause"):
        c = by_id[li.attrs["data-passage"]]
        label = li.find("span", "cite-asof").text()
        assert DEVANAGARI.search(label) and (c.as_of or result.corpus_retrieved) in label
        seen.add(bool(c.as_of))
        for el in (li.find("span", "cite-source"), li.find("span", "cite-locator"), li.find("blockquote")):
            assert el.attrs.get("lang") == "en"
        assert not DEVANAGARI.search(li.find("blockquote").text())
    assert seen == {True, False}
    assert DEVANAGARI.search(sheets[1].find("section", "clauses").find("h3").text())
    based_on = sheets[1].find_all("p", "based-on")
    assert len(based_on) == 2
    for p in based_on:  # the words before the markers, not the spoken word inside them, must be Hindi
        label = p.text().replace(p.find("span", "cites").text(), "").strip()
        assert DEVANAGARI.search(label) and not re.search("[A-Za-z]", label)


@pytest.mark.parametrize("lang", ["en", "hi"])
def test_a_marker_says_what_it_points_at_for_a_screen_reader(lang):
    _, sheets = sheets_of(result_of("nominee_icici"), lang)
    marker = sheets[0].find_all("span", "cites")[0]
    word = marker.find("span", "sr-only").text()
    assert word and bool(DEVANAGARI.search(word)) == (lang == "hi")


def test_a_citation_on_a_whole_claim_note_is_listed_on_every_sheet():
    base = bare(result_of("two_banks_no_nominee"))
    note = Note(kind="term_deposit_premature", text=Text(en="Ask about closing early."), citations=[cite("rbi.296")])
    _, sheets = sheets_of(base.model_copy(update={"notes": [*base.notes, note]}))
    for sheet in sheets:
        (li,) = listed_notes(sheet, "case-notes")
        assert behind(li, sheet) == {"rbi.296"}


def test_every_sheet_carries_the_note_on_what_the_branch_gives_with_the_clause_behind_it():
    for name in sorted(FIXTURES):
        _, sheets = sheets_of(result_of(name))
        for sheet in sheets:
            (li,) = [li for li in listed_notes(sheet, "case-notes") if "at_the_counter" in li.classes]
            assert behind(li, sheet) == {"rbi.317"} and "acknowledgment" in li.text()


def test_a_sheet_that_cites_nothing_prints_no_clause_list_and_no_marker():
    base = bare(result_of("nominee_icici"))
    result = with_plan(base, threshold=None, branches=[], notes=[note_of("not_stated", "Nothing is stated.")])
    _, sheets = sheets_of(result)
    assert sheets[0].find_all("section", "clauses") == []
    assert sheets[0].find_all("span", "cites") == []


def test_a_statement_that_cites_one_clause_twice_prints_its_number_once():
    base = result_of("nominee_icici")
    branch = base.plans[0].branches[0]
    cond = branch.conditions[0]
    twice = cond.model_copy(update={"citations": [cond.citations[0]] * 2})
    _, sheets = sheets_of(with_branch(base, branch.model_copy(update={"conditions": [twice, *branch.conditions[1:]]})))
    assert len(numbers_in(mores_of(sheets[0])[0].find_all("li", "condition")[0])) == 1


def test_a_branch_with_no_citations_prints_no_based_on_line():
    base = result_of("nominee_icici")
    branch = base.plans[0].branches[0].model_copy(update={"citations": []})
    _, sheets = sheets_of(with_branch(base, branch))
    assert sheets[0].find_all("p", "based-on") == []


def test_clause_text_is_escaped_whatever_the_corpus_holds(monkeypatch):
    hostile = '<script>alert(1)</script> & "q" <b>'
    monkeypatch.setattr("extras.counter_sheet.render.passage_text", lambda passage_id: hostile)
    html = render_sheet(result_of("nominee_icici"), "en")
    assert "<script" not in html and "<b>" not in html
    assert "&lt;script&gt;alert(1)&lt;/script&gt; &amp; &quot;q&quot; &lt;b&gt;" in html
    assert parse(html).find_all("blockquote")[0].text() == hostile


def test_a_citation_to_a_passage_that_does_not_exist_stops_the_sheet_instead_of_printing_it():
    base = result_of("nominee_icici")
    nowhere = Citation.model_construct(passage_id="nowhere.1", source="x", source_title="x", locator="x", as_of=None)
    branch = base.plans[0].branches[0]
    cond = branch.conditions[0].model_copy(update={"citations": [nowhere]})
    with pytest.raises(KeyError):
        render_sheet(with_branch(base, branch.model_copy(update={"conditions": [cond]})), "en")


# Escaping. The contract refuses markup in a Text, a name or a title, so a validated result cannot carry any. These tests
# go round that check (model_copy and model_construct do not validate) to show the renderer does not rely on it.
HOSTILE = "<u data-x=\"{name}\">&amp; ' \"</u>"


def hostile_maker():
    """Strings that would become markup if ever printed as they are, each one named after the field it sits in."""
    raws = {}

    def make(name):
        raws[name] = HOSTILE.format(name=name)
        return raws[name]

    return make, raws


def hostile_result(make):
    """A real fixture whose every free-text field holds make(<field name>). The structure stays the real one."""
    base = result_of("icici_term_deposit_on_threshold")
    plan = base.plans[0]
    first, second = plan.branches

    def text(name):
        return Text.model_construct(en=make(name + ".en"), hi=make(name + ".hi"))

    def notes(name, old):
        return [
            n.model_copy(update={"kind": make(f"{name}{k}.kind"), "text": text(f"{name}{k}")}) for k, n in enumerate(old)
        ]

    def cited(name, as_of):
        return Citation.model_construct(
            passage_id=make(name + ".id"), source="src", source_title=make(name + ".title"),
            locator=make(name + ".locator"), as_of=as_of,
        )

    def item(name, it):
        docs = [
            d.model_copy(update={"name": make(f"{name}d{k}.name"), "form": make(f"{name}d{k}.form")})
            for k, d in enumerate(it.docs)
        ]
        return it.model_copy(update={"docs": docs})

    def branch(name, b, **more):
        return b.model_copy(update={
            "conditions": [c.model_copy(update={"text": text(f"{name}c{k}")}) for k, c in enumerate(b.conditions)],
            "checklist": [item(f"{name}i{k}", it) for k, it in enumerate(b.checklist)],
            "alternatives": [
                [item(f"{name}a{j}i{k}", it) for k, it in enumerate(alt)] for j, alt in enumerate(b.alternatives)
            ],
            "notes": notes(f"{name}n", b.notes),
            **more,
        })

    limit = plan.threshold.model_copy(update={"text": text("limit"), "citations": [cited("cite-a", make("cite-a.asof"))]})
    hostile_plan = plan.model_copy(update={
        "account_id": make("account"),
        "threshold": limit,
        "notes": notes("pn", plan.notes),
        "branches": [branch("b1", first, citations=[cited("cite-b", None)]), branch("b2", second)],
    })
    policy = next(n for n in base.notes if n.kind == "bank_policy_governs")
    claim = Note.model_construct(kind=make("claim.kind"), text=text("claim"), citations=[])
    return base.model_copy(update={
        "corpus_retrieved": make("retrieved"),
        "plans": [hostile_plan],
        "notes": [policy.model_copy(update={"text": text("policy")}), claim],
    })


def shape(doc):
    """Which tags and attribute names a page uses, with how many of each: injected markup would change it."""
    nodes = doc.find_all()
    return sorted(n.tag for n in nodes), sorted(a for n in nodes for a in n.attrs)


@pytest.mark.parametrize("lang", ["en", "hi"])
def test_text_held_by_the_result_never_becomes_markup(monkeypatch, lang):
    make, raws = hostile_maker()
    monkeypatch.setattr("extras.counter_sheet.render.passage_text", lambda passage_id: make("clause.text"))
    html = render_sheet(hostile_result(make), lang)
    # Every field the builder reached: a builder that quietly skipped some would make the loop below prove less.
    assert {"account", "retrieved", "limit.en", "limit.hi", "pn0.kind", "b1c0.en", "b1i0d0.name", "b1i0d0.form"} <= raws.keys()
    assert {"b2a0i0d0.name", "b2n0.kind", "claim.kind", "claim.hi", "policy.en", "cite-a.asof", "cite-a.title"} <= raws.keys()
    assert {"cite-b.id", "cite-b.locator", "clause.text"} <= raws.keys()
    not_shown = ".hi" if lang == "en" else ".en"  # a Text prints in one language only (all of them have both here)
    for name, raw in raws.items():
        assert raw not in html, f"{name} was printed as it is"
        assert name.endswith(not_shown) or escape(raw) in html, f"{name} was not printed, escaped"
    monkeypatch.setattr("extras.counter_sheet.render.passage_text", lambda passage_id: "clause.text")
    plain = render_sheet(hostile_result(lambda name: name), lang)
    assert shape(parse(html)) == shape(parse(plain))


def swap(obj, **fields):
    return obj.model_copy(update=fields)


# Where a value is looked up in a fixed table before it is printed, a value the contract does not allow stops the sheet.
OUTSIDE_THE_VOCABULARY = {
    "bank": lambda plan, br, bad: (swap(plan, bank=bad), br),
    "kind": lambda plan, br, bad: (swap(plan, kind=bad), br),
    "basis": lambda plan, br, bad: (swap(plan, threshold=swap(plan.threshold, basis=bad)), br),
    "route": lambda plan, br, bad: (plan, swap(br, route=bad)),
    "status": lambda plan, br, bad: (plan, swap(br, conditions=[swap(br.conditions[0], status=bad)])),
    "need": lambda plan, br, bad: (plan, swap(br, checklist=[swap(br.checklist[0], need=bad)])),
    "document key": lambda plan, br, bad: (
        plan,
        swap(br, checklist=[swap(br.checklist[0], docs=[swap(br.checklist[0].docs[0], key=bad)])]),
    ),
}


@pytest.mark.parametrize("lang", ["en", "hi"])
@pytest.mark.parametrize("where", OUTSIDE_THE_VOCABULARY)
def test_a_value_the_contract_does_not_allow_stops_the_sheet_instead_of_being_printed(where, lang):
    base = result_of("icici_term_deposit_on_threshold")
    plan, branch = OUTSIDE_THE_VOCABULARY[where](base.plans[0], base.plans[0].branches[0], "<script>x</script>")
    bad = swap(base, plans=[swap(plan, branches=[branch])])
    if (where, lang) == ("document key", "en"):  # the English sheet prints the bank's own name and never reads the key
        assert "<script>" not in render_sheet(bad, lang)
        return
    with pytest.raises(KeyError):
        render_sheet(bad, lang)


def test_a_hindi_document_says_so_in_its_markup_and_in_its_own_words():
    doc, _ = sheets_of(result_of("nominee_icici"), "hi")
    assert doc.find("html").attrs["lang"] == "hi"
    assert DEVANAGARI.search(doc.find("title").text()) and DEVANAGARI.search(doc.find("h1").text())
    assert DEVANAGARI.search(doc.find("header").text())


def test_every_hindi_sheet_says_its_hindi_is_an_unreviewed_draft_and_an_english_sheet_does_not():
    result = result_of("two_banks_no_nominee")
    _, hindi = sheets_of(result, "hi")
    _, english = sheets_of(result, "en")
    assert len(hindi) == len(english) == 2
    for sheet in hindi:
        notice = sheet.find("p", "draft-notice")
        assert [c for c in sheet.children if not isinstance(c, str)][1] is notice  # straight after the heading
        assert DEVANAGARI.search(notice.text())
        gloss = [s for s in notice.find_all("span") if s.attrs.get("lang") == "en"]
        assert len(gloss) == 1 and "draft" in gloss[0].text().lower()
    assert all(s.find_all("p", "draft-notice") == [] for s in english)


# ---- Document structure: what the page asks for, what it may contain, how its parts are labelled -------------------------

# A new tag or attribute has to be added here on purpose. Nothing here can run script, fetch an image or submit a form.
TAGS = {
    "html", "head", "meta", "title", "link", "body", "header", "main", "footer", "section", "article",
    "h1", "h2", "h3", "h4", "p", "ul", "ol", "li", "span", "blockquote",
}
EVERYWHERE = {"class", "lang"}
ONLY_ON = {  # an attribute that belongs to one kind of element
    "meta": {"charset", "name", "content"},
    "link": {"rel", "href"},
    "section": {"aria-labelledby"},
    "article": {"aria-labelledby"},
    "h2": {"id"},
    "h3": {"id"},
    "span": {"aria-hidden"},
    "li": {"data-passage"},
}


@pytest.mark.parametrize("lang", ["en", "hi"])
@pytest.mark.parametrize("name", FIXTURES)
def test_the_page_holds_only_the_tags_and_attributes_listed_above(name, lang):
    doc, _ = sheets_of(result_of(name), lang)
    nodes = doc.find_all()
    assert {"article", "blockquote", "link"} <= {n.tag for n in nodes}  # the sheet was really read
    for n in nodes:
        assert n.tag in TAGS, f"<{n.tag}> is not a tag the sheet uses"
        extra = set(n.attrs) - EVERYWHERE - ONLY_ON.get(n.tag, set())
        assert not extra, f"<{n.tag}> carries {sorted(extra)}"


@pytest.mark.parametrize("lang", ["en", "hi"])
def test_the_head_sets_the_page_width_and_asks_search_engines_to_leave_the_sheet_out(lang):
    doc, _ = sheets_of(result_of("nominee_icici"), lang)
    named = {m.attrs["name"]: m.attrs.get("content") for m in doc.find("head").find_all("meta") if "name" in m.attrs}
    assert named == {"viewport": "width=device-width, initial-scale=1", "robots": "noindex"}


@pytest.mark.parametrize("lang", ["en", "hi"])
def test_the_page_takes_one_stylesheet_from_the_server_that_sent_it_and_nothing_else(lang):
    doc, _ = sheets_of(result_of("nominee_icici"), lang)
    assert [link.attrs for link in doc.find_all("link")] == [{"rel": "stylesheet", "href": "/api/sheet/style.css"}]


@pytest.mark.parametrize("lang", ["en", "hi"])
def test_every_id_is_unique_and_every_label_points_at_the_heading_inside_the_part_it_names(lang):
    doc, sheets = sheets_of(result_of("two_banks_no_nominee"), lang)
    nodes = doc.find_all()
    by_id = {n.attrs["id"]: n for n in nodes if "id" in n.attrs}
    assert by_id and all(by_id)
    assert len(by_id) == sum("id" in n.attrs for n in nodes)  # no id is used twice, so by_id lost none
    labelled = [n for n in nodes if "aria-labelledby" in n.attrs]
    assert len(labelled) == len(sheets) + sum(len(branches_of(s)) for s in sheets)  # every sheet and every branch
    for part in labelled:
        heading = by_id.get(part.attrs["aria-labelledby"])
        assert heading is not None, f"<{part.tag}> is labelled by an id that nothing has"
        assert heading.tag in ("h2", "h3") and heading.parent is part


@pytest.mark.parametrize("lang", ["en", "hi"])
def test_the_retrieval_date_is_labelled_in_the_language_of_the_page(lang):
    result = result_of("nominee_icici")
    doc, _ = sheets_of(result, lang)
    assert doc.find("header").find("p").text() == f"{strings.UI[lang]['retrieved']}: {result.corpus_retrieved}"


def test_english_shown_on_a_hindi_sheet_for_want_of_hindi_is_escaped_too():
    raw = HOSTILE.format(name="english-only")
    claim = Note.model_construct(kind="not_stated", text=Text.model_construct(en=raw, hi=None), citations=[])
    base = result_of("two_banks_no_nominee")
    html = render_sheet(base.model_copy(update={"notes": [*base.notes, claim]}), "hi")
    assert raw not in html and escape(raw) in html
    sheets = parse(html).find_all("section", "sheet")
    assert len(sheets) == 2
    for sheet in sheets:  # a note for the whole claim is on every sheet
        shown = [li for li in sheet.find_all("li", "note") if li.text().startswith(raw)]
        assert len(shown) == 1 and DEVANAGARI.search(shown[0].find("span", "no-hi").text())

"""The print stylesheet and the page agree on class names.

A class the page uses and the stylesheet never mentions prints unstyled, and a rule for a class the page no longer uses is
dead. The page's classes come from real renders, so renaming a class in render.py without the stylesheet fails here.
Not covered: how the rules look. The page count and the printed look are measured in a browser (test_browser.py)."""
import re
from typing import get_args

from contract.fixtures import FIXTURES
from contract.models import NoteKind
from extras.counter_sheet import strings
from extras.counter_sheet.render import LANGS, render_sheet
from extras.counter_sheet.routes import CSS_PATH
from extras.counter_sheet.test_checked import CHECKS
from extras.counter_sheet.test_render import note_of, with_plan
from extras.counter_sheet.testdom import parse

# Classes that come from the engine's data (a condition's status, an item's need, a threshold's basis, a note's kind).
# They are listed from the same tables the renderer reads, so a value no fixture happens to use is still counted.
DATA = set(strings.STATUS) | set(strings.NEED) | set(strings.BASIS) | set(get_args(NoteKind))

# Classes with a rule of their own in the stylesheet.
STYLED = {
    "acct-id", "any-list", "based-on", "basis", "bank_may_ask", "box", "branch", "branch-more", "checklist", "cite-checked",
    "cite-head", "cite-no", "cite-text", "cites", "clause", "clause-list", "clauses", "condition", "conditions", "details",
    "doc-head", "doc-name", "draft-notice", "item", "need", "no-hi", "note", "notes", "notice-policy", "package", "package-list",
    "package-name", "rbi_floor", "required", "sheet", "sr-only", "status", "threshold", "unknown",
}
# Classes the page carries on purpose with no rule: they mark the structure for tests and for anyone restyling the page.
HOOKS = {
    "any-one", "bank_stated", "branch-notes", "case-notes", "cite-asof", "cite-locator", "cite-source", "doc", "doc-form",
    "doc-label", "docs", "if_applicable", "met", "packages", "path", "plan-notes",
} | set(get_args(NoteKind))

PLACEHOLDER = "@page { size: A4; margin: 15mm; }\n"


def read_css():
    return CSS_PATH.read_text(encoding="utf-8")


def strip_comments(css):
    return re.sub(r"/\*.*?\*/", "", css, flags=re.S)


def selector_classes(css):
    """The classes named in selectors. Values (0.85em), comments and at-rule names are not selectors."""
    preludes = re.findall(r"([^{}]+)\{", strip_comments(css))
    return set(re.findall(r"\.([A-Za-z_][\w-]*)", " ".join(preludes)))


def declarations(css, selector):
    """The text inside the rule whose selector is exactly this one, or '' when there is no such rule."""
    found = re.search(r"(?:^|[};])\s*" + re.escape(selector) + r"\s*\{([^}]*)\}", strip_comments(css))
    return re.sub(r"\s+", " ", found.group(1)).strip() if found else ""


def results():
    """Every fixture, plus one result that holds the two things the fixtures leave out: a note for the whole claim,
    and a note with no Hindi wording."""
    every = [result for _, result in FIXTURES.values()]
    base = every[0]
    whole_claim = base.model_copy(update={"notes": [*base.notes, note_of("out_of_scope", "Not covered here.")]})
    no_hindi = with_plan(base, notes=[note_of("not_stated", "The bank does not say.")])
    return [*every, whole_claim, no_hindi]


def emitted():
    found = set()
    for result in results():
        for lang in LANGS:
            for checks in (None, CHECKS):  # the line with the day a file was last checked is on the page only when the server has the daily read
                for node in parse(render_sheet(result, lang, checks)).find_all():
                    found |= set(node.classes)
    return found


def test_the_class_finder_reads_selectors_only():
    css = "/* .fake */ @media screen { a.b, .c-d > .e { margin: 0.85em .5em; font: .x } } .f_g { top: 1.5mm }"
    assert selector_classes(css) == {"b", "c-d", "e", "f_g"}


def test_the_rule_finder_reads_one_rule_and_nothing_else():
    css = "@media screen { .a { x: 1 } } .a + .a { y: 2; z: 3 } .b { w: 4 }"
    assert declarations(css, ".a + .a") == "y: 2; z: 3"
    assert declarations(css, ".c") == ""


def test_every_class_the_page_uses_is_decided_here():
    page = emitted() | DATA
    assert page == STYLED | HOOKS, f"new on the page: {sorted(page - STYLED - HOOKS)}; gone from it: {sorted(STYLED | HOOKS - page)}"


def test_a_class_is_either_styled_or_a_hook_never_both():
    assert STYLED & HOOKS == set()


def test_the_stylesheet_has_a_rule_for_every_styled_class_and_for_no_other():
    named = selector_classes(read_css())
    assert named == STYLED, f"no rule: {sorted(STYLED - named)}; rule for an unstyled class: {sorted(named - STYLED)}"


def test_the_checks_can_fail():
    """The placeholder stylesheet this one replaced names no class at all."""
    assert selector_classes(PLACEHOLDER) == set()
    assert STYLED - selector_classes(PLACEHOLDER) == STYLED


def test_the_stylesheet_loads_nothing_from_elsewhere():
    css = strip_comments(read_css()).lower()
    assert not any(token in css for token in ("url(", "@import", "@font-face", "image-set("))


def test_the_page_is_a4():
    assert "size: A4" in declarations(read_css(), "@page")


def test_each_account_starts_on_its_own_page():
    assert "break-before: page" in declarations(read_css(), ".sheet + .sheet")


def test_the_details_of_an_account_start_on_a_page_of_their_own():
    """Page one is what a family hands over at the counter; the reasons and the clauses follow on the next page."""
    assert "break-before: page" in declarations(read_css(), ".details")


def test_clause_text_keeps_the_documents_own_line_breaks():
    assert "white-space: pre-line" in declarations(read_css(), ".cite-text")


def test_a_file_not_found_again_prints_unlike_the_others_in_black_and_white():
    """On paper there is only weight and a border to tell by: the line for a file whose words were not found again is bold and boxed, the others are plain."""
    plain = declarations(read_css(), ".cite-checked")
    lost = declarations(read_css(), '.cite-checked[data-state="missing"]')
    assert "font-weight: 700" in lost and "border" in lost
    assert plain and "font-weight" not in plain


def test_the_checked_line_stays_with_the_words_it_is_about():
    assert "break-before: avoid" in declarations(read_css(), ".cite-checked")


def test_the_word_for_screen_readers_is_hidden_without_being_removed():
    """display:none or visibility:hidden would take the word out of the reading order as well as off the page."""
    rule = declarations(read_css(), ".sr-only")
    assert rule and "display" not in rule and "visibility" not in rule

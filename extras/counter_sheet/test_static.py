"""What the browser is given for the counter sheet's link, checked by reading the files.

test_browser.py opens the link in a real browser. These checks cover what only the files can show: nothing inline (the
demo's security policy would block it), nothing remote, no storage or HTML-writing calls, a form that posts the two
fields the server reads to a path the sheet router really serves, and a palette that meets the contrast levels it claims.
"""
import re
from urllib.parse import urlencode

import pytest

from contract.fixtures import fixture_route
from extras.counter_sheet import build, strings
from extras.counter_sheet.render import LANGS
from extras.counter_sheet.routes import parse_form
from extras.demo_server import NAME, SHEET_STATIC
from extras.voice.test_static import BARRED, Page, contrast

EXPECTED = ["counter-sheet-link.js", "counter-sheet-link.css", "demo.html", "demo.js", "demo.css", "sheet.css"]
SHIPPED = sorted(path.name for path in SHEET_STATIC.iterdir())
SCRIPTS = [name for name in SHIPPED if name.endswith(".js")]
ELEMENT = "counter-sheet-link"


def read(name):
    return (SHEET_STATIC / name).read_text(encoding="utf-8")


def test_the_link_and_the_demo_page_are_there():
    for name in EXPECTED:
        assert (SHEET_STATIC / name).is_file(), name


def test_every_shipped_file_is_one_the_demo_server_will_serve():
    assert [name for name in SHIPPED if not NAME.fullmatch(name)] == []


@pytest.mark.parametrize("name", SHIPPED)
def test_nothing_reaches_outside_the_page(name):
    found = re.search(r"""\b(?:https?|wss?):|["'(=]\s*//|@import|url\(|@font-face""", read(name))
    assert not found, f"{name} reaches outside the page: {found and found.group(0)!r}"


@pytest.mark.parametrize("name", SCRIPTS)
def test_no_html_writing_storage_or_code_from_text(name):
    source = read(name)
    assert [token for token in BARRED if token in source] == []


# ---- the demo page ----

@pytest.fixture(scope="module")
def page():
    return Page(read("demo.html"))


def test_the_demo_page_has_nothing_inline(page):
    assert page.text["script"].strip() == "" and page.text["style"].strip() == ""
    for tag, attrs in page.tags:
        for key, value in attrs.items():
            assert key != "style" and not key.startswith("on"), f"<{tag} {key}=...> is inline"
            assert not str(value).strip().lower().startswith("javascript:"), f"<{tag} {key}> runs script"


def test_the_demo_page_loads_the_link_and_nothing_else(page):
    scripts, links = page.attrs("script"), page.attrs("link")
    assert all(attrs.get("type") == "module" for attrs in scripts)
    assert all(attrs.get("rel") == "stylesheet" for attrs in links)
    wanted = {attrs.get("src") for attrs in scripts} | {attrs.get("href") for attrs in links}
    assert wanted == {f"{ELEMENT}.js", "demo.js", f"{ELEMENT}.css", "demo.css"}
    for name in wanted:
        assert NAME.fullmatch(name) and (SHEET_STATIC / name).is_file(), name


def test_the_demo_page_is_a_proper_document(page):
    assert page.attrs("html")[0].get("lang") == "en"
    assert any(attrs.get("charset", "").lower() == "utf-8" for attrs in page.attrs("meta"))
    assert any(attrs.get("name") == "viewport" for attrs in page.attrs("meta"))
    assert page.text["title"].strip()
    for tag in ("main", "h1", ELEMENT):
        assert len(page.attrs(tag)) == 1, tag


def test_every_choice_on_the_demo_page_has_a_label(page):
    chosen = {attrs.get("id") for attrs in page.attrs("select")}
    labelled = {attrs.get("for") for attrs in page.attrs("label")}
    assert chosen and None not in chosen and chosen == labelled


# ---- the link ----

def test_the_form_posts_to_a_path_the_sheet_router_serves():
    served = {route.path for route in build({"FEATURE_COUNTER_SHEET": "1"}, fixture_route).routes}
    action = re.search(r"action:\s*'(/[^']*)'", read(f"{ELEMENT}.js"))
    assert action and action.group(1) in served, (action and action.group(1), sorted(served))


def test_the_form_posts_and_opens_the_sheet_in_a_new_tab_cut_off_from_this_one():
    source = read(f"{ELEMENT}.js")
    for wanted in ("method: 'post'", "target: '_blank'", "rel: 'noopener noreferrer'"):
        assert wanted in source, wanted


def test_the_forms_fields_are_exactly_the_two_the_server_reads():
    names = re.findall(r"""type:\s*'hidden',\s*name:\s*'([a-z]+)'""", read(f"{ELEMENT}.js"))
    values = {"case": "{}", "lang": "en"}
    assert sorted(names) == sorted(values), names
    assert parse_form(urlencode({name: values[name] for name in names}).encode("ascii")) == ("{}", "en")


@pytest.mark.parametrize("lang", LANGS)
def test_the_link_names_the_page_it_opens(lang):
    assert strings.UI[lang]["title"].lower() in read(f"{ELEMENT}.js").lower()


def test_every_class_the_link_uses_is_styled_and_every_styled_class_is_used():
    used = set(re.findall(r"(?<![\w-])csl-[a-z][a-z-]*", read(f"{ELEMENT}.js")))
    styled = set(re.findall(r"\.(csl-[a-z][a-z-]*)", read(f"{ELEMENT}.css")))
    assert used and used == styled, f"used, not styled: {sorted(used - styled)}; styled, not used: {sorted(styled - used)}"


# ---- the stylesheet ----

# (text or edge, what it sits on, least ratio): WCAG 2.x AA is 4.5 for text and 3 for the edge of a control and the focus ring.
# The link paints its own background, so the pairs hold on any page that does not override the --csl-* values.
PAIRS = [
    ("--csl-text", "--csl-bg", 4.5),
    ("--csl-muted", "--csl-bg", 4.5),
    ("--csl-primary-text", "--csl-primary-bg", 4.5),
    ("--csl-primary-bg", "--csl-bg", 3),
    ("--csl-border", "--csl-bg", 3),
    ("--csl-focus", "--csl-bg", 3),
]


@pytest.fixture(scope="module")
def css():
    return read(f"{ELEMENT}.css")


@pytest.fixture(scope="module")
def palette(css):
    return dict(re.findall(r"(--csl-[a-z-]+)\s*:\s*(#[0-9a-fA-F]{6})\s*;", css))


@pytest.mark.parametrize("fg, bg, least", PAIRS)
def test_the_palette_meets_the_contrast_it_claims(palette, fg, bg, least):
    assert fg in palette and bg in palette, f"{fg} or {bg} is not defined as #rrggbb"
    ratio = contrast(palette[fg], palette[bg])
    assert ratio >= least, f"{fg} on {bg} is {ratio:.2f}:1, needs {least}:1"


def test_colours_come_only_from_the_palette(css):
    rules = re.sub(r"/\*.*?\*/", "", css, flags=re.S)
    rules = re.sub(r"--csl-[a-z-]+\s*:\s*#[0-9a-fA-F]{6}\s*;", "", rules)
    named = r"white|black|red|green|blue|gray|grey|yellow|orange|purple|navy|teal|silver|maroon"
    found = re.findall(rf"#[0-9a-fA-F]{{3,8}}\b|\b(?:rgba?|hsla?|hwb|lab|lch|oklab|oklch|color|color-mix)\(|\b(?:{named})\b", rules)
    assert found == []


def test_focus_is_drawn_and_never_removed(css):
    assert re.search(r":focus-visible[^{]*\{[^}]*outline\s*:[^;}]*var\(--csl-focus\)", css)
    assert not re.search(r"outline\s*:\s*(none|0)\b", css)


def test_the_hidden_attribute_wins_over_display_rules(css):
    assert re.search(rf"{ELEMENT}\[hidden\][^{{]*\{{[^}}]*display\s*:\s*none\s*!important", css)

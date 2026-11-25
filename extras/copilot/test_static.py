"""What the browser is given for the case copilot panel, checked by reading the files: nothing reaches outside the page,
no text is turned into markup or code, the demo page carries nothing inline, and the colours keep their contrast.
How the panel behaves is tested in web_tests (its reducer and words) and browser_tests (a real browser)."""
import re
from html.parser import HTMLParser

import pytest

from extras.demo_server import NAME, COPILOT_STATIC as STATIC

PANEL = ["case-copilot.js", "case-copilot.css", "controller.js", "strings.js"]
DEMO = ["demo.html", "demo.js", "demo.css"]
SHIPPED = sorted(path.name for path in STATIC.iterdir())
SCRIPTS = [name for name in SHIPPED if name.endswith(".js")]
# Ways to turn text into markup or code, to keep or read data the page should not, or to reach something the page was not given.
BARRED = [
    "innerHTML", "outerHTML", "insertAdjacentHTML", "document.write", "eval(", "new Function", "import(",
    "localStorage", "sessionStorage", "indexedDB", "document.cookie", "XMLHttpRequest", "sendBeacon", "WebSocket",
]


def read(name):
    return (STATIC / name).read_text(encoding="utf-8")


def test_the_panel_and_the_demo_page_are_there():
    assert sorted(PANEL + DEMO) == SHIPPED


def test_nothing_else_is_shipped():
    assert SHIPPED == sorted(PANEL + DEMO)


@pytest.mark.parametrize("name", SHIPPED)
def test_every_shipped_file_is_one_the_demo_server_will_serve(name):
    assert NAME.fullmatch(name)


@pytest.mark.parametrize("name", SHIPPED)
def test_nothing_reaches_outside_the_page(name):
    assert not re.search(r"""\b(?:https?|wss?):|["'(=]\s*//|@import|url\(|@font-face""", read(name))


@pytest.mark.parametrize("name", SCRIPTS)
def test_no_html_writing_storage_or_code_from_text(name):
    source = read(name)
    assert [barred for barred in BARRED if barred in source] == []


def imports(name):
    return re.findall(r"""\bfrom\s+['"]([^'"]+)['"]""", read(name))


def reachable(start):
    seen, todo = set(), [start]
    while todo:
        for specifier in imports(todo.pop()):
            name = specifier.removeprefix("./")
            if name not in seen:
                seen.add(name)
                todo.append(name)
    return seen


@pytest.mark.parametrize("name", SCRIPTS)
def test_scripts_import_only_files_from_their_own_folder(name):
    for specifier in imports(name):
        assert re.fullmatch(r"\./[a-z0-9-]+\.js", specifier), specifier
        assert specifier.removeprefix("./") in SHIPPED, specifier


def test_the_panel_needs_exactly_its_own_scripts():
    assert reachable("case-copilot.js") == {"controller.js", "strings.js"}
    assert reachable("controller.js") == set() == reachable("strings.js")


def test_the_panel_makes_one_kind_of_request_to_one_fixed_path():
    source = read("case-copilot.js")
    assert re.findall(r"""\bPATH\s*=\s*(['"][^'"]*['"])""", source) == ["'/api/copilot'"]
    assert re.findall(r"\bfetch\(([^,)]*)", source) == ["PATH"]  # no query string, no other address
    for part in ("method: 'POST'", "cache: 'no-store'", "credentials: 'omit'"):
        assert part in source, part


def test_only_the_panel_and_the_demo_page_make_requests():
    assert [name for name in SCRIPTS if re.search(r"\bfetch\(", read(name))] == ["case-copilot.js", "demo.js"]
    assert re.findall(r"\bfetch\(([^,)]*)", read("demo.js")) == ["'/demo/fixtures.json'"]


def test_there_is_no_form_to_submit_and_no_length_limit_that_counts_the_wrong_thing():
    source = read("case-copilot.js")
    assert not re.search(r"""createElement\(\s*['"]form['"]""", source)  # the demo's policy lets no form go anywhere
    # a maxlength counts UTF-16 units, so it would cut a Hindi or emoji question short of the 400 characters the server allows
    assert "maxlength" not in source.lower()


class Page(HTMLParser):
    def __init__(self):
        super().__init__()
        self.tags = []
        self.text = {"script": "", "style": "", "title": ""}
        self.inside = None

    def handle_starttag(self, tag, attrs):
        self.tags.append((tag, dict(attrs)))
        if tag in self.text:
            self.inside = tag

    def handle_endtag(self, tag):
        if tag == self.inside:
            self.inside = None

    def handle_data(self, data):
        if self.inside:
            self.text[self.inside] += data

    def attrs(self, tag):
        return [attrs for name, attrs in self.tags if name == tag]


@pytest.fixture(scope="module")
def page():
    parsed = Page()
    parsed.feed(read("demo.html"))
    return parsed


def test_the_demo_page_has_nothing_inline(page):
    assert page.text["script"].strip() == "" and page.text["style"].strip() == ""
    for _, attrs in page.tags:
        assert "style" not in attrs
        assert not [name for name in attrs if name.startswith("on")]
        assert not [value for value in attrs.values() if value and value.strip().lower().startswith("javascript:")]


def test_the_demo_page_loads_the_panel_and_nothing_else(page):
    scripts, links = page.attrs("script"), page.attrs("link")
    assert all(script.get("type") == "module" for script in scripts)
    assert all(link.get("rel") == "stylesheet" for link in links)
    found = {script.get("src") for script in scripts} | {link.get("href") for link in links}
    assert found == {"case-copilot.js", "demo.js", "case-copilot.css", "demo.css"}
    for name in found:
        assert NAME.fullmatch(name) and name in SHIPPED


def test_the_demo_page_is_a_proper_document(page):
    html = page.attrs("html")
    assert len(html) == 1 and html[0].get("lang") == "en"
    assert any(meta.get("charset", "").lower() == "utf-8" for meta in page.attrs("meta"))
    assert any(meta.get("name") == "viewport" for meta in page.attrs("meta"))
    assert page.text["title"].strip() != ""
    for tag in ("main", "h1", "case-copilot"):
        assert len(page.attrs(tag)) == 1, tag
    assert page.attrs("form") == []


def test_the_demo_page_says_that_the_rules_and_the_model_are_stand_ins():
    assert "stand-in" in read("demo.html")


# ---- the stylesheet ----

PREFIX = "--cc-"
TEXT_PAIRS = [("text", "bg"), ("text", "notice-bg"), ("primary-text", "primary-bg")]  # at least 4.5:1: WCAG AA for text
SHAPE_PAIRS = [("focus", "bg"), ("focus", "notice-bg"), ("border", "bg"), ("primary-bg", "bg")]  # at least 3:1: WCAG AA for outlines


def luminance(colour):
    channels = [int(colour[i:i + 2], 16) / 255 for i in (1, 3, 5)]
    linear = [c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4 for c in channels]
    return 0.2126 * linear[0] + 0.7152 * linear[1] + 0.0722 * linear[2]


def contrast(one, other):
    high, low = sorted((luminance(one), luminance(other)), reverse=True)
    return (high + 0.05) / (low + 0.05)


@pytest.fixture(scope="module")
def css():
    return read("case-copilot.css")


@pytest.fixture(scope="module")
def palette(css):
    return dict(re.findall(r"(--cc-[a-z-]+)\s*:\s*(#[0-9a-fA-F]{6})\s*;", css))


def test_the_contrast_function_agrees_with_the_published_extremes():
    assert contrast("#000000", "#ffffff") == pytest.approx(21)
    assert contrast("#777777", "#ffffff") == pytest.approx(4.48, abs=0.01)
    assert contrast("#767676", "#ffffff") == pytest.approx(4.54, abs=0.01)


def test_the_palette_is_exactly_the_colours_the_pairs_use(palette):
    assert sorted(palette) == sorted({PREFIX + name for pair in TEXT_PAIRS + SHAPE_PAIRS for name in pair})
    assert len(palette) == 7


@pytest.mark.parametrize("pairs, least", [(TEXT_PAIRS, 4.5), (SHAPE_PAIRS, 3.0)])
def test_every_colour_pair_keeps_its_contrast(palette, pairs, least):
    for front, back in pairs:
        assert contrast(palette[PREFIX + front], palette[PREFIX + back]) >= least, (front, back)


def test_colours_come_only_from_the_palette(css):
    rules = re.sub(r"/\*.*?\*/", "", css, flags=re.S)
    rules = re.sub(r"--cc-[a-z-]+\s*:\s*#[0-9a-fA-F]{6}\s*;", "", rules)
    assert not re.search(r"#[0-9a-fA-F]{3,8}\b", rules)
    assert not re.search(r"\b(?:rgba?|hsla?|hwb|lab|lch|oklab|oklch|color|color-mix)\(", rules)
    assert not re.search(r"\b(?:white|black|red|green|blue|gray|grey|yellow|orange|purple|navy|teal|silver|maroon)\b", rules)


def test_focus_is_drawn_and_never_removed(css):
    assert re.search(r":focus[^{]*\{[^}]*outline\s*:[^;}]*var\(--cc-focus\)", css)
    assert not re.search(r"outline\s*:\s*(none|0)\b", css)


def test_the_hidden_attribute_wins_over_display_rules(css):
    assert re.search(r"\[hidden\][^{]*\{[^}]*display\s*:\s*none\s*!important", css)

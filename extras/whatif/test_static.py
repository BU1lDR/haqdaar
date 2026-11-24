"""What the browser is given for the what-if panel, checked by reading the files.

test_browser.py shows the panel working in a real browser. These checks cover what only the files can show: nothing
inline (the demo's security policy would block it), nothing remote, no storage or HTML-writing calls, scripts that import
only each other, and a palette that meets the contrast levels it claims.
"""
import re
from html.parser import HTMLParser

import pytest

from extras.demo_server import NAME, WHATIF_STATIC as STATIC

# The panel and the three scripts it imports, then the demo page that stands in for a host.
PANEL = ["what-if-panel.js", "what-if-panel.css", "controller.js", "diff.js", "strings.js"]
DEMO = ["demo.html", "demo.js", "demo.css"]
SHIPPED = sorted(path.name for path in STATIC.iterdir())
SCRIPTS = [name for name in SHIPPED if name.endswith(".js")]

# Calls that write HTML, run text as code, keep data in the browser or talk to anything but this page's own server.
BARRED = [
    "innerHTML", "outerHTML", "insertAdjacentHTML", "document.write", "eval(", "new Function", "import(",
    "localStorage", "sessionStorage", "indexedDB", "document.cookie", "XMLHttpRequest", "sendBeacon", "WebSocket",
]


def read(name):
    return (STATIC / name).read_text(encoding="utf-8")


def test_the_panel_and_the_demo_page_are_there():
    for name in PANEL + DEMO:
        assert (STATIC / name).is_file(), name


def test_nothing_else_is_shipped():
    assert SHIPPED == sorted(PANEL + DEMO)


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


def imports(name):
    return re.findall(r"""\bfrom\s+['"]([^'"]+)['"]""", read(name))


def reachable(start):
    """Every script `start` imports, directly or through another script, as file names."""
    seen, todo = set(), [start]
    while todo:
        for specifier in imports(todo.pop()):
            name = specifier.removeprefix("./")
            if name not in seen:
                seen.add(name)
                todo.append(name)
    return seen


def test_scripts_import_only_files_from_their_own_folder():
    for name in SCRIPTS:
        for specifier in imports(name):
            assert re.fullmatch(r"\./[a-z0-9-]+\.js", specifier), f"{name} imports {specifier}"
            assert (STATIC / specifier).is_file(), f"{name} imports {specifier}, which is not shipped"


def test_the_panel_needs_exactly_its_own_scripts():
    assert reachable("what-if-panel.js") == {"controller.js", "diff.js", "strings.js"}


class Page(HTMLParser):
    """The tags of an HTML file, and the text inside script, style and title."""

    def __init__(self, source):
        super().__init__()
        self.tags = []
        self.text = {"script": "", "style": "", "title": ""}
        self.inside = None
        self.feed(source)
        self.close()

    def handle_starttag(self, tag, attrs):
        self.tags.append((tag, dict(attrs)))
        if tag in self.text:
            self.inside = tag

    def handle_endtag(self, tag):
        self.inside = None

    def handle_data(self, data):
        if self.inside:
            self.text[self.inside] += data

    def attrs(self, tag):
        return [attrs for name, attrs in self.tags if name == tag]


@pytest.fixture(scope="module")
def page():
    return Page(read("demo.html"))


def test_the_demo_page_has_nothing_inline(page):
    assert page.text["script"].strip() == "" and page.text["style"].strip() == ""
    for tag, attrs in page.tags:
        for key, value in attrs.items():
            assert key != "style" and not key.startswith("on"), f"<{tag} {key}=...> is inline"
            assert not str(value).strip().lower().startswith("javascript:"), f"<{tag} {key}> runs script"


def test_the_demo_page_loads_the_panel_and_nothing_else(page):
    scripts, links = page.attrs("script"), page.attrs("link")
    assert all(attrs.get("type") == "module" for attrs in scripts)
    assert all(attrs.get("rel") == "stylesheet" for attrs in links)
    wanted = {attrs.get("src") for attrs in scripts} | {attrs.get("href") for attrs in links}
    assert wanted == {"what-if-panel.js", "demo.js", "what-if-panel.css", "demo.css"}
    for name in wanted:
        assert NAME.fullmatch(name) and (STATIC / name).is_file(), name


def test_the_demo_page_is_a_proper_document(page):
    assert page.attrs("html")[0].get("lang") == "en"
    assert any(attrs.get("charset", "").lower() == "utf-8" for attrs in page.attrs("meta"))
    assert any(attrs.get("name") == "viewport" for attrs in page.attrs("meta"))
    assert page.text["title"].strip()
    for tag in ("main", "h1", "what-if-panel"):
        assert len(page.attrs(tag)) == 1, tag


# ---- the stylesheet ----

# (text or edge, what it sits on, least ratio): WCAG 2.x AA is 4.5 for text and 3 for the edge of a control and the focus ring.
# The panel paints its own background, so the pairs hold on any page that does not override the --wip-* values. The ring is
# drawn on the page colour, and on the banner's colour when the Back button has focus.
PAIRS = [
    ("--wip-text", "--wip-bg", 4.5),
    ("--wip-text", "--wip-banner-bg", 4.5),
    ("--wip-primary-text", "--wip-primary-bg", 4.5),
    ("--wip-primary-bg", "--wip-bg", 3),
    ("--wip-border", "--wip-bg", 3),
    ("--wip-focus", "--wip-bg", 3),
    ("--wip-focus", "--wip-banner-bg", 3),
]


def luminance(colour):
    channels = [int(colour[i:i + 2], 16) / 255 for i in (1, 3, 5)]
    r, g, b = [c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4 for c in channels]
    return 0.2126 * r + 0.7152 * g + 0.0722 * b


def contrast(one, other):
    high, low = sorted((luminance(one), luminance(other)), reverse=True)
    return (high + 0.05) / (low + 0.05)


@pytest.fixture(scope="module")
def css():
    return read("what-if-panel.css")


@pytest.fixture(scope="module")
def palette(css):
    return dict(re.findall(r"(--wip-[a-z-]+)\s*:\s*(#[0-9a-fA-F]{6})\s*;", css))


def test_the_contrast_function_agrees_with_the_published_extremes():
    assert contrast("#000000", "#ffffff") == pytest.approx(21)
    assert contrast("#777777", "#ffffff") == pytest.approx(4.48, abs=0.01)  # the well-known grey that just fails 4.5
    assert contrast("#767676", "#ffffff") == pytest.approx(4.54, abs=0.01)  # and the one that just passes


@pytest.mark.parametrize("fg, bg, least", PAIRS)
def test_the_palette_meets_the_contrast_it_claims(palette, fg, bg, least):
    assert fg in palette and bg in palette, f"{fg} or {bg} is not defined as #rrggbb"
    ratio = contrast(palette[fg], palette[bg])
    assert ratio >= least, f"{fg} on {bg} is {ratio:.2f}:1, needs {least}:1"


def test_colours_come_only_from_the_palette(css):
    rules = re.sub(r"/\*.*?\*/", "", css, flags=re.S)
    rules = re.sub(r"--wip-[a-z-]+\s*:\s*#[0-9a-fA-F]{6}\s*;", "", rules)
    named = r"white|black|red|green|blue|gray|grey|yellow|orange|purple|navy|teal|silver|maroon"
    found = re.findall(rf"#[0-9a-fA-F]{{3,8}}\b|\b(?:rgba?|hsla?|hwb|lab|lch|oklab|oklch|color|color-mix)\(|\b(?:{named})\b", rules)
    assert found == []


def test_focus_is_drawn_and_never_removed(css):
    assert re.search(r":focus[^{]*\{[^}]*outline\s*:[^;}]*var\(--wip-focus\)", css)
    assert not re.search(r"outline\s*:\s*(none|0)\b", css)


def test_the_hidden_attribute_wins_over_display_rules(css):
    assert re.search(r"\[hidden\][^{]*\{[^}]*display\s*:\s*none\s*!important", css)

"""What the browser is given for the gathering list, checked by reading the files.

test_browser.py shows the list working in a real browser. These checks cover what only the files can show: nothing
inline (the demo's security policy would block it), nothing remote, no storage or HTML-writing calls, scripts that import
only each other, and a palette that meets the contrast levels it claims.
"""
import re

import pytest

from extras.demo_server import GATHER_STATIC as STATIC, NAME
from extras.voice.test_static import BARRED, Page, contrast

# The element and the two scripts it imports, then the demo page that stands in for a host.
ELEMENT = ["gather-list.js", "gather-list.css", "gather.js", "strings.js"]
DEMO = ["demo.html", "demo.js", "demo.css"]
SHIPPED = sorted(path.name for path in STATIC.iterdir())
SCRIPTS = [name for name in SHIPPED if name.endswith(".js")]


def read(name):
    return (STATIC / name).read_text(encoding="utf-8")


def test_the_list_and_the_demo_page_are_there():
    for name in ELEMENT + DEMO:
        assert (STATIC / name).is_file(), name


def test_nothing_else_is_shipped():
    assert SHIPPED == sorted(ELEMENT + DEMO)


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


def test_the_list_needs_exactly_its_own_scripts():
    assert reachable("gather-list.js") == {"gather.js", "strings.js"}


@pytest.fixture(scope="module")
def page():
    return Page(read("demo.html"))


def test_the_demo_page_has_nothing_inline(page):
    assert page.text["script"].strip() == "" and page.text["style"].strip() == ""
    for tag, attrs in page.tags:
        for key, value in attrs.items():
            assert key != "style" and not key.startswith("on"), f"<{tag} {key}=...> is inline"
            assert not str(value).strip().lower().startswith("javascript:"), f"<{tag} {key}> runs script"


def test_the_demo_page_loads_the_list_and_nothing_else(page):
    scripts, links = page.attrs("script"), page.attrs("link")
    assert all(attrs.get("type") == "module" for attrs in scripts)
    assert all(attrs.get("rel") == "stylesheet" for attrs in links)
    wanted = {attrs.get("src") for attrs in scripts} | {attrs.get("href") for attrs in links}
    assert wanted == {"gather-list.js", "demo.js", "gather-list.css", "demo.css"}
    for name in wanted:
        assert NAME.fullmatch(name) and (STATIC / name).is_file(), name


def test_the_demo_page_is_a_proper_document(page):
    assert page.attrs("html")[0].get("lang") == "en"
    assert any(attrs.get("charset", "").lower() == "utf-8" for attrs in page.attrs("meta"))
    assert any(attrs.get("name") == "viewport" for attrs in page.attrs("meta"))
    assert page.text["title"].strip()
    for tag in ("main", "h1", "gather-list"):
        assert len(page.attrs(tag)) == 1, tag


# ---- the stylesheet ----

# (text or edge, what it sits on, least ratio): WCAG 2.x AA is 4.5 for text and 3 for the edge of a control and the focus ring.
# The list paints its own background, so the pairs hold on any page that does not override the --gl-* values. The notice
# sits on the banner's colour and has an edge of its own; the ring is drawn on the page colour, where the one button is.
PAIRS = [
    ("--gl-text", "--gl-bg", 4.5),
    ("--gl-muted", "--gl-bg", 4.5),
    ("--gl-text", "--gl-banner-bg", 4.5),
    ("--gl-primary-text", "--gl-primary-bg", 4.5),
    ("--gl-primary-bg", "--gl-bg", 3),
    ("--gl-border", "--gl-bg", 3),
    ("--gl-border", "--gl-banner-bg", 3),
    ("--gl-focus", "--gl-bg", 3),
]


@pytest.fixture(scope="module")
def css():
    return read("gather-list.css")


@pytest.fixture(scope="module")
def palette(css):
    return dict(re.findall(r"(--gl-[a-z-]+)\s*:\s*(#[0-9a-fA-F]{6})\s*;", css))


def test_the_contrast_function_agrees_with_the_published_extremes():
    assert contrast("#000000", "#ffffff") == pytest.approx(21)
    assert contrast("#777777", "#ffffff") == pytest.approx(4.48, abs=0.01)  # the well-known grey that just fails 4.5
    assert contrast("#767676", "#ffffff") == pytest.approx(4.54, abs=0.01)  # and the one that just passes


@pytest.mark.parametrize("fg, bg, least", PAIRS)
def test_the_palette_meets_the_contrast_it_claims(palette, fg, bg, least):
    assert fg in palette and bg in palette, f"{fg} or {bg} is not defined as #rrggbb"
    ratio = contrast(palette[fg], palette[bg])
    assert ratio >= least, f"{fg} on {bg} is {ratio:.2f}:1, needs {least}:1"


def test_every_colour_in_the_palette_is_used(css, palette):
    for name in palette:
        assert css.count(f"var({name})") >= 1, f"{name} is defined and never used"


def test_colours_come_only_from_the_palette(css):
    rules = re.sub(r"/\*.*?\*/", "", css, flags=re.S)
    rules = re.sub(r"--gl-[a-z-]+\s*:\s*#[0-9a-fA-F]{6}\s*;", "", rules)
    named = r"white|black|red|green|blue|gray|grey|yellow|orange|purple|navy|teal|silver|maroon"
    found = re.findall(rf"#[0-9a-fA-F]{{3,8}}\b|\b(?:rgba?|hsla?|hwb|lab|lch|oklab|oklch|color|color-mix)\(|\b(?:{named})\b", rules)
    assert found == []


def test_focus_is_drawn_and_never_removed(css):
    assert re.search(r":focus[^{]*\{[^}]*outline\s*:[^;}]*var\(--gl-focus\)", css)
    assert not re.search(r"outline\s*:\s*(none|0)\b", css)


def test_the_hidden_attribute_wins_over_display_rules(css):
    assert re.search(r"\[hidden\][^{]*\{[^}]*display\s*:\s*none\s*!important", css)

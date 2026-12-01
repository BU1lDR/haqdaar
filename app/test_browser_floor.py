"""The page is written for Chrome 93 (August 2021) and later, and for browsers built on the same engines. Nothing under static/ may need a newer one without
the floor being raised in this file and in the README on purpose. The scan is of the files, not of a browser: no old browser is available to run them in.
ASCII only."""
import re
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
STATIC = ROOT / "static"
FLOOR = 93

# (what, pattern, file kind, first Chrome that has it). Only things newer than the floor are listed. A :has() rule is left out on purpose: style.css
# says so beside each one, and a browser without it drops the rule and shows a plainer page (a tint missing, every question shown).
NEWER = [
    ("AbortSignal.timeout or any", r"AbortSignal\.(timeout|any)\b", ".js", 103),
    ("structuredClone", r"\bstructuredClone\b", ".js", 98),
    ("findLast", r"\.findLast(Index)?\(", ".js", 97),
    ("toSorted, toReversed or toSpliced", r"\.(toSorted|toReversed|toSpliced)\(", ".js", 110),
    ("groupBy", r"\b(Object|Map)\.groupBy\(", ".js", 117),
    ("Promise.withResolvers", r"Promise\.withResolvers", ".js", 119),
    ("a class static block", r"\bstatic\s*\{", ".js", 94),
    ("the inert attribute", r"\binert\b", ".js", 102),
    ("the popover attribute", r"\bpopover\b", ".js", 114),
    ("@layer", r"@layer\b", ".css", 99),
    ("a container query", r"@container\b|container-type|container-name", ".css", 105),
    ("dvh, svh or lvh units", r"\d(dvh|svh|lvh|dvw|svw|lvw)\b", ".css", 108),
    ("color-mix, oklch, oklab, lab or lch", r"color-mix\(|\b(oklch|oklab|lab|lch)\(", ".css", 111),
    ("text-wrap", r"\btext-wrap\b", ".css", 114),
    ("scrollbar-width or scrollbar-color", r"\bscrollbar-(width|color)\b", ".css", 121),
    ("a nested rule", r"^\s*&[\s.:\[#>+~]", ".css", 112),
    ("the inert attribute", r"\binert\b", ".html", 102),
    ("the popover attribute", r"\bpopover\b", ".html", 114),
]


def bare(text, kind):
    """The text without its comments, so a sentence that names a feature does not count as using it."""
    if kind == ".html":
        return re.sub(r"<!--.*?-->", "", text, flags=re.S)
    text = re.sub(r"/\*.*?\*/", "", text, flags=re.S)
    return re.sub(r"(?m)(^|[^:'\"`\\])//.*$", r"\1", text) if kind == ".js" else text


def found(text, kind):
    """What a file of this kind uses that is newer than the floor, as (name, first Chrome) pairs."""
    text = bare(text, kind)
    return [(what, since) for what, pattern, k, since in NEWER if k == kind and since > FLOOR and re.search(pattern, text, flags=re.M)]


def test_the_scan_finds_a_newer_feature_and_ignores_a_comment_that_names_one():
    assert found("signal: AbortSignal.timeout(5),", ".js") == [("AbortSignal.timeout or any", 103)]
    assert found("const x = list.findLast(f);", ".js") == [("findLast", 97)]
    assert found(".box { height: 100dvh; }", ".css") == [("dvh, svh or lvh units", 108)]
    assert found(".a { color: color-mix(in srgb, red, blue); }", ".css") == [("color-mix, oklch, oklab, lab or lch", 111)]
    assert found(".a {\n  & .b { color: red; }\n}", ".css") == [("a nested rule", 112)]
    assert found('<div popover id="x"></div>', ".html") == [("the popover attribute", 114)]
    assert found("// AbortSignal.timeout needs a newer browser\nconst x = 1;", ".js") == []
    assert found("/* height: 100dvh */ .a { color: red; }", ".css") == []
    assert found("const url = 'https://example.org/'; const ok = Object.hasOwn(a, b);", ".js") == []  # Chrome 93 has it


def test_every_file_under_static_is_scanned_and_none_needs_a_browser_newer_than_the_floor():
    files = [p for p in STATIC.rglob("*") if p.is_file() and p.suffix in (".js", ".css", ".html")]
    assert {p.suffix for p in files} == {".js", ".css", ".html"} and len(files) > 40  # a scan of nothing proves nothing
    too_new = {p.relative_to(ROOT).as_posix(): found(p.read_text(encoding="utf-8"), p.suffix) for p in files}
    assert {name: hits for name, hits in too_new.items() if hits} == {}, f"newer than Chrome {FLOOR}"


def test_the_readme_states_the_floor_and_says_it_is_where_the_files_were_written_for_and_not_where_they_were_tried():
    readme = (ROOT / "README.md").read_text(encoding="utf-8")
    assert f"Chrome {FLOOR}" in readme
    assert "not tried" in readme.split(f"Chrome {FLOOR}", 1)[1][:600]

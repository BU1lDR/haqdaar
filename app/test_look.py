"""The look of the page (3 Dec 2026): the one drawing in the band, and the motion. What a first visit weighs and how the band looks on a screen are the browser
scenes' (web_tests/browser/page.mjs); this file reads the files. ASCII only."""
import re
import xml.etree.ElementTree as ET
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
STATIC = ROOT / "static"
SVG = "{http://www.w3.org/2000/svg}"
# What the drawing in the band may be made of: shapes and the gradients that shade them. No text, no script, no style, no link, no picture inside it.
SHAPES = {"svg", "defs", "linearGradient", "radialGradient", "stop", "g", "rect", "circle", "ellipse", "path"}


def blocks(css):
    """(head, body) of each top-level block of the text, comments removed: ('a, b', 'color: red') for 'a, b { color: red }'."""
    css = re.sub(r"/\*.*?\*/", "", css, flags=re.S)
    out, depth, last, head, start = [], 0, 0, "", 0
    for i, ch in enumerate(css):
        if ch == "{":
            if depth == 0:
                head, start = css[last:i].rsplit(";", 1)[-1].strip(), i + 1
            depth += 1
        elif ch == "}":
            depth -= 1
            if depth == 0:
                out.append((head, css[start:i].strip()))
                last = i + 1
    return out


def walk(css, media=""):
    """(media, head, body) of every block; an @media block is walked into, with its condition."""
    for head, body in blocks(css):
        if head.startswith("@media"):
            yield from walk(body, head[len("@media"):].strip())
        else:
            yield media, head, body


def css_files():
    return sorted(STATIC.rglob("*.css"))


def unmatched(css):
    """The heads of the rules that start an animation and have no twin inside prefers-reduced-motion that sets animation to none."""
    items = list(walk(css))
    still = {h for m, h, b in items if "prefers-reduced-motion: reduce" in m and re.search(r"animation\s*:\s*none\b", b)}
    moves = lambda body: any(not v.strip().startswith("none") for v in re.findall(r"animation(?:-name)?\s*:([^;}]*)", body))
    return [h for m, h, b in items if "prefers-reduced-motion" not in m and not h.startswith("@") and moves(b) and h not in still]


def test_the_drawing_in_the_band_is_only_shapes_and_light():
    raw = (STATIC / "hero.svg").read_bytes()
    assert len(raw) <= 3500, "it is on the weight of a first visit"
    root = ET.fromstring(raw)
    assert root.tag == SVG + "svg" and root.get("viewBox"), "a drawing that scales to the room it is given"
    ids = set()
    for el in root.iter():
        assert el.tag.startswith(SVG) and el.tag[len(SVG):] in SHAPES, f"{el.tag} is not a shape or a gradient"
        assert not (el.text or "").strip() and not (el.tail or "").strip(), "no words in it"
        for name, value in el.attrib.items():
            assert not name.lower().startswith("on") and "href" not in name.lower(), f"{name}: no script and no link"
            assert "//" not in value, f"{name}: no address"
        ids.add(el.get("id"))
    used = re.findall(r"url\(([^)]*)\)", raw.decode("utf-8"))
    assert used and all(u.startswith("#") for u in used), "it points only at its own gradients"
    assert {u[1:] for u in used} <= ids, "and they are there"


def test_the_band_shows_the_drawing_and_nothing_else_does():
    holders = [(m, h) for f in css_files() for m, h, b in walk(f.read_text(encoding="utf-8")) if "hero.svg" in b]
    assert holders == [("(min-width: 22rem)", "body > header::after")], "a pseudo-element of the band (so no word of the page sits on a picture), and only where the room is (22 rem)"


def test_motion_only_changes_opacity_and_transform():
    steps = {}
    for f in css_files():
        for m, h, b in walk(f.read_text(encoding="utf-8")):
            if h.startswith("@keyframes"):
                steps[h.split()[1]] = {p for _, body in blocks(b) for p in re.findall(r"([a-z-]+)\s*:", body)}
    assert {"ring", "fade", "rise", "pop"} <= set(steps), "the ring, the band's fade, the drawing's rise and the tick's pop"
    assert {name: props for name, props in steps.items() if not props <= {"opacity", "transform"}} == {}, "only what a phone can move without painting again"


def test_the_check_for_a_still_twin_finds_a_missing_one():
    assert unmatched(".a::after { animation: spin 1s; } .b { animation: none; }") == [".a::after"]
    assert unmatched(".a::after { animation: spin 1s; } @media (prefers-reduced-motion: reduce) { .a::after { animation: none; } }") == []
    assert unmatched(".a { animation-name: spin; } @media (prefers-reduced-motion: reduce) { .b { animation: none; } }") == [".a"]
    assert unmatched("@media (min-width: 46rem) { .a { animation: spin 1s; } }") == [".a"]


def test_every_motion_has_a_still_twin_for_a_reader_who_asked_for_less():
    assert {f.name: unmatched(f.read_text(encoding="utf-8")) for f in css_files()} == {f.name: [] for f in css_files()}

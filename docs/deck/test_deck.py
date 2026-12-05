"""Drift guard for the slides in docs/deck/index.html. No network, no model, about a second.

Every number and sentence on a slide that comes from this repository is looked up in it, so a change to the README, the engine,
the page's strings, the eval data or the pins fails here until the slide says the same again.
  data-src="FILE::TEXT"   TEXT is in FILE and in the element's own words
  data-from="FILE::TEXT"  TEXT is in FILE (the slide paraphrases or translates it)
  data-fact="name"        the element's words are a figure computed from the repository (facts())
  data-ui / data-ui-key   the page's own English sentence (static/strings.js)
  data-table              a table that must equal the README's, row by row
  data-req                the version pinned in requirements.txt (requirements-dev.txt with data-dev)
Set DECK_FINAL=1 once the three address placeholders are filled in and the screenshots and the PDF are in docs/deck/."""
import html.parser
import json
import os
import re
import sys
from pathlib import Path
from urllib.parse import urlparse

import pytest

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT))
DECK = ROOT / "docs" / "deck"
VOID = {"meta", "img", "br", "link", "input", "hr"}
HINDI = "\u0939\u093f\u0902\u0926\u0940"  # the one Devanagari word on the slides (the word for "Hindi", spelt as README line 9 has it)
PLACEHOLDERS = {"{{LIVE_URL}}", "{{VIDEO_URL}}", "{{REPO_URL}}"}


def norm(s):
    s = s.translate({0x2018: "'", 0x2019: "'", 0x201C: '"', 0x201D: '"', 0xA0: " "})
    return " ".join(s.replace("*", "").replace("`", "").split())


class El:
    def __init__(self, tag, attrs, parent):
        self.tag, self.a, self.parent, self.kids, self.parts = tag, dict(attrs), parent, [], []

    text = property(lambda self: norm("".join(self.parts)))
    cls = property(lambda self: self.a.get("class", "").split())

    def walk(self):
        yield self
        for k in self.kids:
            yield from k.walk()


class Tree(html.parser.HTMLParser):
    def __init__(self, src):
        super().__init__()
        self.root = self.cur = El("#root", [], None)
        self.feed(src)
        self.close()

    def handle_starttag(self, tag, attrs):
        e = El(tag, attrs, self.cur)
        self.cur.kids.append(e)
        if tag not in VOID:
            self.cur = e

    def handle_endtag(self, tag):
        e = self.cur
        while e.parent and e.tag != tag:
            e = e.parent
        if tag not in VOID and e.parent:
            self.cur = e.parent

    def handle_data(self, data):
        e = self.cur
        if e.tag in ("style", "script"):
            return
        while e:
            e.parts.append(data)
            e = e.parent


SRC = (DECK / "index.html").read_text(encoding="utf-8")
ALL = list(Tree(SRC).root.walk())
SLIDES = [e for e in ALL if e.tag == "section" and "slide" in e.cls]
NOTES = (ROOT / "docs" / "DECK.md").read_text(encoding="utf-8")
FINAL = bool(os.environ.get("DECK_FINAL"))
_files = {}


def has(attr):
    return [e for e in ALL if attr in e.a]


def repo_text(rel):
    if rel not in _files:
        _files[rel] = norm((ROOT / rel).read_text(encoding="utf-8"))
    return _files[rel]


def inr(n):
    """Indian grouping, as the page writes it (static/view.js fmtInr): 1500000 -> 15,00,000."""
    head, tail = str(n)[:-3], str(n)[-3:]
    head = re.sub(r"(\d)(?=(\d\d)+$)", r"\1,", head)
    return "₹" + (head + "," if head else "") + tail


def strings_en():
    src = (ROOT / "static" / "strings.js").read_text(encoding="utf-8")
    return {k: json.loads('"' + v + '"') for k, v in re.findall(r'"([\w.]+)":\s*\{\s*en:\s*"((?:[^"\\]|\\.)*)"', src)}


def load(rel):
    return json.loads((ROOT / rel).read_text(encoding="utf-8"))


def facts():
    from engine.data import BANKS
    corpus = load("corpus/passages.json")
    ev = {n: load(f"eval/data/{n}.json") for n in ("intake", "qa", "guards")}
    out = {f"limit-{b}": inr(BANKS[b]["threshold"][0]) for b in ("sbi", "hdfc", "icici")}
    out |= {"passages": len(corpus["passages"]), "sources": len(corpus["sources"]), "cases": sum(map(len, ev.values())),
            "intake-cases": len(ev["intake"]), "qa-cases": len(ev["qa"]), "guards": len(ev["guards"]),
            "added-cases": sum(bool(re.search(r"-x\d+-", c["id"])) for n in ("intake", "qa") for c in ev[n])}
    for kind in {c["expect"] for c in ev["guards"]}:
        out[f"g-{kind}"] = sum(c["expect"] == kind for c in ev["guards"])
    return {k: str(v) for k, v in out.items()}


def md_table(first_header):
    rows, on = [], False
    for ln in (ROOT / "README.md").read_text(encoding="utf-8").splitlines():
        cells = [c.strip() for c in ln.strip().strip("|").split("|")] if ln.startswith("|") else None
        on = on or (cells and cells[0] == first_header)
        if on and cells is None:
            break
        if on and not set(cells[0]) <= set("-: "):
            rows.append(cells)
    return rows[1:]  # without the header


def deck_rows(kind):
    table = next(e for e in ALL if e.a.get("data-table") == kind)
    rows = [[k for k in tr.kids if k.tag == "td"] for tr in table.walk() if tr.tag == "tr"]
    return [r for r in rows if r]


def pins(name):
    txt = (ROOT / name).read_text(encoding="utf-8")
    return {m[1].lower().replace("_", "-"): m[2] for m in re.finditer(r"^([A-Za-z][\w.-]*)==([^\s\\;]+)", txt, re.M)}


# ---- the deck as a whole

def test_slides_run_in_order_and_their_titles_are_deck_md_headings():
    ids = [s.a["id"] for s in SLIDES]
    assert ids == [f"s{n}" for n in range(1, 14)] + ["bA", "bB"]
    mine = [(i[1:], next(k for k in s.walk() if k.tag == "h1").text) for i, s in zip(ids, SLIDES)]
    assert re.findall(r"^## (\w+)\. (.+)$", NOTES, re.M) == mine


def test_thirteen_numbered_slides_each_with_a_footer_except_the_cover():
    assert len([s for s in SLIDES if "backup" not in s.cls]) == 13 and '" / 13"' in SRC
    for s in SLIDES:
        feet = [k for k in s.walk() if "foot" in k.cls]
        assert len(feet) == (s.a["id"] != "s1"), s.a["id"]
        assert not feet or {"src", "no"} <= {c for k in feet[0].walk() for c in k.cls}, s.a["id"]


def test_the_page_is_one_self_contained_file_with_no_address_on_it():
    assert not re.search(r"https?:|href=|<link|<script[^>]*src=|url\(|@import", SRC, re.I)
    for src in load("corpus/passages.json")["sources"].values():
        host = urlparse(src["url"]).hostname or ""
        assert not host or host not in SRC.lower(), host


def test_words_the_public_text_may_not_use_are_not_in_the_deck():
    pairs = [("hack", "athon"), ("homin", "go"), ("submis", "sion"), ("dead", "line"), ("fin", "als"), ("spon", "sor"), ("one-", "pager"),
             ("100", "% secure")]
    banned = re.compile(r"\b(?:" + "|".join(a + b for a, b in pairs) + r")\b", re.I)
    for p in [*DECK.rglob("*.html"), *DECK.rglob("*.md"), *DECK.rglob("*.txt"), *DECK.rglob("*.py"), ROOT / "docs" / "DECK.md"]:
        assert not banned.search(p.read_text(encoding="utf-8")), p.name
    assert set(re.findall(r"[\u0900-\u097f]+", SRC)) <= {HINDI}


def test_placeholders_are_the_three_addresses():
    found = set(re.findall(r"\{\{\w+\}\}", SRC))
    assert found <= PLACEHOLDERS and (not FINAL or not found)


def test_screenshot_slots_are_the_ones_deck_md_lists():
    slots = {e.a["data-file"]: e for e in has("data-file")}
    assert set(slots) == set(re.findall(r"`(shots/[\w.-]+)`", NOTES))
    for f, e in slots.items():
        assert next(k for k in e.walk() if k.tag == "img").a["src"] == f
        assert not FINAL or (DECK / f).is_file(), f
    for e in ALL:
        if e.tag == "img" and e.a["src"].startswith("art/"):
            assert (DECK / e.a["src"]).is_file(), e.a["src"]


@pytest.mark.skipif(not (DECK / "HaqDaar-deck.pdf").exists(), reason="no PDF exported yet")
def test_the_pdf_has_one_page_a_slide_at_1280_by_720_css_px():
    import pymupdf
    with pymupdf.open(DECK / "HaqDaar-deck.pdf") as d:
        assert d.page_count == 15
        assert all(abs(p.rect.width - 960) < 1.5 and abs(p.rect.height - 540) < 1.5 for p in d)


@pytest.mark.skipif(not FINAL, reason="DECK_FINAL=1 at the freeze")
def test_final_the_pdf_exists():
    assert (DECK / "HaqDaar-deck.pdf").is_file()


# ---- every figure and sentence is the repository's

def test_computed_figures_are_the_repositorys():
    want = facts()
    for e in has("data-fact"):
        assert e.text == want[e.a["data-fact"]], e.a["data-fact"]


def test_quoted_sentences_are_in_their_files_and_data_src_ones_on_the_slide_too():
    for attr in ("data-src", "data-from"):
        for e in has(attr):
            rel, _, text = e.a[attr].partition("::")
            text = norm(text)
            assert text in repo_text(rel), f"{attr} {rel}: {text[:70]}"
            assert attr == "data-from" or text in e.text, f"not in the slide's words: {text[:70]}"


def test_the_pages_own_sentences_are_used_word_for_word():
    en = strings_en()
    for e in has("data-ui"):
        assert e.text == en[e.a["data-ui"]], e.a["data-ui"]
    for e in has("data-ui-key"):
        limit = en[e.a["data-limit-key"]].replace("{amount}", e.a["data-amount"])
        assert e.text == en[e.a["data-ui-key"]].replace("{limit}", limit)


def test_the_case_and_the_three_doors_follow_the_engine():
    from engine.data import BANKS
    case = {r.a["data-bank"]: int(r.a["data-case-inr"]) for r in SLIDES[1].walk() if r.tag == "tr" and "data-bank" in r.a}
    demo = repo_text("docs/DEMO.md")
    for r in SLIDES[1].walk():
        if r.tag == "tr" and "data-bank" in r.a:
            lakh = case[r.a["data-bank"]] // 100000
            assert r.kids[2].text.endswith(f"₹{lakh} lakh") and f"{lakh} lakh" in demo, r.a["data-bank"]
    doors = [d for d in SLIDES[2].walk() if d.tag == "article"]
    assert sorted(d.a["data-bank"] for d in doors) == sorted(case)
    for d in doors:
        bank, (limit, basis) = d.a["data-bank"], BANKS[d.a["data-bank"]]["threshold"][:2]
        amount = int(d.a["data-case-inr"])
        assert amount == case[bank]
        side = "within" if amount <= limit else "above"
        assert d.a["data-side"] == side
        route = next(k for k in d.walk() if "route" in k.cls)
        assert route.a["data-ui"] == ("route.legal_heir_up_to_limit" if side == "within" else "route.legal_heir_above_limit")
        say = next(k for k in d.walk() if "data-ui-key" in k.a)
        assert say.a["data-ui-key"] == ("limit.up.met" if side == "within" else "limit.above.met")
        assert say.a["data-limit-key"] == f"limit.of.{basis}" and say.a["data-amount"] == inr(limit)
        for k in d.walk():
            if "dot" in k.cls or {"lab", "d"} <= set(k.cls):  # bars are to scale: the limit is at 60%
                assert k.a["style"] == f"left:{round(60 * amount / limit)}%", (bank, k.cls)


def test_the_scoreboard_is_the_readmes():
    mine, theirs = deck_rows("scoreboard"), md_table("Pass bar, held-out half")
    assert len(mine) == len(theirs) == 12
    for row, ref in zip(mine, theirs):
        assert row[0].text == norm(ref[0])
        for cell, r in zip(row[1:], ref[1:]):
            m = re.fullmatch(r"(\*\*fail\*\*|pass)(?:, (.*))?", r)
            if m:
                assert cell.cls[:1] == ["pass" if m[1] == "pass" else "fail"] and cell.text == norm(m[2] or "pass"), (row[0].text, r)
            else:
                assert cell.text == norm(r) and not {"pass", "fail"} & set(cell.cls), (row[0].text, r)


def test_the_letters_table_is_the_readmes():
    mine, theirs = deck_rows("letters"), md_table("Run")
    assert len(mine) == len(theirs) == 5
    for row, ref in zip(mine, theirs):
        assert row[0].text.split(",")[0] == ref[0].split(",")[0]
        assert [c.text for c in row[1:]] == [ref[1], ref[2], ref[4].split(",")[0]]


def test_the_input_checks_named_on_slide_8_go_through():
    expect = {c["id"]: c["expect"] for c in load("eval/data/guards.json")}
    for e in has("data-guards"):
        assert all(expect[i] == "pass" for i in e.a["data-guards"].split()), e.a["data-guards"]


def test_versions_are_the_pinned_ones_and_test_tools_are_not_in_the_app_pins():
    app, dev = pins("requirements.txt"), pins("requirements-dev.txt")
    for e in has("data-req"):
        name = e.a["data-req"]
        assert e.text == (dev if "data-dev" in e.a else app)[name], name
        assert ("data-dev" in e.a) == (name not in app), name


def test_footers_name_real_files_and_sections():
    readme = (ROOT / "README.md").read_text(encoding="utf-8")
    for e in [k for k in ALL if k.tag == "span" and "src" in k.cls]:
        assert "data-path" not in e.a or (ROOT / e.a["data-path"]).is_file()
        assert "data-section" not in e.a or re.search(rf"^#+ {re.escape(e.a['data-section'])}$", readme, re.M), e.a["data-section"]
        for quoted in re.findall(r'"([^"]+)"', e.text):
            assert quoted in repo_text("README.md"), quoted
        for p in re.findall(r"[\w-]+(?:/[\w.-]+)+|[\w-]+\.(?:md|txt|py|js|json)\b|Dockerfile", e.text):
            assert (ROOT / p.rstrip(".")).exists(), p

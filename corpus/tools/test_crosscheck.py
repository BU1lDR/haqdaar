"""Self-test for crosscheck.py. Run: python -I -X utf8 corpus/tools/test_crosscheck.py   (from the claim-navigator folder; needs corpus/raw)
Each case takes a real passage, checks that it is accepted, then breaks it three ways and checks that each break is flagged."""
import importlib.util
import json
from pathlib import Path

import pymupdf

REPO = Path(__file__).resolve().parents[2]  # tools -> corpus -> claim-navigator
spec = importlib.util.spec_from_file_location("crosscheck", Path(__file__).resolve().with_name("crosscheck.py"))
cc = importlib.util.module_from_spec(spec)
spec.loader.exec_module(cc)

P = {p["id"]: p for p in json.loads((REPO / "corpus/passages.json").read_text(encoding="utf-8"))["passages"]}

# (passage id, text to change, what to change it to): an RBI web-page paragraph, an ICICI policy clause,
# an SBI amount with the rupee sign (the PDF stores the sign as a backtick), an HDFC policy year;
# then the RBI paragraphs outside paras 264-325 (178-180 on joint term deposits, and definitions (1), (2) and (5) of para 4)
CASES = [
    ("rbi.319", "15 calendar days", "25 calendar days"),
    ("icici.policy.9", "15 calendar days", "25 calendar days"),
    ("sbi.i-b.office-use", "₹15,00,000", "₹16,00,000"),
    ("hdfc.policy.5.ii", "1872", "1873"),
    ("rbi.178", "no pre-payment of the term deposit may be allowed", "pre-payment of the term deposit may be allowed"),
    ("rbi.179", "consent of both the parties", "consent of one of the parties"),
    ("rbi.180", "only if, there is a joint mandate", "even if there is no joint mandate"),
    ("rbi.4.1", "‘former or survivor’", "‘former and survivor’"),
    ("rbi.4.2", "Ministry of External Affairs", "Ministry of Home Affairs"),
    ("rbi.4.5", "Section 49", "Section 94"),
]

for pid, old, new in CASES:
    assert pid in P, f"{pid}: not in the corpus"
    p = P[pid]
    assert cc.check(p, REPO) == [], f"{pid}: a real passage was flagged"
    assert p["text"].count(old) == 1, f"{pid}: the test needs {old!r} exactly once"
    assert cc.check(dict(p, text=p["text"].replace(old, new)), REPO), f"{pid}: a changed number was not flagged"
    w = p["text"].split(" ")
    assert cc.check(dict(p, text=" ".join(w[:5] + w[6:])), REPO), f"{pid}: a dropped word was not flagged"
    assert cc.check(dict(p, text=" ".join(w[:5] + ["extra"] + w[5:])), REPO), f"{pid}: an inserted word was not flagged"

# Real passages that the first run flagged although their words are in the source: a page number printed in the page margin
# inside the passage, a space after a hyphen at a line break, a blank-field line next to a word, an RBI paragraph number
# that the page glues to the text (the cutter keeps that number in the locator)
ACCEPT = ["rbi.286", "rbi.290", "rbi.294", "hdfc.policy.3.i.b", "icici.policy.3.1.1.a.v-vi", "icici.policy.3.1.1.b.i",
          "icici.policy.3.1.1.d", "icici.policy.7.1.1-2", "icici.policy.11", "icici.annex3.consideration", "sbi.i-d.operative"]
for pid in ACCEPT:
    assert cc.check(P[pid], REPO) == [], f"{pid}: a real passage was flagged: {cc.check(P[pid], REPO)}"

# the paragraph number in the locator is checked against the page too
assert cc.check(dict(P["rbi.286"], locator="para 287"), REPO), "a wrong RBI paragraph number was not flagged"
assert cc.check(dict(P["rbi.179"], locator="para 180"), REPO), "a wrong RBI paragraph number was not flagged (179 as 180)"
# a definition item "para 4(1)" has no paragraph number in its text; only the sub-item locator form is accepted for it,
# and the cutter checks at build time that the page line before it is the start of para 4
assert cc.check(P["rbi.4.1"], REPO) == [], "definition (1) of para 4 was flagged"
assert cc.check(dict(P["rbi.4.1"], locator="para 4"), REPO), "a definition item located as plain 'para 4' was not flagged"
assert cc.check(dict(P["rbi.4.1"], locator="para 4(2)"), REPO), "a definition item with the wrong item number was not flagged"

# a page number is removed from the source only when it sits in the page margin; the same text mid-page stays
doc = pymupdf.open()
page = doc.new_page()  # A4, 842 pt high
page.insert_text((300, 810), "3/4")
page.insert_text((100, 400), "1/2")
kept, removed = cc.page_blocks(page, "sbi-forms")
assert [x.strip() for x in removed] == ["3/4"] and "1/2" in " ".join(kept), (kept, removed)

# every page of these four sources prints exactly one page number, so exactly that many blocks are removed
for sid, pages in {"sbi-forms": 24, "hdfc-policy": 22, "icici-policy": 10, "icici-annex-2": 6}.items():
    doc = pymupdf.open(REPO / cc.sources(REPO)[sid]["file"])
    assert len(doc) == pages, (sid, len(doc))
    n = sum(len(cc.page_blocks(pg, sid)[1]) for pg in doc)
    assert n == pages, f"{sid}: {n} page numbers removed from {pages} pages"

# A passage that the page lays out as a box or a table is flattened in a different order by the two readers. It is accepted
# only when a person has compared it with the rendered page: the pin holds a hash of its exact text and the pages it was
# compared on. The words must be on those pages, and any change to the text voids the pin.
real_pins, cc.VISUAL = cc.VISUAL, {}
box = P["icici.annex2.set2.a"]  # a box on page 0 of ICICI Annex 2; it is in the real pins, which are set aside here
assert box["id"] in real_pins, "the test needs a passage that is really pinned"
assert cc.check(box, REPO), "precondition: a boxed passage is flagged until it is pinned"


def pin(p, pages, text=None):
    """What the check says about p, with its text replaced by `text`, when only that text is pinned."""
    text = text or p["text"]
    cc.VISUAL = {p["id"]: (cc.fingerprint(text), pages)}
    return cc.check(dict(p, text=text), REPO)


assert pin(box, (0,)) == [], "a pinned passage whose words are on its page was flagged"
w = box["text"].split(" ")
w[0], w[1] = w[1], w[0]
swapped = " ".join(w)
assert swapped != box["text"], "the test needs two different first words"
cc.VISUAL = {box["id"]: (cc.fingerprint(box["text"]), (0,))}
assert cc.check(dict(box, text=swapped), REPO), "a pinned passage with the same words in a new order was not flagged"
assert pin(box, (0,), box["text"] + " extra"), "a word that is not on the page was not flagged"
assert pin(box, (1,)), "a pin on the wrong page was not flagged"
cc.VISUAL = real_pins

print("crosscheck self-test OK")

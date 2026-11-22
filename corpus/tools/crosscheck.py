"""Independent check of corpus/passages.json against the saved sources.
Usage: python -I -X utf8 crosscheck.py <repo_dir>      (repo_dir = the claim-navigator folder)

The cutter (build_passages.py) reads the PDFs with pdftotext and the RBI web page with Python's html.parser. This script
reads every source again with PyMuPDF instead (for the RBI page, PyMuPDF's own HTML engine), so a cutting or cleaning
mistake in the cutter cannot hide here. A passage passes when its words occur in the source's words in the same order with
nothing added and nothing missing; whitespace and line breaks are ignored. Failures are printed for a person to triage.
"""
import difflib
import hashlib
import json
import re
import sys
from collections import Counter
from functools import lru_cache
from pathlib import Path

import pymupdf

LIG = {0xFB00: "ff", 0xFB01: "fi", 0xFB02: "fl", 0xFB03: "ffi", 0xFB04: "ffl", 0xFB05: "st", 0xFB06: "st"}


def words(text):
    """Split into words. Both sides get the same folding, so only spacing that the two readers disagree about is levelled:
    ligatures, the length of a blank-field run and the spaces around it, and spaces after a hyphen (a line break)."""
    t = re.sub(r"_{3,}", "____", text.translate(LIG))
    t = re.sub(r"\s*____\s*", " ____ ", t)
    return re.sub(r"-\s+", "-", t).split()


@lru_cache
def sources(repo):
    return json.loads((Path(repo) / "corpus/passages.json").read_text(encoding="utf-8"))["sources"]


# Page numbers printed in the margin of four sources: what the whole block says, and which margin. The cutter removes the
# same lines by text (build_passages.py); here a block goes only if it matches AND sits in the margin, found on the pages.
FURN = {
    "sbi-forms": (re.compile(r"\d+/\d+"), "bottom"),
    "hdfc-policy": (re.compile(r"\d{1,3} Comprehensive Deposit Policy June 2025"), "bottom"),
    "icici-policy": (re.compile(r"P a g e \d+ \| 10"), "bottom"),
    "icici-annex-2": (re.compile(r"Pg\. No\. \d+/6"), "top"),
}


def page_blocks(page, sid):
    """(kept, removed): the page's text blocks, with the page number split off. The same words inside the page stay."""
    pattern, edge = FURN.get(sid, (None, None))
    h = page.rect.height
    kept, removed = [], []
    for x0, y0, x1, y1, text, _, kind in page.get_text("blocks"):
        if kind:  # an image, not text
            continue
        in_margin = y0 > 0.88 * h if edge == "bottom" else y1 < 0.05 * h
        (removed if pattern and in_margin and pattern.fullmatch(" ".join(text.split())) else kept).append(text)
    return kept, removed


def read(text, sid):
    """text -> words, the way a source is read. SBI's rupee sign is stored as a backtick in its PDF: the span's font is named
    "Rupee" and the rendered page shows the rupee sign (looked at on 2026-11-21, page 9 of the forms PDF, "Amounts up to")."""
    if sid == "sbi-forms":
        text = re.sub(r"`(?=\d)", "₹", text)
    return words(text)


@lru_cache
def source_text(repo, sid):
    """The source's words, one space apart, from PyMuPDF, without the page numbers in the margins."""
    doc = pymupdf.open(Path(repo) / sources(repo)[sid]["file"])
    return " ".join(read("\n".join("\n".join(page_blocks(page, sid)[0]) for page in doc), sid))


@lru_cache
def page_words(repo, sid, n):
    """The words on page n (counted from 0) of a PDF source, read the same way."""
    page = pymupdf.open(Path(repo) / sources(repo)[sid]["file"])[n]
    return read("\n".join(page_blocks(page, sid)[0]), sid)


# Passages that the page lays out as boxes or tables. The two readers flatten those in different orders, so the passage's
# words are in the source but not in one run. A person compared each with the rendered page and found the same words and
# nothing else. id -> (hash of the text that was compared, the pages it was compared on, counted from 0).
# All eight were compared with the rendered pages on 2026-11-21. Only the reading order differed, apart from one stray space
# in "(f )" in sbi.i-b.2, which the cutter now removes. Two things stay as the page has them: HDFC I-B para 2 (h) prints
# "(Hindu, Mohammedan, etc." with no closing bracket, and the ICICI Annex 2 forms print "Treaceable".
VISUAL = {
    "sbi.i-b.2": ("54d004199690", (4, 5)),  # sbi-forms, Annex I-B, para 2: tables (g) and (h) are flattened
    "hdfc.i-b.2": ("fd9aa7359a8a", (0, 1)),  # hdfc-i-b, Annex I-B, para 2: tables (g) and (h) are flattened
    "icici.annex2.set1": ("35feab6e3da3", (0,)),  # icici-annex-2, Set 1: a box of documents
    "icici.annex2.set2.a": ("cd567d4d4cfd", (0,)),  # icici-annex-2, Set 2 A: a box
    "icici.annex2.set2.b": ("b62b7bc35dbf", (0,)),  # icici-annex-2, Set 2 B: a box
    "icici.annex2.set2.c": ("3542af564ee3", (0,)),  # icici-annex-2, Set 2 C: a box with an "Any one" bracket
    "icici.annex2.5.1": ("45711c5b0869", (3,)),  # icici-annex-2, para 5.1: a box
    "icici.annex16.title": ("f64194a4b775", (0,)),  # icici-annex-16, title block: a box
}


def fingerprint(text):
    return hashlib.sha256(text.encode("utf-8")).hexdigest()[:12]


def check_visual(p, repo):
    """A pinned passage: its text must be the one that was compared, and every word must be on the pages it was compared on.
    A word missing from the passage is not found here; only the person's comparison covers that."""
    sha, pages = VISUAL[p["id"]]
    if fingerprint(p["text"]) != sha:
        return ["text changed since a person compared it with the rendered page; compare again, then update VISUAL"]
    have = Counter(w for n in pages for w in page_words(Path(repo), p["source"], n))
    extra = Counter(words(p["text"])) - have
    return [f"words that are not on page(s) {pages}: {dict(extra)}"] if extra else []


def check_passage(text, source):
    """[] if the passage's words occur in the source in order, else a list of what differs (for a person to read)."""
    p, s = words(text), source.split(" ")
    if f" {' '.join(p)} " in f" {source} ":
        return []
    grams = {}  # where each four-word run occurs in the source
    for j in range(len(s) - 3):
        grams.setdefault(tuple(s[j:j + 4]), []).append(j)
    for k in range(len(p) - 3):  # anchor on the first four-word run of the passage that the source has
        if tuple(p[k:k + 4]) in grams:
            start = max(0, grams[tuple(p[k:k + 4])][0] - k)
            break
    else:
        return ["no four-word run of the passage occurs in the source: " + " ".join(p[:10]) + " ..."]
    window = s[start:start + 2 * len(p) + 20]
    out = []
    for op, a0, a1, b0, b1 in difflib.SequenceMatcher(None, p, window, autojunk=False).get_opcodes():
        if op == "equal" or (op == "insert" and a0 == len(p)):  # the window runs past the passage's end
            continue
        ctx = " ".join(p[max(0, a0 - 4):a0])
        out.append(f"{op}: after '{ctx}' passage has {' '.join(p[a0:a1])!r}, source has {' '.join(window[b0:b1])!r}")
    return out or ["words are the same but the passage is not one contiguous run of the source"]


def check(p, repo):
    """[] if the passage p (a dict from passages.json) is found in its source, else what differs."""
    if p["id"] in VISUAL:
        return check_visual(p, repo)
    text, source = p["text"], source_text(Path(repo), p["source"])
    if p["source"].startswith("rbi"):
        # the page prints the paragraph number before the text (glued to the first word in places); the cutter keeps the
        # number in the locator, so it is put back here, which checks the locator too. A definition item ("para 4(1)") has
        # no paragraph number in its own line: its text starts with its own "(1)", which must be the one in the locator
        m = re.fullmatch(r"para (\d+)(?:\((\d+)\))?", p["locator"])
        if not m:
            return [f"RBI passage whose locator is not 'para N' or 'para N(k)': {p['locator']!r}"]
        n, k = m.groups()
        if k:
            if not text.startswith(f"({k}) "):
                return [f"locator says item ({k}) but the text starts {text[:12]!r}"]
        else:
            text = f"{n}. {text}"
            source = re.sub(r"(?<![\d.])" + n + r"\.(?=\S)", n + ". ", source)
    return check_passage(text, source)


def main(repo):
    passages = json.loads((Path(repo) / "corpus/passages.json").read_text(encoding="utf-8"))["passages"]
    bad = 0
    for p in passages:
        problems = check(p, repo)
        if problems:
            bad += 1
            print(f"FLAGGED {p['id']} ({p['source']})")
            for line in problems:
                print("    " + line)
    print(f"{len(passages)} passages checked, {bad} flagged")
    return 1 if bad else 0


if __name__ == "__main__":
    if len(sys.argv) != 2:
        sys.exit(__doc__)
    sys.exit(main(sys.argv[1]))

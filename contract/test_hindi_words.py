"""The user's Hindi review of 25 Nov 2026, applied to core's Hindi, stays applied.

Each WORD line of the review replaces one word with another, so the old word may not appear in core's Hindi any more.
Every file that holds Devanagari is also NFC: a typed nukta letter can arrive as one precomposed code point, which NFC
splits into a base letter plus U+093C, and the same word would then compare unequal to itself.
Run from the repo root: python -m pytest contract/test_hindi_words.py
"""
import os
import re
import unicodedata
from pathlib import Path

from contract.docinfo import DOC_INFO

HERE = Path(__file__).resolve().parent
ROOT = HERE.parent

OLD = {  # old form (a regex) -> the user's word
    "अदालत": "न्यायालय",  # also अदालती
    "उत्तरजीवी": "जीवित",
    "नामित": "नॉमिनी",
    "पन्ना": "पेज",
    "पन्ने": "पेज",
    "हिन्दी": "हिंदी",
    r"प्रशासन[-‐‑–]पत्र": "प्रशासन पत्र",
}
# Not scanned: corpus (verbatim source text), extras (the other session's folders, core's static/extras too), and
# eval/data (what a user types stays as typed). The real .env is never opened.
SKIP_DIRS = {".git", ".venv", "__pycache__", ".pytest_cache", "node_modules", "corpus", "extras"}
SKIP_PREFIX = ("eval/data/",)
DEVANAGARI = re.compile("[ऀ-ॿ]")

B = {  # B5, B6 and B8 of the review, as the user wrote them
    "surety_bond": "किसी तीसरे व्यक्ति का ज़मानती बंधपत्र",
    "disclaimer": "अन्य कानूनी वारिसों का दावा छोड़ने का पत्र या अनापत्ति पत्र",
    "independent_declaration": "कानूनी वारिसों के बारे में किसी स्वतंत्र व्यक्ति का घोषणा पत्र या शपथ पत्र",
}


def problems(root: Path, itself: Path = Path(__file__)) -> list[str]:
    found = []
    for dirpath, dirs, names in os.walk(root):
        dirs[:] = sorted(d for d in dirs if d not in SKIP_DIRS)
        for name in sorted(names):
            path = Path(dirpath) / name
            rel = path.relative_to(root).as_posix()
            if name.startswith(".env") or rel.startswith(SKIP_PREFIX):
                continue
            try:
                text = path.read_text(encoding="utf-8")
            except UnicodeDecodeError:
                continue  # a binary file
            if not DEVANAGARI.search(text):
                continue
            if unicodedata.normalize("NFC", text) != text:
                found.append(f"{rel}: not NFC")
            if path.resolve() == itself.resolve():
                continue  # this file names the old words
            for old, new in OLD.items():
                for hit in re.finditer(old, text):
                    line = text.count("\n", 0, hit.start()) + 1
                    found.append(f"{rel}:{line}: {hit.group()} -> {new}")
    return found


def _put(root: Path, rel: str, text: str) -> None:
    path = root / rel
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(text, encoding="utf-8")


def test_core_hindi_has_none_of_the_old_words_and_is_nfc():
    assert problems(ROOT) == []


def test_the_scanner_can_fail_and_looks_everywhere_but_where_it_must_not(tmp_path):
    for rel in ("a.txt", "static/b.js", "contract/fixtures/c.json", "engine/d.json"):
        _put(tmp_path, rel, "अदालती आदेश")
    _put(tmp_path, "e.txt", "\u0958")  # one code point, U+0958; NFC splits it into U+0915 and the nukta U+093C
    _put(tmp_path, "f.txt", "प्रशासन-पत्र")
    assert len(problems(tmp_path)) == 6
    for rel in ("corpus/raw/g.txt", "extras/h.txt", "static/extras/i.txt", "eval/data/j.json", ".venv/k.txt", ".env"):
        _put(tmp_path, rel, "अदालती आदेश")
    assert len(problems(tmp_path)) == 6


def test_the_three_document_labels_the_user_rewrote_are_as_the_user_wrote_them():
    for key, hi in B.items():
        assert DOC_INFO[key].label.hi == unicodedata.normalize("NFC", hi), key

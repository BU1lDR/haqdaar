"""Character-level tests: which characters the identifiers, the dates and the plain-text fields take.

Each identifier is checked against a reference written as character sets, not as a regex, so a loosened or
tightened pattern fails here. This file is pure ASCII: every invisible or look-alike character is written as an
escape, so an editor cannot drop or normalise it. Run from the repo root: python -m pytest contract
"""
import json
import unicodedata
from pathlib import Path

import pytest

from contract.citations import cite, passage_text
from contract.models import CaseResult, Citation, Text
from contract.test_contract import _acct, _condition, _doc, _plan, _refuses

HERE = Path(__file__).resolve().parent
LOWER = "abcdefghijklmnopqrstuvwxyz"
UPPER = LOWER.upper()
DIGIT = "0123456789"
JOINERS = "\u200c\u200d"  # zero-width non-joiner and joiner: Hindi conjuncts need them
INVISIBLE = {"Cc", "Cf", "Zl", "Zp"}  # control, format (zero-width, bidirectional, tag), line and paragraph separator
C = cite("rbi.288").model_dump()


def _scan():
    """The first character of each Unicode category, every character a plain text refuses for being invisible, and
    every decimal digit that is not 0-9."""
    first, invisible, digits = {}, [], []
    for i in range(0x110000):
        c = chr(i)
        k = unicodedata.category(c)
        first.setdefault(k, c)
        if k in INVISIBLE and c not in JOINERS:
            invisible.append(c)
        if k == "Nd" and i > 127:
            digits.append(c)
    return first, invisible, digits


FIRST_OF_CATEGORY, INVISIBLE_CHARS, NON_ASCII_DIGITS = _scan()
# every ASCII character, plus look-alikes and invisible ones a loose pattern might let through: e acute, Kelvin sign,
# fullwidth a, Arabic-Indic one, Devanagari one, fullwidth one, no-break space, NEL, line separator, ZWSP, ZWJ
ALPHABET = [chr(i) for i in range(128)] + list("\u00e9\u212a\uff41\u0661\u0967\uff11\u00a0\u0085\u2028\u200b\u200d")

IDENTIFIERS = {  # name: (builder taking s, characters allowed first, characters allowed after, longest)
    "account id": (lambda s: _acct(id=s), LOWER + DIGIT, LOWER + DIGIT + "_-", 32),
    "plan account id": (lambda s: _plan(account_id=s), LOWER + DIGIT, LOWER + DIGIT + "_-", 32),
    "passage id": (
        lambda s: Citation(**{**C, "passage_id": s}), UPPER + LOWER + DIGIT, UPPER + LOWER + DIGIT + "._-", 64),
    "source": (lambda s: Citation(**{**C, "source": s}), LOWER + DIGIT, LOWER + DIGIT + "-", 64),
    "condition key": (lambda s: _condition(key=s), LOWER, LOWER + DIGIT + "_", 40),
}


@pytest.mark.parametrize("name", IDENTIFIERS)
def test_an_identifier_takes_exactly_the_characters_and_length_its_shape_allows(name):
    make, first, rest, longest = IDENTIFIERS[name]
    candidates = ["a" * n for n in (0, 1, 2, longest - 1, longest, longest + 1, longest + 2)]
    for c in ALPHABET:
        candidates += [c, c + "a", "a" + c, "a" + c + "a"]
    for s in candidates:
        fits = 1 <= len(s) <= longest and s[0] in first and all(c in rest for c in s[1:])
        assert _refuses(make, s=s) is not fits, (name, ascii(s))


def test_a_fact_pointer_takes_exactly_slash_separated_lowercase_names():
    names = LOWER + DIGIT + "_"
    candidates = ["", "/", "/a", "/a/b/c", "a", "//a", "/a/", "/a//b"]
    for c in ALPHABET:
        candidates += ["/" + c, "/a" + c, "/a" + c + "b", c + "/a", "/a/" + c]
    for s in candidates:
        fits = s.startswith("/") and all(seg and all(c in names for c in seg) for seg in s[1:].split("/"))
        assert _refuses(_condition, facts=[s]) is not fits, ascii(s)


def _with(date, i, c):
    return date[:i] + c + date[i + 1:]


def test_a_date_takes_a_digit_0_to_9_in_each_digit_place_a_hyphen_between_and_nothing_else():
    # the shape is checked, not the calendar: "2025-96-18" passes
    plans = [_plan()]
    dates = (
        ("2025-06-18", lambda s: Citation(**{**C, "as_of": s})),
        ("2026-11-21", lambda s: CaseResult(corpus_retrieved=s, plans=plans)),
    )
    for date, make in dates:
        for i in range(len(date)):
            fits = "-" if date[i] == "-" else DIGIT
            for c in ALPHABET:
                assert _refuses(make, s=_with(date, i, c)) is (c not in fits), (i, ascii(c))
            for d in NON_ASCII_DIGITS:
                assert _refuses(make, s=_with(date, i, d)), (i, ascii(d))
        for c in ALPHABET:
            assert _refuses(make, s=date + c) and _refuses(make, s=c + date), ascii(c)


# What a plain text refuses: markup, and every character that is not visible or shares a line with the next.
REFUSED = ["<", ">"] + INVISIBLE_CHARS + NON_ASCII_DIGITS
# The characters the README names, so a scan that stops finding one fails here: NUL, tab, newline, carriage return,
# escape, DEL, NEL, line and paragraph separator, zero-width space, left-to-right and right-to-left marks, the
# right-to-left override, left-to-right isolate, pop isolate, word joiner, byte order mark, soft hyphen, Arabic
# letter mark, and the first tag character.
NAMED = "\x00\t\n\r\x1b\x7f\x85\u2028\u2029\u200b\u200e\u200f\u202e\u2066\u2069\u2060\ufeff\u00ad\u061c\U000e0001"
# What it takes, so a tightened check fails a test and has to be a decision: the corpus's own punctuation, Hindi
# letters and signs, accented letters, spaces, every printable ASCII character but < and >, and look-alikes that are
# not control, format or separator characters (documented in the README as the ceiling of the check).
ACCEPTED = (
    list(JOINERS)
    + [" ", "\u00a0", "\u3000"]  # space, no-break space, ideographic space: blank alone, fine inside a sentence
    + list("\u2018\u2019\u201c\u201d\u2013\u2014\u2022\u20b9\u2610\u2026")  # quotes, dashes, bullet, rupee, box, dots
    + list("\u0964\u0965\u0970\u0903\u093e\u094d\u0915")  # danda, double danda, abbreviation sign, visarga, matra, virama, ka
    + list("\u00e9\u212a\uff41")  # e acute, Kelvin sign, fullwidth a
    + [chr(i) for i in range(0x20, 0x7F) if chr(i) not in "<>"]
    # the ceiling: Hangul filler, braille blank, combining grapheme joiner, variation selector 16, one half,
    # superscript two, Roman numeral one
    + list("\u3164\u2800\u034f\ufe0f\u00bd\u00b2\u2160")
)
# nothing a person could see: empty, spaces of every width, a tab, and joiners alone or between spaces
BLANK = ["", " ", "   ", "\t", "\u00a0", "\u3000", "\u2003", "\u200c", "\u200d", "\u200c\u200d", " \u200d "]

SITES = {  # every string a person reads
    "Text.en": lambda s: Text(en=s),
    "Text.hi": lambda s: Text(en="x", hi=s),
    "Doc.name": lambda s: _doc(name=s),
    "Doc.form": lambda s: _doc(form=s),
    "Citation.source_title": lambda s: Citation(**{**C, "source_title": s}),
    "Citation.locator": lambda s: Citation(**{**C, "locator": s}),
}


def _placed(c):
    return c + "a", "a" + c, "a" + c + "b"


@pytest.mark.parametrize("site", SITES)
def test_a_plain_text_refuses_markup_invisible_characters_and_digits_other_than_0_to_9(site):
    for c in NAMED:
        assert c in REFUSED, ascii(c)  # the scan finds what the README names
    for c in REFUSED:
        for s in _placed(c):
            assert _refuses(SITES[site], s=s), (site, ascii(s))


@pytest.mark.parametrize("site", SITES)
def test_a_plain_text_takes_the_characters_real_text_needs(site):
    for c in ACCEPTED:
        for s in _placed(c):
            assert not _refuses(SITES[site], s=s), (site, ascii(s))


@pytest.mark.parametrize("site", SITES)
def test_a_plain_text_that_shows_nothing_is_refused(site):
    for s in BLANK:
        assert _refuses(SITES[site], s=s), (site, ascii(s))


@pytest.mark.parametrize("category", sorted(set(FIRST_OF_CATEGORY) - {"Cs"}))
def test_a_character_is_refused_when_its_category_is_control_format_or_separator_and_not_otherwise(category):
    for s in _placed(FIRST_OF_CATEGORY[category]):
        assert _refuses(Text, en=s) is (category in INVISIBLE), (category, ascii(s))


def test_a_lone_surrogate_is_refused():
    assert _refuses(Text, en="a\ud800b")


def test_a_text_is_stored_exactly_as_given():
    # padding, a decomposed letter (e and a combining acute), both Hindi conjunct forms, a no-break space
    for s in (" a  b ", "e\u0301", "\u0915\u094d\u200d\u0937", "\u0915\u094d\u200c\u0937", "a\u00a0b"):
        assert Text(en=s).en == s


def test_every_non_ascii_character_the_corpus_uses_is_accepted_in_a_document_name():
    # \n is the one control character in the corpus and is refused by design: the engine joins lines with a space
    corpus = json.loads((HERE.parent / "corpus" / "passages.json").read_text(encoding="utf-8"))
    used = {c for p in corpus["passages"] for c in passage_text(p["id"]) if not c.isascii()}
    assert used
    for c in sorted(used):
        _doc(name=f"a{c}b")

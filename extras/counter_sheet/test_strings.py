"""The sheet's own words: both languages say the same things, and every table covers exactly what the contract allows."""
import re
import string
import typing

import pytest

from contract.models import AccountKind, Bank, Condition, Need, Route, Threshold
from extras.counter_sheet import strings

DEVANAGARI = re.compile("[ऀ-ॿ]")
LATIN = re.compile("[A-Za-z]")
KEPT_IN_LATIN = re.compile(r"\b(?:SBI|HDFC|ICICI|RBI)\b")  # the review of 28 Nov 2026: these names are not written in Devanagari


def placeholders(s):
    return {name for _, name, _, _ in string.Formatter().parse(s) if name}


def test_both_languages_have_the_same_ui_strings():
    assert strings.UI["en"].keys() == strings.UI["hi"].keys()


def test_a_placeholder_in_one_language_is_in_the_other():
    for key, en in strings.UI["en"].items():
        assert placeholders(en) == placeholders(strings.UI["hi"][key]), key


def test_the_two_dated_labels_take_the_date():
    for lang in ("en", "hi"):
        assert placeholders(strings.UI[lang]["asof"]) == placeholders(strings.UI[lang]["undated"]) == {"date"}


def test_each_language_is_written_in_its_own_script():
    for key, hi in strings.UI["hi"].items():
        assert DEVANAGARI.search(hi), f"hi {key}"
        assert not DEVANAGARI.search(strings.UI["en"][key]), f"en {key}"


# Every table is keyed by the contract's own vocabulary, so a value the contract adds has to be given words here.
TABLES = [
    ("ROUTE_TITLES", typing.get_args(Route)),
    ("NEED", typing.get_args(Need)),
    ("BASIS", typing.get_args(Threshold.model_fields["basis"].annotation)),
    ("STATUS", typing.get_args(Condition.model_fields["status"].annotation)),
    ("KINDS", typing.get_args(AccountKind)),
    ("BANKS", typing.get_args(Bank)),
]


@pytest.mark.parametrize("table, allowed", TABLES)
def test_every_value_the_contract_allows_has_words_and_nothing_else_does(table, allowed):
    assert allowed and set(getattr(strings, table)) == set(allowed)


@pytest.mark.parametrize("table", [name for name, _ in TABLES if name != "BANKS"])
def test_every_term_is_given_in_both_languages_each_in_its_own_script(table):
    for key, words in getattr(strings, table).items():
        assert set(words) == {"en", "hi"}, key
        assert words["en"] and not DEVANAGARI.search(words["en"]), key
        assert DEVANAGARI.search(words["hi"]), key


def hindi_words():
    """Every Hindi string the sheet can print by itself, named by where it sits."""
    yield from ((f"UI {key}", text) for key, text in strings.UI["hi"].items())
    for table in ("ROUTE_TITLES", "STATUS", "NEED", "BASIS", "KINDS"):
        yield from ((f"{table} {key}", words["hi"]) for key, words in getattr(strings, table).items())


def test_the_hindi_words_hold_no_english_ones():
    """The sheet marks an English word as English (lang="en") wherever it prints one, such as a bank's name. Its own Hindi
    is all Hindi, so a string that is half English is a slip, and the script test above would not see it."""
    for where, text in hindi_words():
        assert not LATIN.search(KEPT_IN_LATIN.sub("", re.sub(r"\{\w+\}", "", text))), where  # a placeholder such as {date} is not a word


def test_bank_names_are_plain_names_with_no_script_of_their_own():
    for key, name in strings.BANKS.items():
        assert name and not DEVANAGARI.search(name), key


# The texts the user's review of 25 November 2026 changed, pinned letter for letter (the ids are the review sheet's).
REVIEWED = [
    ("A4", strings.ROUTE_TITLES["nominee_or_survivor"]["hi"], "नॉमिनी या जीवित खाताधारक"),
    ("A7", strings.ROUTE_TITLES["will_with_probate"]["hi"], "वसीयत, प्रोबेट या प्रशासन पत्र सहित"),
    ("A9", strings.ROUTE_TITLES["disputed_or_restrained"]["hi"], "विवादित दावा या न्यायालय का आदेश"),
    ("D2", strings.UI["hi"]["retrieved"], "स्रोत दस्तावेज़ प्राप्त करने की तारीख"),
    ("D2 English", strings.UI["en"]["retrieved"], "Source documents retrieved on"),
    ("D3", strings.UI["hi"]["path"], "निर्णय की शर्तें"),
    ("D17", strings.UI["hi"]["draft"], "मसौदा: इस पेज की हिंदी की अभी समीक्षा नहीं हुई है। दस्तावेज़ों के अंग्रेज़ी नाम बैंक के अपने शब्द हैं।"),
    # D18's closing was changed by the review of 28 Nov 2026 (governs = मान्य, as in the page notice and the gathering list).
    ("D18", strings.UI["hi"]["policy_fallback"], "यह ऊपर दी गई तारीख को प्राप्त स्रोत दस्तावेज़ों पर आधारित मार्गदर्शन है, कानूनी सलाह नहीं। बैंक की मौजूदा नीति ही मान्य है।"),
    ("D20", strings.STATUS["unknown"]["hi"], "अभी तय नहीं"),
]


def test_every_text_the_review_changed_reads_exactly_as_the_user_wrote_it():
    assert [id for id, now, wanted in REVIEWED if now != wanted] == []  # ids are ASCII, so a failure reads on any console

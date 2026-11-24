"""What the copilot accepts from a person. `clean` turns what was typed into one line of plain text, or refuses it.
`personal_data` says whether that line has the shape of an identifier the copilot should never be sent: an account number, an
Aadhaar number, a mobile number or a PAN. It is a screen and not a guarantee: a name, or a number spelled out in words, passes."""
import traceback

import pytest

from extras.copilot.screen import clean, personal_data

MARKER = "marker-4271"


def shown(error):
    """What a log of this error would hold: its message and every error it came from, with the lines of code that raised them."""
    return "".join(traceback.format_exception(error)).lower()


# ---- one line of plain text -----------------------------------------------------------------------------------------

def test_every_ascii_and_control_whitespace_becomes_one_space_and_the_ends_are_trimmed():
    assert clean("  a \t b\n\nc\r\x0b\x0cd\x1ce\x1f f\x85g  ", 400) == "a b c d e f g"


def test_the_unicode_spaces_and_line_and_paragraph_separators_are_whitespace_too():
    assert clean("a\xa0b\u2028c\u2029d\u202fe\u3000f\u2003g", 400) == "a b c d e f g"


def test_digits_of_every_script_are_written_0_to_9():
    assert clean("₹१,५०,००० ٤٥٦ ７８９", 400) == "₹1,50,000 456 789"


def test_a_character_that_only_looks_like_a_digit_is_left_alone():
    assert clean("² ½ ①", 400) == "² ½ ①"


def test_nothing_else_is_changed_not_even_to_a_composed_form_and_angle_brackets_are_allowed():
    text = "\u0958\u0959\u095a a < b > c & \"d\""  # the first three are single letters that a normalising step would split in two
    assert clean(text, 400) == text


def test_the_joiners_that_hindi_conjuncts_need_are_kept():
    text = "क्\u200dष क्\u200cष"
    assert clean(text, 400) == text


INVISIBLE = [
    pytest.param("\x00", id="NUL"),
    pytest.param("\x07", id="bell"),
    pytest.param("\x1b", id="escape"),
    pytest.param("\x7f", id="delete"),
    pytest.param("\u00ad", id="soft hyphen"),
    pytest.param("\u200b", id="zero-width space"),
    pytest.param("\u200e", id="left-to-right mark"),
    pytest.param("\u202e", id="right-to-left override"),
    pytest.param("\u2066", id="isolate"),
    pytest.param("\ufeff", id="byte order mark"),
    pytest.param("\U000e0041", id="tag letter"),
    pytest.param("\ud800", id="lone surrogate"),
]


@pytest.mark.parametrize("char", INVISIBLE)
def test_a_control_or_invisible_character_is_refused_wherever_it_is(char):
    for text in (f"a{char}b", f"{char}a", f"a{char}"):
        with pytest.raises(ValueError):
            clean(text, 400)


@pytest.mark.parametrize("text", ["", " ", "\n\t \u00a0", "\u200d", " \u200c\u200d "])
def test_a_line_with_nothing_in_it_is_refused(text):
    with pytest.raises(ValueError):
        clean(text, 400)


def test_the_limit_counts_what_is_left_after_cleaning():
    assert clean("a" * 400, 400) == "a" * 400
    assert clean(" \n " * 300 + "a" * 400, 400) == "a" * 400
    with pytest.raises(ValueError):
        clean("a" * 401, 400)
    with pytest.raises(ValueError):
        clean("a " * 201, 400)  # 201 letters and 200 spaces: whitespace that is kept still counts


def test_a_refusal_says_nothing_about_the_text():
    for text in (MARKER + "\u200b", MARKER * 100, " "):
        with pytest.raises(ValueError) as caught:
            clean(text, 50)
        assert MARKER not in str(caught.value).lower()
        assert MARKER not in shown(caught.value)


# ---- the shape of an identifier -------------------------------------------------------------------------------------

@pytest.mark.parametrize("text", [
    "123456789", "my account is 12345678901", "SBI 00000000000000", "x123456789y", "१२३४५६७८९",
])
def test_nine_digits_in_a_row_are_personal_data(text):
    assert personal_data(text)


@pytest.mark.parametrize("text", [
    "12345678", "balance 10000000 rupees",
    "₹1,00,00,000", "₹12,34,56,789", "balance 25,00,000", "२५,००,०००", "15 lakh",
    "2 accounts, 3 banks and 1 will", "he died on 12/03/2026", "he died on 12-03-2026", "he died on 12 03 2026",
])
def test_amounts_dates_and_counts_are_not_personal_data(text):
    assert not personal_data(text)


@pytest.mark.parametrize("text", [
    "1234 5678 9012", "1234-5678-9012", "aadhaar:1234 5678 9012.", "ref1234 5678 9012",
    "१२३४ ५६७८ ९०१२",
])
def test_twelve_digits_in_three_groups_of_four_are_personal_data(text):
    assert personal_data(text)


@pytest.mark.parametrize("text", ["1234 5678", "1234 5678 901", "1234 5678 90123", "11234 5678 9012", "1234,5678,9012", "1234 5678_9012"])
def test_other_groupings_of_digits_are_not_an_aadhaar_number(text):
    assert not personal_data(text)


@pytest.mark.parametrize("text", [
    "98765 43210", "98765-43210", "+91 98765 43210", "call 60000 00000.", "70000 11111", "९८७६५ ४३२१०",
])
def test_two_groups_of_five_digits_that_start_like_a_mobile_number_are_personal_data(text):
    assert personal_data(text)


@pytest.mark.parametrize("text", ["12345 67890", "50000-10000", "balance between 20000-30000", "98765 4321", "98765 432101", "498765 43210", "9876 54321"])
def test_other_pairs_of_digit_groups_are_not_a_mobile_number(text):
    assert not personal_data(text)


@pytest.mark.parametrize("text", ["ABCDE1234F", "abcde1234f", "my pan is ABCDE1234F.", "pan:ABCDE1234F", "ABCDE१२३४F"])
def test_five_letters_four_digits_and_a_letter_are_personal_data(text):
    assert personal_data(text)


@pytest.mark.parametrize("text", ["ABCDE1234", "ABCD1234F", "ABCDE12345F", "ABCDEF1234F", "ABCDE1234FG", "xABCDE1234F", "ABCDE 1234 F"])
def test_other_mixes_of_letters_and_digits_are_not_a_pan(text):
    assert not personal_data(text)


@pytest.mark.parametrize("text", [
    "What if my father had left a will?",
    "अगर पिताजी ने वसीयत छोड़ी हो तो क्या होगा?",
    "Suppose the HDFC account has a nominee and the claimant is the spouse",
    "Papa ka SBI account joint tha, balance 20 lakh se zyada hai to?",
    "What if the SBI balance is above 15,00,000 and there is a dispute?",
    "What changes if the account is a term deposit of Rs 5000000?",
    "What if the second holder is alive and the balance is 20000-30000?",
])
def test_ordinary_questions_are_not_personal_data(text):
    assert not personal_data(text)


def test_known_ceiling_digits_in_many_small_groups_and_numbers_in_words_are_not_caught():
    """The notice on the page asks people not to type these; the screen only catches the usual shapes."""
    assert not personal_data("9 8 7 6 5 4 3 2 1 0")
    assert not personal_data("98-76-54-32-10")
    assert not personal_data("nine eight seven six five four three two one zero")

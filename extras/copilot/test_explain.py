"""The copilot's prose: what the model writes once the rule engine has answered. `guard` gives it back as it may be shown, or None
when it may not be, and then the user gets the diff alone. The numbers rule is the point: a figure that neither the person nor the
rule engine gave the model is the one thing the prose must not add."""
import pytest

from extras.copilot.explain import guard

GIVEN = ['{"inr":1500000,"text":"above 15,00,000"}']  # what the rule engine said, as the model read it: the one figure is 1500000


# ---- plain text, as one line ----------------------------------------------------------------------------------------

def test_plain_sentences_without_figures_are_returned_as_they_are():
    text = "The nominee route replaces the legal heir route, so the legal heir certificate is no longer needed."
    assert guard(text, []) == text


def test_whitespace_of_every_kind_is_one_space_and_the_ends_are_trimmed():
    assert guard("  one\n\ttwo\u00a0 three \r\n", []) == "one two three"


def test_the_joiners_that_hindi_conjuncts_need_are_kept():
    text = "क्\u200dष क्\u200cष"
    assert guard(text, []) == text


@pytest.mark.parametrize("text", [
    "a < b", "a > b", "<b>bold</b>", "a\u200bb", "a\x00b", "a\ud800b", "", " \n ", "\u200d", None, 15, b"text", ["text"],
])
def test_anything_that_is_not_one_line_of_plain_text_is_refused(text):
    assert guard(text, GIVEN) is None


def test_the_limit_is_800_characters_once_the_line_is_cleaned_and_a_longer_one_is_refused_not_cut():
    assert guard("a" * 800, []) == "a" * 800
    assert guard(" \n " * 400 + "a" * 800, []) == "a" * 800
    assert guard("a" * 801, []) is None


# ---- the numbers rule -----------------------------------------------------------------------------------------------

@pytest.mark.parametrize("text", [
    "The limit is 1500000.", "The limit is 15,00,000.", "The limit is 1,500,000.", "The limit is ₹15,00,000, so a bond is needed.",
])
def test_a_figure_the_rule_engine_gave_may_be_repeated_however_it_is_grouped(text):
    assert guard(text, GIVEN) == text


def test_the_pool_may_group_the_figure_and_the_prose_may_not():
    assert guard("The limit is 1500000.", ["above 15,00,000"]) == "The limit is 1500000."


def test_a_figure_nobody_gave_is_refused():
    assert guard("It takes 15 days.", GIVEN) is None
    assert guard("It takes 15 days.", []) is None


def test_every_figure_must_have_been_given_and_they_may_come_from_different_places():
    assert guard("Between 100 and 200.", ["100"]) is None
    assert guard("Between 100 and 200.", ["100", "and 200"]) == "Between 100 and 200."


def test_a_figure_inside_a_word_counts():
    assert guard("in15days", GIVEN) is None
    assert guard("Form-15", GIVEN) is None


@pytest.mark.parametrize("given, text, shown", [
    ("2.5", "2.5", True), ("2.5", "2", False), ("2", "2.5", False), ("2.50", "2.5", False), ("2", "2.", True),
])
def test_a_decimal_is_one_figure_and_not_two(given, text, shown):
    assert (guard(text, [given]) == text) is shown


def test_a_comma_is_part_of_a_figure_only_where_it_groups_digits():
    assert guard("Forms 1, 5 and 10", ["15", "10"]) is None  # 1 and 5, not 15
    assert guard("Forms 1,5 and 10", ["15", "10"]) is None
    assert guard("Forms 5,10,15", ["5", "10", "15"]) == "Forms 5,10,15"
    assert guard("Forms 5,10,15", ["51015"]) is None
    assert guard("Forms 1234,567", ["1234567"]) is None


def test_the_figures_of_the_prose_are_returned_in_0_to_9_and_those_of_the_pool_are_read_in_any_script():
    assert guard("सीमा १५,००,००० है", ["limit 1500000"]) == "सीमा 15,00,000 है"
    assert guard("limit 1500000", ["सीमा १५,००,०००"]) == "limit 1500000"


def test_known_ceiling_a_figure_in_words_or_as_a_sign_is_not_caught():
    """The page calls the prose automated and unreviewed, and the diff next to it is the answer."""
    for text in ("It takes fifteen days.", "It takes \u00bd the time.", "It takes \u2461 days."):
        assert guard(text, GIVEN) == text

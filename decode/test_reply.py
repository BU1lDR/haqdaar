"""The draft reply is a fixed template around the letter's own words and the corpus's own citations: no model prose, no claim
about timelines, and never a word that says the bank is wrong. ASCII only.
"""
import pytest

from contract.citations import cite, passage_text
from decode.models import Request
from decode.reply import draft
from qa.models import Passage


def passage(i):
    return Passage(citation=cite(i), text=passage_text(i))


COVERED = Request(quote="Succession Certificate", doc="succession_certificate", passages=[passage("rbi.286")])
UNCOVERED = Request(quote="a cancelled cheque of the claimant", doc=None, passages=[])


@pytest.mark.parametrize("bank, name", [("sbi", "State Bank of India"), ("hdfc", "HDFC Bank"), ("icici", "ICICI Bank")])
def test_the_draft_is_addressed_to_the_branch_manager_of_the_chosen_bank(bank, name):
    assert draft(bank, [COVERED]).startswith(f"To,\nThe Branch Manager,\n{name}\n")


def test_nothing_found_means_no_draft():
    assert draft("sbi", []) == ""


def test_each_request_is_numbered_in_the_letters_order_and_quoted():
    text = draft("sbi", [COVERED, UNCOVERED])
    first = text.index('1. Your letter asks for: "Succession Certificate"')
    second = text.index('2. Your letter asks for: "a cancelled cheque of the claimant"')
    assert first < second


def test_a_covered_request_names_the_documents_by_title_and_locator_and_gives_none_of_their_words():
    c = cite("rbi.286")
    text = draft("sbi", [COVERED])
    assert f"{c.source_title}, {c.locator}" in text
    assert passage_text("rbi.286")[:80] not in text
    assert "Please tell me in writing whether they apply to my claim and what exactly I should send." in text


def test_several_documents_are_listed_once_each_with_a_semicolon_between():
    two = Request(quote="x", doc=None, passages=[passage("rbi.286"), passage("rbi.284")])
    text = draft("sbi", [two])
    a, b = cite("rbi.286"), cite("rbi.284")
    assert f"{a.source_title}, {a.locator}; {b.source_title}, {b.locator}." in text


def test_an_uncovered_request_asks_which_rule_asks_for_it():
    text = draft("sbi", [UNCOVERED])
    assert "Please tell me in writing which rule asks for it." in text
    assert "These documents deal with it" not in text


def test_the_template_is_ascii_and_never_says_the_bank_is_wrong_or_gives_a_time():
    text = draft("sbi", [UNCOVERED])
    assert text.isascii()
    for word in ("illegal", "wrong", "refuse", "unlawful", "days", "weeks", "months", "deadline", "must", "legal advice"):
        assert word not in text.lower()


def test_the_blanks_are_marked_for_the_family_to_fill_in():
    text = draft("sbi", [COVERED])
    for blank in ("[Branch name and address]", "[date]", "[date or reference number of your letter]", "[Your name]",
                  "[Your relationship to the deceased account holder]", "[Phone number]"):
        assert blank in text


def test_the_draft_ends_by_asking_for_the_whole_list_in_one_letter():
    text = draft("hdfc", [COVERED, UNCOVERED])
    assert "complete list" in text and "in one letter" in text
    assert text.rstrip().endswith("[Phone number]")

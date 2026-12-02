"""The page's text (static/strings.js) has a text for everything that only the server can make it say.

web_tests/strings.test.mjs covers what the card, the contract and the result view ask for. This covers what comes from the
server: its error names, the reasons it refuses a text and the notices that come back with a draft.
"""
import ast
import inspect
import re
import textwrap
import typing
from pathlib import Path

import pytest

from app.errors import MESSAGES
from decode.core import MAX_LETTER
from intake.core import MAX_TEXT, Rejected, screen
from intake.models import Notice

TABLE = Path(__file__).resolve().parent.parent / "static" / "strings.js"
ENTRY = re.compile(r'^ {2}"([^"]+)": \{', re.M)  # web_tests/strings.test.mjs checks that this finds every entry, once
PROBES = {"empty": "", "too_long": "x" * (MAX_TEXT + 1), "long_number": "1234567890", "pan": "ABCDE1234F", "email": "a@b.co"}


def keys_in(path=TABLE):
    """Every key the table defines."""
    return set(ENTRY.findall(Path(path).read_text(encoding="utf-8")))


def refusals():
    """The reasons `screen` can give: every plain word it holds in quotes, apart from its docstring."""
    fn = ast.parse(textwrap.dedent(inspect.getsource(screen))).body[0]
    body = fn.body[1:] if ast.get_docstring(fn) else fn.body
    return {
        c.value
        for stmt in body
        for c in ast.walk(stmt)
        if isinstance(c, ast.Constant) and isinstance(c.value, str) and c.value.isidentifier()
    }


def required():
    """Every text the page may be asked for because the server said something."""
    errors = set(MESSAGES) | {"not_covered"}  # not_covered is the engine's own refusal: it has no fixed message
    notices = typing.get_args(Notice.model_fields["kind"].annotation)
    return {f"error.{e}" for e in errors} | {f"reject.{r}" for r in refusals()} | {f"notice.{k}" for k in notices}


def test_the_page_has_a_text_for_everything_the_server_can_say():
    assert {"error.server_error", "error.not_covered", "reject.pan", "notice.balance_approximate"} <= required(), "the search found too little"
    assert sorted(required() - keys_in()) == []


def test_each_way_to_refuse_a_text_is_known_and_gives_its_own_reason():
    assert refusals() == set(PROBES), "screen() and PROBES disagree: add or drop a probe and its page text"
    for reason, text in PROBES.items():
        with pytest.raises(Rejected) as e:
            screen(text)
        assert e.value.reason == reason


def test_the_length_the_page_names_for_a_text_is_the_one_the_server_allows():
    said = re.search(r"export const MAX_TEXT = (\d+);", (TABLE.parent / "card.js").read_text(encoding="utf-8"))
    assert said and int(said.group(1)) == MAX_TEXT


def test_the_length_the_page_names_for_a_letter_is_the_one_the_server_allows():
    said = re.search(r"export const MAX_LETTER = (\d+);", (TABLE.parent / "letter.js").read_text(encoding="utf-8"))
    assert said and int(said.group(1)) == MAX_LETTER

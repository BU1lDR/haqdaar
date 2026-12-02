"""Letter decoder: a bank's letter in, what it asks the family for, matched to the documents' own passages, out.

The model only reads and points: it is shown the chosen bank's passages and RBI's, copies each request out of the letter
and returns the ids of the passages that say it is required (none when no passage does). The code shows the letter's own
words (a quote not found in the letter is thrown away) and the corpus's own text and citation for each id, so a made-up
quote, rule or citation cannot reach the user. Long numbers, PANs and emails are replaced before the model sees the letter.
Nothing here calls a real model; the caller passes a client.
"""
from collections.abc import Callable
from typing import get_args

from pydantic import ValidationError

from contract.citations import cite, passage_ids, passage_text
from contract.models import Bank, DocKey
from decode.models import QUOTE_LIMIT, Decoded, Reading, Request
from decode.reply import draft
from intake.core import ATTEMPTS, Rejected, Unusable, find, normalise, redact
from qa.models import Passage

MAX_LETTER = 4000  # ponytail: two A4 pages of plain text; a longer letter is refused, not cut. Tune with real letters
Client = Callable[[str, str, list[tuple[str, str]]], "str | dict"]  # the redacted letter, the bank, every (id, text) offered


def read(letter: str, bank: str, client: Client) -> Decoded:
    """Hide what must not leave the server, ask the client, check the reply's shape (one retry), keep only the requests
    whose quotes are in the letter and show the corpus's own text for each passage id.

    `Rejected` (an empty or too long letter) is raised before the client is called. A client exception is not caught here:
    a timeout is the caller's to show, not ours to retry or hide.
    """
    if bank not in get_args(Bank):
        raise ValueError(bank)
    text = normalise(letter)
    if not text:
        raise Rejected("empty")
    if len(text) > MAX_LETTER:  # before the patterns in redact: one of them is quadratic on a long run without spaces
        raise Rejected("too_long")
    text, hidden = redact(text)
    offered = [(i, passage_text(i)) for i in passage_ids() if i.split(".")[0] in (bank, "rbi")]  # an id starts with its source
    allowed = {i for i, _ in offered}
    for _ in range(ATTEMPTS):
        reply = client(text, bank, offered)
        try:
            reading = Reading.model_validate_json(reply) if isinstance(reply, str) else Reading.model_validate(reply)
        except ValidationError:
            continue
        if any(not set(f.passage_ids) <= allowed for f in reading.requests):  # a passage the model was not given
            continue
        found = _verified(text, reading)
        if reading.requests and not found:  # it says the letter asks for things, and not one of them is in the letter
            continue
        return Decoded(bank=bank, hidden=hidden, requests=found, reply=draft(bank, found))
    raise Unusable


def _verified(text: str, reading: Reading) -> list[Request]:
    shown: dict[str, Request] = {}
    for f in reading.requests:
        quote = find(text, f.quote, QUOTE_LIMIT)
        if quote is None or quote in shown:  # not in the letter, or the same request again: the first one stands
            continue
        doc = f.doc if f.doc in get_args(DocKey) else None  # an unknown name is not a failure: the quote is still the letter's
        passages = [Passage(citation=cite(i), text=passage_text(i)) for i in dict.fromkeys(f.passage_ids)]  # each once
        shown[quote] = Request(quote=quote, doc=doc, passages=passages)
    return list(shown.values())

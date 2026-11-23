"""Q&A: a question in, the documents' own passages out.

The model only points: it is shown every passage with its id and returns the ids that answer the question. The code shows
the corpus's own text and citation for each id, so a made-up quote or citation cannot reach the user, and an empty pick
is the refusal. Nothing here calls a real model; the caller passes a client.
"""
from collections.abc import Callable

from pydantic import ValidationError

from contract.citations import cite, passage_ids, passage_text
from intake.core import ATTEMPTS, Unusable, normalise, screen
from qa.models import Answer, Passage, Pick

Client = Callable[[str, list[tuple[str, str]]], "str | dict"]  # gets the normalised question and every (id, text) in corpus order


def answer(question: str, client: Client) -> Answer:
    """Screen the question, ask the client, check the reply's shape (one retry), show the corpus's own text for each id.

    `Rejected` (the question must not leave the server) is raised before the client is called. A client exception is not
    caught here: a timeout is the caller's to show, not ours to retry or hide.
    """
    question = normalise(question)
    screen(question)  # the text screened is the text sent
    ids = passage_ids()
    offered = [(i, passage_text(i)) for i in ids]
    for _ in range(ATTEMPTS):
        reply = client(question, offered)
        try:
            pick = Pick.model_validate_json(reply) if isinstance(reply, str) else Pick.model_validate(reply)
        except ValidationError:
            continue
        if not set(pick.passage_ids) <= set(ids):  # a passage the model was not given
            continue
        shown = dict.fromkeys(pick.passage_ids)  # each passage once, in the order the model gave
        return Answer(passages=[Passage(citation=cite(i), text=passage_text(i)) for i in shown])
    raise Unusable

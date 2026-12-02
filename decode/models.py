"""The shapes the decoder works with: Reading is what the model is asked for, Decoded is what the code shows."""
from pydantic import BaseModel, ConfigDict, Field

from contract.models import Bank, DocKey
from qa.models import Passage

MAX_REQUESTS = 12  # ponytail: a guess at the most things one bank letter asks for (the eval has a ten-ask letter); a longer reading is a wrong reply
MAX_IDS = 3        # passages the model may point at for one request: the one that says it and a neighbour or two
QUOTE_LIMIT = 200  # characters of the letter shown for one request


class _M(BaseModel):
    model_config = ConfigDict(extra="forbid")


class Found(_M):
    quote: str = Field(min_length=1, max_length=QUOTE_LIMIT)  # copied from the letter; the code checks it is there
    doc: str | None  # the model's name for the document asked for; anything outside DocKey is shown as unnamed
    passage_ids: list[str] = Field(max_length=MAX_IDS)  # empty means: nothing in the documents says this is required


class Reading(_M):
    requests: list[Found] = Field(max_length=MAX_REQUESTS)  # empty means: the letter asks the family for nothing


class Request(_M):
    quote: str  # the letter's own words, never the model's
    doc: DocKey | None
    passages: list[Passage]  # the corpus's own words; empty = the documents do not say this is required


class Decoded(_M):
    bank: Bank
    hidden: int  # long numbers, PANs and emails replaced before the model read the letter
    requests: list[Request]
    reply: str  # a fixed-template draft, "" when there is nothing to reply to

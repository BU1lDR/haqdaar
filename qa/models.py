"""The shapes Q&A works with: Pick is what the model is asked for, Answer is what the code shows."""
from pydantic import BaseModel, ConfigDict, Field

from contract.models import Citation

MAX_PICKS = 8  # ponytail: a guess at the most passages one answer may cite; a longer pick is a wrong reply. Tune with the eval


class _M(BaseModel):
    model_config = ConfigDict(extra="forbid")


class Pick(_M):
    passage_ids: list[str] = Field(max_length=MAX_PICKS)  # empty means: nothing in the documents answers this


class Passage(_M):
    citation: Citation
    text: str  # the corpus's own words, never the model's


class Answer(_M):
    passages: list[Passage]  # empty = the documents do not answer

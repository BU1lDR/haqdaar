"""Citations come from the corpus only: every other module calls cite(passage_id)."""
import json
from functools import lru_cache
from pathlib import Path

from pydantic import BaseModel

from contract.models import Citation

_CORPUS = Path(__file__).resolve().parent.parent / "corpus" / "passages.json"


@lru_cache
def _load():
    data = json.loads(_CORPUS.read_text(encoding="utf-8"))
    return data["retrieved"], data["sources"], {p["id"]: p for p in data["passages"]}


def corpus_retrieved() -> str:
    return _load()[0]


def passage_ids() -> list[str]:
    """Every passage id, in the order of the corpus file. A new list each time."""
    return list(_load()[2])


def passage_text(passage_id: str) -> str:
    return _load()[2][passage_id]["text"]


def cite(passage_id: str) -> Citation:
    """KeyError for an unknown passage id: a citation to nothing must never be built."""
    _, sources, passages = _load()
    p = passages[passage_id]
    s = sources[p["source"]]
    return Citation(
        passage_id=passage_id, source=p["source"], source_title=s["title"], locator=p["locator"], as_of=s.get("asOf")
    )


def collect(obj) -> list[Citation]:
    """Every Citation inside obj (a model, or lists of them), depth first, in field order."""
    if isinstance(obj, Citation):
        return [obj]
    if isinstance(obj, BaseModel):
        return [c for name in type(obj).model_fields for c in collect(getattr(obj, name))]
    if isinstance(obj, (list, tuple)):
        return [c for x in obj for c in collect(x)]
    return []

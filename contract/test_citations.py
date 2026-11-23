"""Citations are built only from the corpus, never typed by hand."""
import json
import re
from pathlib import Path

import pytest
from pydantic import ValidationError

from contract.citations import _load, cite, collect, corpus_retrieved, passage_ids, passage_text
from contract.models import Branch, ChecklistItem, Citation, Doc, Note, Text


def test_cite_builds_a_citation_from_the_corpus():
    c = cite("rbi.288")
    assert (c.passage_id, c.source, c.locator, c.as_of) == ("rbi.288", "rbi-170md-web-page", "para 288", "2026-10-01")
    assert c.source_title.startswith("Reserve Bank of India")


def test_a_source_with_no_date_gives_as_of_none():
    assert cite("icici.annex2.set1").as_of is None


def test_cite_rejects_an_unknown_passage_id():
    with pytest.raises(KeyError):
        cite("rbi.99999")


def test_passage_text_is_the_verbatim_text():
    assert "Bond of indemnity" in passage_text("rbi.288")


def test_passage_ids_are_every_passage_of_the_corpus_file_in_its_order():
    raw = json.loads((Path(__file__).resolve().parent.parent / "corpus" / "passages.json").read_text(encoding="utf-8"))
    assert passage_ids() == [p["id"] for p in raw["passages"]]  # read apart from _load, so a wrong order or a gap shows


def test_corpus_retrieved_is_an_iso_date():
    assert re.fullmatch(r"[0-9]{4}-[0-9]{2}-[0-9]{2}", corpus_retrieved())  # \d would take any script's digits


def test_collect_finds_citations_through_nested_models_and_lists():
    a, b = cite("rbi.288"), cite("rbi.290")
    item = ChecklistItem(need="required", docs=[Doc(key="claim_form", name="Claim form", citations=[a])])
    note = Note(kind="not_stated", text=Text(en="x"), citations=[b])
    assert collect([item, note]) == [a, b]


def test_collect_takes_a_tuple_as_it_takes_a_list():
    a, b = cite("rbi.288"), cite("rbi.290")
    assert collect((a, b)) == [a, b]
    assert collect([(a,), (b,)]) == [a, b]


def test_collect_goes_through_one_model_in_field_order():
    a, b, c = cite("rbi.288"), cite("rbi.290"), cite("icici.annex2.set1")
    item = ChecklistItem(need="required", docs=[Doc(key="claim_form", name="Claim form", citations=[a])])
    note = Note(kind="not_stated", text=Text(en="x"), citations=[b])
    branch = Branch(route="legal_heir_up_to_limit", checklist=[item], notes=[note], citations=[c])
    assert list(Branch.model_fields) == ["route", "conditions", "checklist", "alternatives", "notes", "citations"]
    assert collect(branch) == [a, b, c]


def test_every_source_states_its_date_or_null():
    # cite() reads it with .get, which agrees with a plain lookup only while no source leaves the key out
    sources = _load()[1]
    assert sources and all("asOf" in s for s in sources.values())


def test_a_citation_rejects_a_malformed_as_of():
    base = cite("rbi.288").model_dump()
    for ok in ("2026", "2026-04", "2026-04-18", None):
        Citation(**{**base, "as_of": ok})
    for bad in ("21 Nov 2026", "2026-4-18", "2026-04-18T00:00"):
        with pytest.raises(ValidationError):
            Citation(**{**base, "as_of": bad})

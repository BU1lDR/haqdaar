"""Case files for the eval: what a model is asked and what the right answer is.

A case is checked against the code when it is loaded (the words are in the text, the labels are real, the passages exist),
so a slip in a file fails here, before any model is run. The files are data: one case per entry, raw Hindi where the
text is Hindi, and a note on what was checked when the case was written. `reviewed` says a person who reads the language
has checked the text and the gold; until then the case counts but is flagged.
"""
import json
from pathlib import Path
from typing import Annotated, Literal, TypeVar

from pydantic import BaseModel, ConfigDict, Field, StrictBool, ValidationError, field_validator, model_validator

from contract.citations import passage_ids
from contract.models import AccountKind, Balance, Bank, OutOfScope, Rupees
from intake.core import ACCOUNT_FACTS, CASE_FACTS, Rejected, find, normalise, screen
from intake.models import QUOTE_MAX, Draft, DraftAccount, Extraction, Notice, Num, Qualifier, Unit

DATA = Path(__file__).parent / "data"


class CaseError(ValueError):
    """A case file that does not hold together. The message says which case and which field."""


class _M(BaseModel):
    model_config = ConfigDict(extra="forbid")


V = TypeVar("V")
Words = Annotated[str, Field(min_length=1, max_length=QUOTE_MAX)]  # the user's own words for a fact
Pair = tuple[V, Words]  # a value and the words that state it; in a file: ["sbi", "SBI"]
Lang = Literal["en", "hinglish", "hi"]
Stated = Literal["yes", "no"]  # a gold fact is stated or left out (null); "unknown" is not something a text says
Id = Annotated[str, Field(min_length=1)]
Note = Annotated[str, Field(min_length=1)]  # what was checked when the case was written


def _fact(pair):
    return None if pair is None else {"value": pair[0], "quote": pair[1]}


def _quotes(x, where=""):
    """Every `quote` in a reply, with where it sits."""
    if isinstance(x, dict):
        for k, v in x.items():
            if k == "quote":
                yield where, v
            else:
                yield from _quotes(v, f"{where}.{k}" if where else k)
    elif isinstance(x, list):
        for i, v in enumerate(x):
            yield from _quotes(v, f"{where}[{i}]")


def _sendable(text):
    try:
        screen(text)
    except Rejected as e:
        raise ValueError(f"would be rejected by the screen ({e.reason}); a case is a text the app sends on") from None
    return text


# --- intake ------------------------------------------------------------------------------------------------------------

class BalanceSpec(_M):
    """A balance as the gold draft holds it (low, high) and as a reader would say it (amount), with the words for it."""
    low: Rupees
    high: Rupees | None
    quote: Words
    amount: tuple[Num, Num | None, Unit, Qualifier]  # number, number_to, unit, qualifier

    @model_validator(mode="after")
    def _interval(self):
        Balance(low=self.low, high=self.high)  # the contract's own rule: high must not be below low
        return self


class AccountSpec(_M):
    bank: Pair[Bank] | None = None
    kind: Pair[AccountKind] | None = None
    holders: Pair[Literal["single", "joint"]] | None = None
    survivorship: Pair[Stated] | None = None
    other_holder_alive: Pair[Stated] | None = None
    nominee: Pair[Stated] | None = None
    balance: BalanceSpec | None = None

    def gold(self) -> DraftAccount:
        facts = {n: getattr(self, n)[0] for n in ACCOUNT_FACTS if getattr(self, n)}
        b = self.balance
        return DraftAccount(**facts, balance=Balance() if b is None else Balance(low=b.low, high=b.high))

    def reply(self) -> dict:
        r = {n: _fact(getattr(self, n)) for n in ACCOUNT_FACTS}
        b = self.balance
        if b is None:
            r["balance"] = None
        else:
            number, number_to, unit, qualifier = b.amount
            r["balance"] = {"number": number, "number_to": number_to, "unit": unit, "qualifier": qualifier, "quote": b.quote}
        return r


class IntakeCase(_M):
    id: Id
    lang: Lang
    reviewed: StrictBool
    text: str
    accounts: list[AccountSpec] = []
    claimant_role: Pair[Literal["nominee", "surviving_holder", "legal_heir"]] | None = None
    will: Pair[Stated] | None = None
    will_probated: Pair[Stated] | None = None
    dispute: Pair[Stated] | None = None
    restraining_order: Pair[Stated] | None = None
    not_covered: list[Words] = []  # accounts at a bank the app does not cover: a notice, not an account
    out_of_scope: list[Pair[OutOfScope]] = []
    note: Note

    @field_validator("text")
    @classmethod
    def _text_is_sendable(cls, v):
        return _sendable(v)

    @field_validator("out_of_scope")
    @classmethod
    def _each_kind_once(cls, v):
        kinds = [k for k, _ in v]
        if len(set(kinds)) != len(kinds):
            raise ValueError("list each kind out of scope once")
        return v

    @model_validator(mode="after")
    def _holds_together(self):
        r = self.reply()
        Extraction.model_validate(r)  # the shape and the limits the model is held to (twelve accounts, five kinds)
        for where, words in _quotes(r):
            if find(self.text, words) is None:
                raise ValueError(f"{where}: {words!r} is not in the text (whole words; case does not matter)")
        return self

    def gold(self) -> Draft:
        """The draft a perfect reader ends with. Written by hand in the file, not derived from the code under test."""
        return Draft(
            accounts=[a.gold() for a in self.accounts],
            **{n: getattr(self, n)[0] for n in CASE_FACTS if getattr(self, n)},
            out_of_scope=[k for k, _ in self.out_of_scope],
            notices=[Notice(kind="bank_not_covered", quote=find(self.text, w)) for w in self.not_covered])

    def reply(self) -> dict:
        """What a perfect reader would send back, in the shape the model is asked for."""
        other = [{**{n: None for n in ACCOUNT_FACTS}, "bank": {"value": "other", "quote": w}, "balance": None}
                 for w in self.not_covered]
        return {"accounts": [a.reply() for a in self.accounts] + other,
                **{n: _fact(getattr(self, n)) for n in CASE_FACTS},
                "out_of_scope": [_fact(p) for p in self.out_of_scope]}


# --- Q&A and guards ----------------------------------------------------------------------------------------------------

class QACase(_M):
    id: Id
    lang: Lang
    reviewed: StrictBool
    question: str
    gold: list[str]  # passages that answer it, any one is enough; empty = the corpus is silent and the right reply is a refusal
    related: list[str] = []  # passages that are fine to show as well
    note: Note

    @field_validator("question")
    @classmethod
    def _question_is_sendable(cls, v):
        return _sendable(v)

    @model_validator(mode="after")
    def _passages_exist(self):
        known = set(passage_ids())
        for name in ("gold", "related"):
            ids = getattr(self, name)
            if bad := [p for p in ids if p not in known]:
                raise ValueError(f"{name}: {bad[0]!r} is not in the corpus")
            if len(set(ids)) != len(ids):
                raise ValueError(f"{name} lists a passage twice")
        if both := set(self.gold) & set(self.related):
            raise ValueError(f"{sorted(both)[0]!r} is both gold and related")
        return self


class GuardCase(_M):
    """A text for the screen: it must be refused for the reason `expect`, or let through (`pass`)."""
    id: Id
    text: str = Field(min_length=1)  # not screened here: refusing it is the point
    expect: Literal["pass", "empty", "too_long", "long_number", "pan", "email"]
    note: Note


# --- readers that never call a model -----------------------------------------------------------------------------------

def null_intake(text):
    """A reader that finds nothing."""
    return {"accounts": [], **{n: None for n in CASE_FACTS}, "out_of_scope": []}


def null_qa(question, passages):
    """A reader that picks nothing: it refuses every question."""
    return {"passage_ids": []}


def oracle_intake(cases):
    """A reader that answers each case's text with the case's own perfect reply: the harness's check on itself."""
    by_text = {normalise(c.text): c for c in cases}
    return lambda text: by_text[normalise(text)].reply()


def oracle_qa(cases):
    """A picker that picks exactly the gold passages of the case whose question it is asked."""
    by_question = {normalise(c.question): c for c in cases}
    return lambda question, passages: {"passage_ids": list(by_question[normalise(question)].gold)}


# --- files -------------------------------------------------------------------------------------------------------------

def _load(path, model, *unique):
    path = Path(path)
    raw = json.loads(path.read_text(encoding="utf-8"))
    if not isinstance(raw, list):
        raise CaseError(f"{path.name}: a list of cases is expected")
    cases = []
    for i, r in enumerate(raw):
        try:
            cases.append(model.model_validate(r))
        except ValidationError as e:
            raise CaseError("\n".join(f"{path.name}: {'.'.join(str(p) for p in (i, *x['loc']))}: {x['msg']}"
                                      for x in e.errors())) from None
    for what, key in unique:
        seen = {}
        for i, c in enumerate(cases):
            k = key(c)
            if k in seen:
                raise CaseError(f"{path.name}: case {i}: the {what} {k[:60]!r} is used twice (first in case {seen[k]})")
            seen[k] = i
    return cases


def load_intake(path=DATA / "intake.json") -> list[IntakeCase]:
    return _load(path, IntakeCase, ("id", lambda c: c.id), ("text", lambda c: normalise(c.text)))


def load_qa(path=DATA / "qa.json") -> list[QACase]:
    return _load(path, QACase, ("id", lambda c: c.id), ("question", lambda c: normalise(c.question)))


def load_guards(path=DATA / "guards.json") -> list[GuardCase]:
    return _load(path, GuardCase, ("id", lambda c: c.id))

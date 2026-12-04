"""The data contract: the case that goes in and the result that comes out. Pure data: no rules live here.

A shape changes only with a CONTRACT_VERSION bump (see contract/README.md).
Every fact in a Case defaults to "unknown": the intake asks only for what is missing.
"""
import unicodedata
from collections.abc import Callable
from typing import Annotated, Literal

from pydantic import AfterValidator, BaseModel, ConfigDict, Field, model_validator

CONTRACT_VERSION = "2"

# ---- the case that goes in ----------------------------------------------------------------------

Bank = Literal["sbi", "hdfc", "icici"]
AccountKind = Literal["savings", "term_deposit", "recurring_deposit"]
Tri = Literal["yes", "no", "unknown"]
Holders = Literal["single", "joint", "unknown"]
ClaimantRole = Literal["nominee", "surviving_holder", "legal_heir", "unknown"]
OutOfScope = Literal["current_account", "locker", "safe_custody", "loan", "other"]

# Whole rupees. strict: no floats, no booleans. The cap is a sanity bound, not a rule.
Rupees = Annotated[int, Field(strict=True, ge=0, le=10**12)]
AccountId = Annotated[str, Field(pattern=r"^[a-z0-9][a-z0-9_-]{0,31}$")]


class _Model(BaseModel):
    model_config = ConfigDict(extra="forbid")


class Balance(_Model):
    """An interval in whole rupees. low rounds down, high rounds up; high None means unbounded (unknown)."""

    low: Rupees = 0
    high: Rupees | None = None

    @model_validator(mode="after")
    def _ordered(self):
        if self.high is not None and self.high < self.low:
            raise ValueError("high must not be below low")
        return self


class Account(_Model):
    id: AccountId
    bank: Bank
    kind: AccountKind
    holders: Holders = "unknown"
    survivorship: Tri = "unknown"  # a joint account with a survivorship clause ("either or survivor" and the like)
    other_holder_alive: Tri = "unknown"
    nominee: Tri = "unknown"  # is a nominee registered on this account
    balance: Balance = Field(default_factory=Balance)


class Case(_Model):
    accounts: list[Account] = Field(min_length=1, max_length=12)
    claimant_role: ClaimantRole = "unknown"
    will: Tri = "unknown"
    will_probated: Tri = "unknown"
    dispute: Tri = "unknown"  # a contesting claim from anyone
    restraining_order: Tri = "unknown"  # a court order restraining payment
    out_of_scope: list[OutOfScope] = Field(default_factory=list, max_length=5)  # things the user mentioned that are not covered

    @model_validator(mode="after")
    def _unique_ids(self):
        ids = [a.id for a in self.accounts]
        if len(set(ids)) != len(ids):
            raise ValueError("account ids must be unique")
        return self


# ---- the result that comes out ------------------------------------------------------------------

DocKey = Literal[  # the shared key row 7 groups by; a new one needs a CONTRACT_VERSION bump
    "claim_form", "death_proof", "ovd", "indemnity_bond", "surety_bond", "disclaimer",
    "legal_heir_certificate", "independent_declaration", "succession_certificate", "probate",
    "letter_of_administration", "court_order", "will_copy", "acknowledgement_receipt",
]
Route = Literal[
    "nominee_or_survivor", "legal_heir_up_to_limit", "legal_heir_above_limit",
    "will_with_probate", "will_without_probate", "disputed_or_restrained",
]
Need = Literal["required", "if_applicable", "bank_may_ask"]
NoteKind = Literal[
    "threshold_boundary", "threshold_not_stated", "aggregation_unstated", "sources_differ", "not_stated",
    "claim_on_hold", "nominee_trustee", "nominee_any_amount", "term_deposit_premature", "joint_term_deposit_consent",
    "document_formality", "at_the_counter", "out_of_scope", "bank_policy_governs",
]
_UNCITED_NOTES = {"bank_policy_governs", "out_of_scope", "not_stated"}  # every other kind is a claim about a source

# ponytail: a character that only looks blank or numeric but is no control, format or separator character (Hangul
# filler, braille blank, a lone combining mark, one half) passes; refusing look-alikes one by one would refuse real
# text too. Upgrade: an allow-list of scripts, if a real input ever needs one.
_JOINERS = "\u200c\u200d"  # zero-width non-joiner and joiner: the only invisible characters allowed; Hindi conjuncts need them
_NO_JOINERS = str.maketrans("", "", _JOINERS)
_INVISIBLE = {"Cc", "Cf", "Zl", "Zp"}  # control, format (zero-width, bidirectional, tag), line and paragraph separator


def _plain(s: str) -> str:
    if not s.translate(_NO_JOINERS).strip():
        raise ValueError("must not be blank")
    for c in s:
        k = unicodedata.category(c)
        if c in "<>" or (k in _INVISIBLE and c not in _JOINERS) or (k == "Nd" and not c.isascii()):
            raise ValueError("plain text only: no <, >, control or invisible characters, or digits other than 0-9")
    return s


# Anything a person reads is plain text: one line, no markup, no invisible character that could hide or reorder it, and
# ASCII digits only. So a screen that forgets to escape still cannot be turned into markup, and the tests can check
# every number against its source.
Plain = Annotated[str, Field(min_length=1, max_length=800), AfterValidator(_plain)]
Name = Annotated[str, Field(min_length=1, max_length=200), AfterValidator(_plain)]
Pointer = Annotated[str, Field(pattern=r"^(/[a-z0-9_]+)+$")]  # a JSON pointer into the Case
Form = Annotated[str, Field(min_length=1, max_length=40), AfterValidator(_plain)]
Title = Annotated[str, Field(min_length=1, max_length=300), AfterValidator(_plain)]


class Text(_Model):
    en: Plain
    hi: Plain | None = None


class Citation(_Model):
    """Built only by contract.citations.cite(), never typed by hand; the tests compare it with the corpus."""

    passage_id: str = Field(pattern=r"^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$")
    source: str = Field(pattern=r"^[a-z0-9][a-z0-9-]{0,63}$")
    source_title: Title
    locator: Title
    as_of: str | None = Field(default=None, pattern=r"^[0-9]{4}(-[0-9]{2}){0,2}$")  # the source's own date; None when it has none


class Doc(_Model):
    key: DocKey
    name: Name  # the source's own words, verbatim
    form: Form | None = None  # the form's own label, verbatim, e.g. "Annex 2"
    citations: list[Citation] = Field(min_length=1)


class ChecklistItem(_Model):
    need: Need
    docs: list[Doc] = Field(min_length=1)  # more than one: any one of them will do


class Condition(_Model):
    key: str = Field(pattern=r"^[a-z][a-z0-9_]{0,39}$")
    status: Literal["met", "unknown"]  # a condition known to fail drops its branch, so "false" never appears
    text: Text
    facts: list[Pointer] = Field(min_length=1)  # what the status was derived from
    citations: list[Citation] = Field(min_length=1)


class Threshold(_Model):
    inr: Rupees
    basis: Literal["bank_stated", "rbi_floor"]
    text: Text
    citations: list[Citation] = Field(min_length=1)


class Note(_Model):
    kind: NoteKind
    text: Text
    citations: list[Citation] = Field(default_factory=list)

    @model_validator(mode="after")
    def _cited(self):
        if self.kind not in _UNCITED_NOTES and not self.citations:
            raise ValueError("a claim about a source needs a citation")
        if self.kind == "sources_differ" and len({c.source for c in self.citations}) < 2:
            raise ValueError("sources_differ needs citations from two different sources")
        return self


class Branch(_Model):
    route: Route
    conditions: list[Condition] = Field(default_factory=list)
    checklist: list[ChecklistItem] = Field(min_length=1)  # items every claimant of this route needs
    alternatives: list[list[ChecklistItem]] = Field(default_factory=list)  # complete the checklist plus exactly one package
    notes: list[Note] = Field(default_factory=list)
    citations: list[Citation] = Field(min_length=1)  # what makes this the route

    @model_validator(mode="after")
    def _packages(self):
        if self.alternatives and (len(self.alternatives) < 2 or not all(self.alternatives)):
            raise ValueError("alternatives are two or more non-empty packages")
        return self


class AccountPlan(_Model):
    account_id: AccountId
    bank: Bank
    kind: AccountKind
    threshold: Threshold | None = None
    branches: list[Branch] = Field(default_factory=list)
    notes: list[Note] = Field(default_factory=list)

    @model_validator(mode="after")
    def _branches(self):
        routes = [b.route for b in self.branches]
        if len(set(routes)) != len(routes):
            raise ValueError("a route appears once per plan")
        if not routes and not any(n.kind == "not_stated" for n in self.notes):
            raise ValueError("a plan with no branch must say why")
        return self


class CaseResult(_Model):
    contract_version: str = CONTRACT_VERSION
    corpus_retrieved: str = Field(pattern=r"^[0-9]{4}-[0-9]{2}-[0-9]{2}$")
    plans: list[AccountPlan] = Field(min_length=1, max_length=12)
    notes: list[Note] = Field(default_factory=list)

    @model_validator(mode="after")
    def _consistent(self):
        if self.contract_version != CONTRACT_VERSION:
            raise ValueError("made for another contract version")
        ids = [p.account_id for p in self.plans]
        if len(set(ids)) != len(ids):
            raise ValueError("one plan per account")
        return self


class DocInfo(_Model):
    label: Text  # a plain-language name for a kind of document; the bank's own wording is Doc.name
    hi_reviewed: bool = False  # true once the author, who reads Hindi, has reviewed the label (not an independent review)


# The engine's one entry point. Extras take it as an argument, so they run on contract.fixtures.fixture_route
# until the real engine exists and on the real one afterwards, with no code change.
RouteFn = Callable[[Case], CaseResult]

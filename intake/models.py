"""The shapes intake works with: Extraction is what the model is asked for, Draft is what the code keeps of it.

Every Extraction field is required but may be null, so the schema has no optional property: the model answers every
question, with null for "the text does not say". Its values are the contract's own values, a test pins that.
"""
from typing import Annotated, Generic, Literal, TypeVar

from pydantic import BaseModel, ConfigDict, Field

from contract.models import AccountKind, Balance, Bank, ClaimantRole, Holders, OutOfScope, Pointer, Tri

V = TypeVar("V")
QUOTE_MAX = 120
Quote = Annotated[str, Field(min_length=1, max_length=QUOTE_MAX)]  # words copied from the user's text
Num = Annotated[float, Field(ge=0, le=10**12)]  # nan and inf fail the bounds; the bad-reply rows pin it
Unit = Literal["rupees", "thousand", "lakh", "crore"]
Qualifier = Literal["exact", "about", "at_least", "at_most", "between"]


class _M(BaseModel):
    model_config = ConfigDict(extra="forbid")


# --- what the model is asked for ---------------------------------------------------------------------------------------

class Fact(_M, Generic[V]):
    value: V
    quote: Quote


class Amount(_M):
    number: Num
    number_to: Num | None  # only for "between"
    unit: Unit
    qualifier: Qualifier
    quote: Quote


class ExtractedAccount(_M):
    bank: Fact[Literal["sbi", "hdfc", "icici", "other"]] | None  # "other" = a bank this app does not cover
    kind: Fact[AccountKind] | None
    holders: Fact[Holders] | None
    survivorship: Fact[Tri] | None
    other_holder_alive: Fact[Tri] | None
    nominee: Fact[Tri] | None
    balance: Amount | None


class Extraction(_M):
    accounts: list[ExtractedAccount] = Field(max_length=12)
    claimant_role: Fact[ClaimantRole] | None
    will: Fact[Tri] | None
    will_probated: Fact[Tri] | None
    dispute: Fact[Tri] | None
    restraining_order: Fact[Tri] | None
    out_of_scope: list[Fact[OutOfScope]] = Field(max_length=5)


# --- what the code keeps -----------------------------------------------------------------------------------------------

class DraftAccount(_M):
    bank: Bank | None = None  # None = not said yet; the user fills it on the card
    kind: AccountKind | None = None
    holders: Holders = "unknown"
    survivorship: Tri = "unknown"
    other_holder_alive: Tri = "unknown"
    nominee: Tri = "unknown"
    balance: Balance = Field(default_factory=Balance)


class Notice(_M):
    """Something the card should tell the user. Never carries a quote the text does not contain."""
    kind: Literal["quote_not_found", "bank_not_covered", "balance_unreadable", "balance_approximate"]
    pointer: Pointer | None = None
    quote: Quote | None = None


class Draft(_M):
    accounts: list[DraftAccount] = Field(default_factory=list, max_length=12)
    claimant_role: ClaimantRole = "unknown"
    will: Tri = "unknown"
    will_probated: Tri = "unknown"
    dispute: Tri = "unknown"
    restraining_order: Tri = "unknown"
    out_of_scope: list[OutOfScope] = Field(default_factory=list, max_length=5)
    evidence: dict[Pointer, Quote] = Field(default_factory=dict)  # pointer -> the user's own words behind the fact
    notices: list[Notice] = Field(default_factory=list)

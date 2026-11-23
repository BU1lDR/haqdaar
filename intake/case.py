"""From the card to a Case: the user has checked the Draft, and this builds what the engine takes. No model is involved."""
from contract.models import Account, Case
from intake.models import Draft

KIND_ID = {"savings": "savings", "term_deposit": "fd", "recurring_deposit": "rd"}  # the account ids the fixtures use


class Incomplete(Exception):
    """The Draft lacks facts a Case needs. `pointers` says which, in the contract's pointer shape."""

    def __init__(self, pointers: list[str]):
        super().__init__("incomplete")
        self.pointers = pointers


def missing(draft: Draft) -> list[str]:
    """What the card must still ask: an account, or an account's bank or kind. Every other fact may stay "unknown"."""
    if not draft.accounts:
        return ["/accounts"]
    return [f"/accounts/{i}/{k}" for i, a in enumerate(draft.accounts) for k in ("bank", "kind") if getattr(a, k) is None]


def to_case(draft: Draft) -> Case:
    """The Case the Draft says, or Incomplete. Evidence and notices are for the card and stay behind."""
    gaps = missing(draft)
    if gaps:
        raise Incomplete(gaps)
    seen: dict[str, int] = {}
    accounts = []
    for a in draft.accounts:
        base = f"{a.bank}-{KIND_ID[a.kind]}"
        seen[base] = seen.get(base, 0) + 1  # a second SBI savings account is "sbi-savings-2"; no base id has that shape
        accounts.append(Account(id=base if seen[base] == 1 else f"{base}-{seen[base]}", **a.model_dump()))
    return Case(accounts=accounts, **draft.model_dump(exclude={"accounts", "evidence", "notices"}))

"""Row 11's one tool, `route`: the model names the facts of the case to change, and the rule engine answers for the changed case.

The tool can set the facts a case holds. Its schema has no field to add or drop an account, to change a bank, a kind or an
account id, or to touch what is out of scope, so a request for any of those is an error and never a changed case.
Everything here is pure: no model, no network, no engine. The caller passes the route function in."""
import json
import re

from pydantic import BaseModel, ConfigDict, Field, ValidationError, field_validator, model_validator

from contract.models import AccountId, Balance, Case, CaseResult, ClaimantRole, Holders, Tri
from extras.copilot.summary import compare, project

TOOL_NAME = "route"
MAX_MESSAGE = 300  # a tool error goes back to the model and into a log, so it stays short

DESCRIPTION = (
    "Ask the rule engine for the claim route and the documents of this case, with some facts changed. Pass only the facts "
    "to change; pass an empty object to read the case as it stands. The answer lists what was assumed, how the routes and "
    "documents differ from the case as it stands, and the engine's full answer for the changed case."
)


class ChangeError(Exception):
    """The model's arguments cannot be used. The text is safe to send back to the model and to log: it names places, never values."""


class _Strict(BaseModel):
    model_config = ConfigDict(extra="forbid")


class AccountChanges(_Strict):
    """Facts to change on one account that is in the case. A fact left out stays as it is."""

    account_id: AccountId = Field(description="The id of an account that is in the case. Accounts cannot be added, dropped or renamed.")
    holders: Holders | None = Field(None, description="Whether the account is held by one person or jointly.")
    survivorship: Tri | None = Field(None, description="Whether a joint account has a survivorship clause (either or survivor and the like).")
    other_holder_alive: Tri | None = Field(None, description="Whether the other joint holder is alive.")
    nominee: Tri | None = Field(None, description="Whether a nominee is registered on this account.")
    balance: Balance | None = Field(
        None, description="The balance as an interval in whole rupees: low is the least it can be, high the most. Leave high out when no upper limit is known.")


class Changes(_Strict):
    """Facts to change before the rules are asked. A fact left out stays as it is."""

    claimant_role: ClaimantRole | None = Field(None, description="Who is claiming: the registered nominee, a surviving joint holder or a legal heir.")
    will: Tri | None = Field(None, description="Whether the person who died left a will.")
    will_probated: Tri | None = Field(None, description="Whether that will has been probated, that is proved in court.")
    dispute: Tri | None = Field(None, description="Whether anyone contests the claim.")
    restraining_order: Tri | None = Field(None, description="Whether a court order restrains payment.")
    accounts: list[AccountChanges] = Field(default_factory=list, max_length=12, description="Facts to change on accounts that are in the case. List only the accounts you change.")

    @field_validator("accounts", mode="before")
    @classmethod
    def _null_means_none(cls, value):
        return [] if value is None else value

    @model_validator(mode="after")
    def _unique_ids(self):
        ids = [a.account_id for a in self.accounts]
        if len(set(ids)) != len(ids):
            raise ValueError("account ids must be unique")
        return self


# The order assumptions are reported in: case-level facts, then each account in the order the model listed them.
CASE_FIELDS = tuple(name for name in Changes.model_fields if name != "accounts")
ACCOUNT_FIELDS = tuple(name for name in AccountChanges.model_fields if name != "account_id")


def _flat(node, defs):
    """The schema without `$ref`, `anyOf`, titles or defaults, which some model providers' schema readers do not follow."""
    if not isinstance(node, dict):
        return node  # a list holds only plain values here (`enum`, `required`); test_tools.py fails if a `$ref` or `anyOf` turns up inside one
    node = {key: value for key, value in node.items() if key not in ("title", "default")}
    if "$ref" in node:
        rest = {key: value for key, value in node.items() if key != "$ref"}
        return _flat({**defs[node["$ref"].rsplit("/", 1)[-1]], **rest}, defs)  # the outer keys, such as a description, win
    if "anyOf" in node:  # an optional field: the one branch that is not null
        (kept,) = [branch for branch in node["anyOf"] if branch.get("type") != "null"]
        return _flat({**kept, **{key: value for key, value in node.items() if key != "anyOf"}}, defs)
    return {key: _flat(value, defs) for key, value in node.items()}


def tool_spec():
    """A fresh tool definition: name, description and input schema. The caller turns it into its provider's shape."""
    schema = Changes.model_json_schema()
    defs = schema.pop("$defs", {})
    return {"name": TOOL_NAME, "description": DESCRIPTION, "input_schema": _flat(schema, defs)}


def _describe(error):
    """Where each problem is and what is wrong with it, never the value that was sent."""
    found = []
    for item in error.errors(include_input=False, include_url=False, include_context=False):
        where = ".".join(str(part) for part in item["loc"]) or "arguments"
        found.append(f"{re.sub(r'[^A-Za-z0-9_.-]', '?', where)}: {item['msg']}")
    text = "; ".join(found)
    return text if len(text) <= MAX_MESSAGE else text[: MAX_MESSAGE - 3] + "..."


def parse_arguments(raw):
    """The arguments the model sent, checked. Only an already-parsed object is accepted: a string is not parsed here."""
    if not isinstance(raw, dict):
        raise ChangeError("arguments must be an object")
    try:
        return Changes.model_validate(raw)
    except ValidationError as error:
        raise ChangeError(_describe(error)) from None  # `from None`: the original error holds the values


def apply_changes(case, changes):
    """The case with the changes made, and what was assumed: one entry for each fact that really changed. The case given is not touched."""
    data = case.model_dump(mode="json")
    assumed = []

    def put(target, name, new, account_id):
        new = new.model_dump(mode="json") if isinstance(new, Balance) else new
        if new != target[name]:
            assumed.append({"fact": name, "account_id": account_id, "from": target[name], "to": new})
            target[name] = new

    for name in CASE_FIELDS:
        if getattr(changes, name) is not None:
            put(data, name, getattr(changes, name), None)
    accounts = {account["id"]: account for account in data["accounts"]}
    for entry in changes.accounts:
        if entry.account_id not in accounts:
            raise ChangeError("no such account in this case")
        for name in ACCOUNT_FIELDS:
            if getattr(entry, name) is not None:
                put(accounts[entry.account_id], name, getattr(entry, name), entry.account_id)
    try:
        return Case.model_validate(data), assumed
    except ValidationError:
        raise ChangeError("the changed case is not valid") from None


def run(arguments, case, base, route_fn, no_route):
    """One call of the tool. `base` is the result for `case` as it stands. Returns (record, content): the record is what the user
    is shown (what was assumed, how the answer differs from `base`, the passages behind the difference) and the content is what
    the model reads. A class in `no_route` means the rules have no answer for the changed case; any other failure passes through."""
    new, assumed = apply_changes(case, parse_arguments(arguments))
    try:
        after = route_fn(new)
    except no_route:
        raise ChangeError("the rules have no answer for that case") from None
    if not isinstance(after, CaseResult):
        raise TypeError("the route function did not return a CaseResult")
    diff, cited = compare(base, after)
    record = {"assumed": assumed, "diff": diff, "citations": [c.model_dump(mode="json") for c in cited]}
    reply = {"assumed": assumed, "diff": diff, "result": project(after)}
    return record, json.dumps(reply, separators=(",", ":"), ensure_ascii=False)

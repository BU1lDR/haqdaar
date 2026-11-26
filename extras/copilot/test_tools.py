"""The copilot's one tool, `route`: the spec the model is shown, how the arguments it sends are read, and how they change a
case. The model can set facts that a case holds. It cannot add or drop an account, change a bank or a kind, or touch what
is out of scope, because the schema has no field for any of those."""
import json
import traceback
from typing import get_args

import pytest

from contract import models
from contract.fixtures import FIXTURES
from extras.copilot import tools
from extras.copilot.tools import AccountChanges, ChangeError, Changes

MARKER = "marker-4271"
TWO_BANKS = FIXTURES["two_banks_no_nominee"][0]


def keys_in(node):
    if isinstance(node, dict):
        for key, value in node.items():
            yield key
            yield from keys_in(value)
    elif isinstance(node, list):
        for value in node:
            yield from keys_in(value)


def schema():
    return tools.tool_spec()["input_schema"]


def account_schema():
    return schema()["properties"]["accounts"]["items"]


def shown(error):
    """What a log of this error would hold: its message and every error it came from, with the lines of code that raised them.
    A call that is checked for leaks must not have the value written on its own line, or the line would be what is found."""
    return "".join(traceback.format_exception(error)).lower()


# ---- the spec the model is shown ----------------------------------------------------------------------------------

def test_the_tool_is_called_route():
    assert tools.TOOL_NAME == "route"
    assert tools.tool_spec()["name"] == "route"


def test_the_spec_is_a_name_a_description_and_an_input_schema():
    spec = tools.tool_spec()
    assert set(spec) == {"name", "description", "input_schema"}
    assert spec["description"].strip()
    assert spec["input_schema"]["type"] == "object"


def test_each_call_returns_a_fresh_spec():
    tools.tool_spec()["input_schema"]["properties"].clear()
    assert tools.tool_spec()["input_schema"]["properties"]


def test_the_schema_has_no_references_alternatives_titles_or_defaults():
    """A model provider's schema reader may not follow `$ref` or pick between alternatives, so the schema is flat."""
    assert {"$ref", "$defs", "anyOf", "allOf", "oneOf", "title", "default"}.isdisjoint(keys_in(schema()))


def test_the_schema_is_plain_json():
    assert json.loads(json.dumps(tools.tool_spec())) == tools.tool_spec()


def test_the_schema_forbids_unknown_fields_at_every_level():
    assert schema()["additionalProperties"] is False
    assert account_schema()["additionalProperties"] is False
    assert account_schema()["properties"]["balance"]["additionalProperties"] is False


def test_the_schema_lists_exactly_the_facts_that_can_change():
    assert set(schema()["properties"]) == {"claimant_role", "will", "will_probated", "dispute", "restraining_order", "accounts"}
    assert set(account_schema()["properties"]) == {"account_id", "holders", "survivorship", "other_holder_alive", "nominee", "balance"}


def test_only_the_account_id_is_required():
    assert not schema().get("required")
    assert account_schema()["required"] == ["account_id"]


def test_the_choices_are_the_contracts_own():
    top, account = schema()["properties"], account_schema()["properties"]
    assert top["claimant_role"]["enum"] == list(get_args(models.ClaimantRole))
    for name in ("will", "will_probated", "dispute", "restraining_order"):
        assert top[name]["enum"] == list(get_args(models.Tri)), name
    assert account["holders"]["enum"] == list(get_args(models.Holders))
    for name in ("survivorship", "other_holder_alive", "nominee"):
        assert account[name]["enum"] == list(get_args(models.Tri)), name


def test_the_account_id_pattern_and_the_account_count_are_the_contracts_own():
    assert account_schema()["properties"]["account_id"]["pattern"] == models.Account.model_json_schema()["properties"]["id"]["pattern"]
    assert schema()["properties"]["accounts"]["maxItems"] == 12


def test_a_balance_is_a_low_and_a_high_in_whole_rupees():
    balance = account_schema()["properties"]["balance"]
    assert balance["type"] == "object"
    assert set(balance["properties"]) == {"low", "high"}
    for name in ("low", "high"):
        assert balance["properties"][name]["type"] == "integer"
        assert balance["properties"][name]["minimum"] == 0
        assert balance["properties"][name]["maximum"] == 10**12


def test_every_field_is_described_so_the_model_need_not_guess():
    for node in (*schema()["properties"].values(), *account_schema()["properties"].values()):
        assert node["description"].strip()
    description = account_schema()["properties"]["balance"]["description"]
    assert "low" in description and "high" in description


def test_each_field_is_shown_with_the_description_written_on_the_field_not_the_one_on_its_type():
    """`balance` is a `Balance`, and `Balance` has a description of its own, which says something else."""
    for name, field in Changes.model_fields.items():
        assert schema()["properties"][name]["description"] == field.description, name
    for name, field in AccountChanges.model_fields.items():
        assert account_schema()["properties"][name]["description"] == field.description, name
    assert models.Balance.model_json_schema()["description"] != AccountChanges.model_fields["balance"].description


def test_a_reference_keeps_the_description_written_where_it_is_used():
    defs = {"Thing": {"type": "object", "description": "the type's"}}
    assert tools._flat({"$ref": "#/$defs/Thing", "description": "the field's"}, defs) == {"type": "object", "description": "the field's"}


def test_an_optional_field_keeps_the_description_written_where_it_is_used():
    node = {"anyOf": [{"type": "string", "description": "the type's"}, {"type": "null"}], "description": "the field's", "default": None}
    assert tools._flat(node, {}) == {"type": "string", "description": "the field's"}


# ---- reading the arguments the model sent -------------------------------------------------------------------------

def test_a_dict_of_changes_is_read():
    raw = {"will": "yes", "accounts": [{"account_id": "sbi-savings", "nominee": "yes", "balance": {"low": 5, "high": 9}}]}
    assert tools.parse_arguments(raw) == Changes(
        will="yes", accounts=[AccountChanges(account_id="sbi-savings", nominee="yes", balance=models.Balance(low=5, high=9))])


def test_no_arguments_mean_no_changes():
    assert tools.parse_arguments({}) == Changes()
    assert Changes().accounts == []


def test_an_explicit_null_means_no_change():
    assert tools.parse_arguments({"will": None, "accounts": None}) == Changes()
    raw = {"accounts": [{"account_id": "a", "nominee": None, "balance": None, "holders": None}]}
    assert tools.parse_arguments(raw) == Changes(accounts=[AccountChanges(account_id="a")])


@pytest.mark.parametrize("raw", [[], ["will"], "will=yes", '{"will": "yes"}', None, 3, 2.5, True])
def test_arguments_that_are_not_an_object_are_refused(raw):
    with pytest.raises(ChangeError, match="object"):
        tools.parse_arguments(raw)


def two_accounts(**extra):
    return {"accounts": [{"account_id": "a", **extra}]}


BAD = [
    pytest.param({"colour": "red"}, "colour", id="unknown field"),
    pytest.param({"bank": "sbi"}, "bank", id="bank"),
    pytest.param({"out_of_scope": ["locker"]}, "out_of_scope", id="out of scope"),
    pytest.param({"will": "maybe"}, "will", id="bad answer"),
    pytest.param({"will_probated": True}, "will_probated", id="a bool is no answer"),
    pytest.param({"claimant_role": "heir"}, "claimant_role", id="bad role"),
    pytest.param({"accounts": "sbi-savings"}, "accounts", id="accounts as a string"),
    pytest.param({"accounts": [{"nominee": "yes"}]}, "accounts.0.account_id", id="no account id"),
    pytest.param({"accounts": [{"account_id": "SBI-1"}]}, "accounts.0.account_id", id="capitals in the id"),
    pytest.param({"accounts": [{"account_id": "a" * 33}]}, "accounts.0.account_id", id="id of 33 characters"),
    pytest.param(two_accounts(bank="sbi"), "accounts.0.bank", id="bank on an account"),
    pytest.param(two_accounts(kind="savings"), "accounts.0.kind", id="kind on an account"),
    pytest.param(two_accounts(id="b"), "accounts.0.id", id="id on an account"),
    pytest.param(two_accounts(nominee="maybe"), "accounts.0.nominee", id="bad nominee"),
    pytest.param(two_accounts(holders="both"), "accounts.0.holders", id="bad holders"),
    pytest.param({"accounts": [{"account_id": "a"}, {"account_id": "a"}]}, "account ids must be unique", id="the same account twice"),
    pytest.param({"accounts": [{"account_id": f"a{n}"} for n in range(13)]}, "accounts", id="13 accounts"),
    pytest.param(two_accounts(balance={"low": 5, "high": 4}), "high must not be below low", id="high below low"),
    pytest.param(two_accounts(balance="400000"), "accounts.0.balance", id="balance as a string"),
    pytest.param(two_accounts(balance={"low": "5"}), "accounts.0.balance.low", id="low as a string"),
    pytest.param(two_accounts(balance={"low": 5.5}), "accounts.0.balance.low", id="low with paise"),
    pytest.param(two_accounts(balance={"low": 5.0}), "accounts.0.balance.low", id="low as a float"),
    pytest.param(two_accounts(balance={"low": True}), "accounts.0.balance.low", id="low as a bool"),
    pytest.param(two_accounts(balance={"low": -1}), "accounts.0.balance.low", id="negative low"),
    pytest.param(two_accounts(balance={"low": 10**12 + 1}), "accounts.0.balance.low", id="low above a million crore"),
    pytest.param(two_accounts(balance={"low": 1, "mid": 2}), "accounts.0.balance.mid", id="another balance key"),
]


@pytest.mark.parametrize("raw, where", BAD)
def test_bad_arguments_are_refused_and_the_message_says_where(raw, where):
    with pytest.raises(ChangeError) as caught:
        tools.parse_arguments(raw)
    assert where in str(caught.value)


LEAKY = [
    {"will": MARKER},
    {"claimant_role": MARKER},
    {"accounts": MARKER},
    {"accounts": [MARKER]},
    {"accounts": [{"account_id": MARKER.upper()}]},
    {"accounts": [{"account_id": "a", "nominee": MARKER}]},
    {"accounts": [{"account_id": "a", "balance": MARKER}]},
    {"accounts": [{"account_id": "a", "balance": {"low": MARKER}}]},
]


@pytest.mark.parametrize("raw", LEAKY)
def test_the_message_never_repeats_a_value_the_model_sent(raw):
    """What the model sends can come from what a user typed, and the message goes back to the model and into a log."""
    with pytest.raises(ChangeError) as caught:
        tools.parse_arguments(raw)
    assert MARKER not in str(caught.value).lower()
    assert MARKER not in shown(caught.value)  # nor in the errors it came from, which a log of it would print


def test_a_problem_with_the_arguments_as_a_whole_is_named_as_such():
    with pytest.raises(ChangeError) as caught:
        tools.parse_arguments({"accounts": [{"account_id": "a"}, {"account_id": "a"}]})
    assert str(caught.value).startswith("arguments: ") and "unique" in str(caught.value)


def test_each_problem_is_named_with_its_own_place_and_they_are_separated_by_semicolons():
    with pytest.raises(ChangeError) as caught:
        tools.parse_arguments({"will": "maybe", "dispute": "maybe"})
    first, second = str(caught.value).split("; ")
    assert first.startswith("will: ") and second.startswith("dispute: ")


def test_an_unknown_key_is_named_but_only_with_plain_characters():
    with pytest.raises(ChangeError) as caught:
        tools.parse_arguments({"x\n<b>‮": 1})
    text = str(caught.value)
    assert "x" in text and not any(ch in text for ch in "\n<>‮")


def test_the_message_stays_short_however_much_is_wrong():
    raw = {"accounts": [{"account_id": "X", "nominee": "z", "holders": "z", "survivorship": "z", "balance": "z"} for _ in range(12)]}
    with pytest.raises(ChangeError) as caught:
        tools.parse_arguments(raw)
    text = str(caught.value)
    assert len(text) == 300 and text.endswith("...")  # cut at the cap, with the dots inside it


# ---- what a change does to a case ---------------------------------------------------------------------------------

def test_the_field_lists_follow_the_schema_order():
    assert tools.CASE_FIELDS == ("claimant_role", "will", "will_probated", "dispute", "restraining_order")
    assert tools.ACCOUNT_FIELDS == ("holders", "survivorship", "other_holder_alive", "nominee", "balance")


def test_every_changeable_field_is_a_real_field_and_nothing_that_names_or_adds_an_account_is_one():
    assert set(tools.CASE_FIELDS) <= set(models.Case.model_fields)
    assert set(tools.ACCOUNT_FIELDS) <= set(models.Account.model_fields)
    assert {"bank", "kind", "id", "out_of_scope", "accounts"}.isdisjoint(tools.CASE_FIELDS + tools.ACCOUNT_FIELDS)


def test_no_changes_give_an_equal_but_separate_case_and_assume_nothing():
    new, assumed = tools.apply_changes(TWO_BANKS, Changes())
    assert new == TWO_BANKS and assumed == []
    assert new is not TWO_BANKS and new.accounts is not TWO_BANKS.accounts and new.accounts[0] is not TWO_BANKS.accounts[0]


def test_the_case_it_was_given_is_never_changed():
    before = TWO_BANKS.model_dump(mode="json")
    tools.apply_changes(TWO_BANKS, Changes(will="yes", accounts=[AccountChanges(account_id="sbi-savings", nominee="yes")]))
    assert TWO_BANKS.model_dump(mode="json") == before


@pytest.mark.parametrize("field, value, was", [
    ("claimant_role", "surviving_holder", "legal_heir"),
    ("will", "unknown", "no"),
    ("will_probated", "yes", "unknown"),
    ("dispute", "yes", "no"),
    ("restraining_order", "yes", "no"),
])
def test_each_fact_about_the_case_can_change(field, value, was):
    new, assumed = tools.apply_changes(TWO_BANKS, Changes(**{field: value}))
    assert getattr(new, field) == value
    assert assumed == [{"fact": field, "account_id": None, "from": was, "to": value}]
    assert new.model_copy(update={field: getattr(TWO_BANKS, field)}) == TWO_BANKS  # and nothing else did


@pytest.mark.parametrize("field, value, was", [
    ("holders", "joint", "single"),
    ("survivorship", "yes", "unknown"),
    ("other_holder_alive", "no", "unknown"),
    ("nominee", "yes", "no"),
    ("balance", models.Balance(low=1), models.Balance()),
])
def test_each_fact_about_an_account_can_change(field, value, was):
    new, assumed = tools.apply_changes(TWO_BANKS, Changes(accounts=[AccountChanges(account_id="hdfc-savings", **{field: value})]))
    assert getattr(new.accounts[1], field) == value
    as_json = lambda x: x.model_dump(mode="json") if isinstance(x, models.Balance) else x
    assert assumed == [{"fact": field, "account_id": "hdfc-savings", "from": as_json(was), "to": as_json(value)}]
    assert new.accounts[0] == TWO_BANKS.accounts[0]  # the other account is untouched
    assert new.accounts[1].model_copy(update={field: getattr(TWO_BANKS.accounts[1], field)}) == TWO_BANKS.accounts[1]


def test_a_balance_is_reported_as_a_low_and_a_high():
    _, assumed = tools.apply_changes(TWO_BANKS, Changes(accounts=[AccountChanges(account_id="sbi-savings", balance=models.Balance(low=2_000_000))]))
    assert assumed == [{"fact": "balance", "account_id": "sbi-savings", "from": {"low": 0, "high": None}, "to": {"low": 2_000_000, "high": None}}]


def test_a_fact_set_to_what_it_already_is_changes_nothing():
    same = Changes(will="no", accounts=[AccountChanges(account_id="sbi-savings", nominee="no", balance=models.Balance())])
    new, assumed = tools.apply_changes(TWO_BANKS, same)
    assert new == TWO_BANKS and assumed == []


def test_assumptions_come_in_a_fixed_order_whatever_order_the_model_sent():
    changes = Changes(
        restraining_order="yes", claimant_role="nominee", will="yes",
        accounts=[AccountChanges(account_id="hdfc-savings", nominee="yes", holders="joint"),
                  AccountChanges(account_id="sbi-savings", survivorship="yes")])
    _, assumed = tools.apply_changes(TWO_BANKS, changes)
    assert [(a["account_id"], a["fact"]) for a in assumed] == [
        (None, "claimant_role"), (None, "will"), (None, "restraining_order"),
        ("hdfc-savings", "holders"), ("hdfc-savings", "nominee"), ("sbi-savings", "survivorship")]


def test_an_account_that_is_not_in_the_case_is_refused_without_repeating_its_id():
    with pytest.raises(ChangeError) as caught:
        tools.apply_changes(TWO_BANKS, Changes(accounts=[AccountChanges(account_id=MARKER, nominee="yes")]))
    assert str(caught.value) == "no such account in this case"


@pytest.mark.parametrize("bad", [
    Changes.model_construct(will=MARKER),
    Changes.model_construct(accounts=[AccountChanges.model_construct(account_id="sbi-savings", nominee=MARKER)]),
])
def test_a_changed_case_that_is_not_valid_is_refused_without_repeating_the_value(bad):
    with pytest.raises(ChangeError) as caught:
        tools.apply_changes(TWO_BANKS, bad)
    assert str(caught.value) == "the changed case is not valid"
    assert MARKER not in shown(caught.value)  # nor in the error it came from, which a log of it would print

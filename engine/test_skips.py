"""Which answers about the claim can change a plan, found by running the engine, and the page asking every one of them.

The page skips a question the engine would never use (static/card.js, `needs`). Here the engine is run over many accounts and
answers; a question the page skips must never change a plan, and one it asks is asked because some answers to the others make
it change one. The page's own list of questions comes from node (static/flow.js), so a change to either side shows up here.
"""
import itertools
import json
import os
import shutil
import subprocess
from pathlib import Path

import pytest

from contract.models import Account, Balance, Case
from engine import Unsupported, route

ROOT = Path(__file__).resolve().parent.parent
NODE = shutil.which("node")
TRI = ["yes", "no", "unknown"]
ROLES = ["nominee", "surviving_holder", "legal_heir", "unknown"]
# what the card sends for a will: whether it was probated is asked only after a "yes" and goes as "unknown" otherwise
WILLS = [("no", "unknown"), ("unknown", "unknown"), ("yes", "yes"), ("yes", "no"), ("yes", "unknown")]


def _grid():
    """One account at a time: every bank, nominee and way the holders can be stated; a joint account with each survivorship
    and 'other holder alive' answer that a plan is worked out for (the page asks neither for any other account)."""
    for bank, nominee in itertools.product(["sbi", "hdfc", "icici"], TRI):
        base = dict(bank=bank, kind="savings", nominee=nominee)
        for holders in ("single", "unknown"):
            yield [dict(base, holders=holders)]
        for survivorship, alive in itertools.product(("yes", "unknown"), repeat=2):
            yield [dict(base, holders="joint", survivorship=survivorship, other_holder_alive=alive)]


def _pairs():
    """Cases of two accounts: one that can use a will or a dispute is enough to need the question."""
    sbi = dict(bank="sbi", kind="savings")
    joint = dict(sbi, holders="joint", nominee="no", survivorship="yes", other_holder_alive="yes")
    paid = dict(bank="hdfc", kind="savings", holders="single", nominee="yes")
    open_ = dict(bank="icici", kind="savings", holders="single", nominee="no")
    maybe = dict(bank="icici", kind="savings", holders="single", nominee="unknown")
    return [[joint, paid], [joint, open_], [paid, maybe], [paid, dict(paid, bank="sbi")]]


def _outcome(accounts, **facts):
    accounts = [Account(id=f"a{i}", **a, balance=Balance()) for i, a in enumerate(accounts)]
    try:
        return route(Case(accounts=accounts, **facts)).model_dump_json()
    except Unsupported as e:
        return f"Unsupported: {e}"


def _needed(accounts):
    """(will can change the plan, dispute can change it) for some setting of the other answers."""
    will = dispute = False
    for role, restraining in itertools.product(ROLES, TRI):
        plans = {(w, d): _outcome(accounts, claimant_role=role, restraining_order=restraining, will=w[0], will_probated=w[1], dispute=d)
                 for w, d in itertools.product(WILLS, TRI)}
        will |= any(plans[(w, d)] != plans[(WILLS[0], d)] for w, d in plans)
        dispute |= any(plans[(w, d)] != plans[(w, "unknown")] for w, d in plans)
    return will, dispute


LISTS = list(_grid()) + _pairs()

_JS = """
import { pathToFileURL } from 'node:url';
const { screens } = await import(pathToFileURL(process.env.FLOW).href);
const { blankValues } = await import(pathToFileURL(process.env.CARD).href);
let text = '';
for await (const chunk of process.stdin) text += chunk;
console.log(JSON.stringify(JSON.parse(text).map((accounts) => {
  const values = blankValues();
  values.will = 'yes'; // so that the question after a will, whether it was probated, can show
  values.accounts = accounts.map((a) => ({ ...values.accounts[0], ...a }));
  return screens(values).map((s) => s.id);
})));
"""


@pytest.fixture(scope="module")
def page():
    """What the page asks, for every list of accounts, as the ids of its screens."""
    if NODE is None:
        pytest.skip("node is not installed")
    env = dict(os.environ, FLOW=str(ROOT / "static" / "flow.js"), CARD=str(ROOT / "static" / "card.js"))
    r = subprocess.run([NODE, "--input-type=module", "-e", _JS], input=json.dumps(LISTS).encode(), capture_output=True, env=env, timeout=60)
    assert r.returncode == 0, r.stderr.decode("utf-8", "replace")[-2000:]
    return [set(ids) for ids in json.loads(r.stdout)]


@pytest.fixture(scope="module")
def needed():
    return [_needed(accounts) for accounts in LISTS]


def test_a_question_the_page_skips_never_changes_a_plan(page, needed):
    for accounts, asked, (will, dispute) in zip(LISTS, page, needed):
        assert not will or {"/will", "/will_probated"} <= asked, f"the will changes the plan of {accounts} and is not asked"
        assert not dispute or "/dispute" in asked, f"a dispute changes the plan of {accounts} and is not asked"


def test_the_page_asks_what_an_account_can_use_and_skips_the_rest(page, needed):
    """Both ways, where the holders are stated: no question is asked that no plan uses. An account whose holders are not known
    has no plan at all yet, so no answer changes it; the page still asks, because the reader may be about to say they are one name."""
    for accounts, asked, (will, dispute) in zip(LISTS, page, needed):
        if any(a["holders"] == "unknown" for a in accounts):
            continue
        assert ("/will" in asked) is will and ("/will_probated" in asked) is will, f"will: {accounts}"
        assert ("/dispute" in asked) is dispute, f"dispute: {accounts}"


def test_the_claimant_and_a_court_order_are_always_asked(page):
    assert all({"/claimant_role", "/restraining_order"} <= asked for asked in page)


def test_a_joint_account_and_an_account_whose_nominee_is_paid_leave_a_will_and_a_dispute_out_of_every_plan(needed):
    """The ground of the rule, said once: only an account in one name with no nominee on record, or maybe none, can use them."""
    for accounts, (will, dispute) in zip(LISTS, needed):
        uses = any(a["holders"] == "single" and a["nominee"] != "yes" for a in accounts)
        assert (will, dispute) == (uses, uses), accounts

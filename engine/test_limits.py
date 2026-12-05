"""What the page's two answers about a bank's limit do to a plan.

The page asks, for each account, "Less than ₹15 lakh", "More than ₹15 lakh", "Not sure" or the exact amount in two boxes (static/card.js: LIMITS and sides). Each of the first two puts a number in
the boxes. Here those numbers, as node gives them, are run through the engine: "less" keeps the route up to the limit and drops the one above it; "more" keeps the one above and drops the other, except
for a limit that is only RBI's floor (HDFC's), above which nothing is settled, so both stay. Exactly the limit is in neither answer: the sources count it as a boundary (engine/test_engine.py), so it is for the boxes.
"""
import json
import os
import shutil
import subprocess
from pathlib import Path

import pytest

from contract.models import Account, Balance, Case
from engine import route
from engine.data import BANKS

ROOT = Path(__file__).resolve().parent.parent
NODE = shutil.which("node")
UP, ABOVE = "legal_heir_up_to_limit", "legal_heir_above_limit"

_JS = """
import { pathToFileURL } from 'node:url';
const { LIMITS, sides } = await import(pathToFileURL(process.env.CARD).href);
console.log(JSON.stringify({ limits: LIMITS, sides: Object.fromEntries(Object.entries(LIMITS).map(([bank, limit]) => [bank, sides(limit)])) }));
"""


@pytest.fixture(scope="module")
def page():
    """The page's limits and what each answer puts in the boxes, for each bank."""
    if NODE is None:
        pytest.skip("node is not installed")
    r = subprocess.run([NODE, "--input-type=module", "-e", _JS], capture_output=True, env=dict(os.environ, CARD=str(ROOT / "static" / "card.js")), timeout=60)
    assert r.returncode == 0, r.stderr.decode("utf-8", "replace")[-2000:]
    return json.loads(r.stdout)


def routes_kept(bank, boxes):
    """The routes of one legal heir's plan for one account in one name, no nominee, no will, no dispute, with the boxes as the page leaves them (an empty one is no figure)."""
    low, high = boxes["low"], boxes["high"]
    account = Account(id="a0", bank=bank, kind="savings", holders="single", nominee="no", balance=Balance(low=int(low) if low else 0, high=int(high) if high else None))
    plans = route(Case(accounts=[account], claimant_role="legal_heir", will="no", dispute="no", restraining_order="no")).plans
    return {b.route for b in plans[0].branches}


def test_the_limit_the_page_asks_about_is_the_one_each_banks_rule_draws(page):
    assert page["limits"] == {bank: data["threshold"][0] for bank, data in BANKS.items()}


@pytest.mark.parametrize("bank", list(BANKS))
def test_less_than_the_limit_keeps_the_route_up_to_it_and_drops_the_other(page, bank):
    assert routes_kept(bank, page["sides"][bank]["less"]) == {UP}


@pytest.mark.parametrize("bank", list(BANKS))
def test_more_than_the_limit_keeps_the_route_above_it_where_the_bank_states_its_limit(page, bank):
    floor_only = BANKS[bank]["threshold"][1] == "rbi_floor"  # a bank that has not stated its own limit may draw it higher: nothing above RBI's floor is settled
    assert routes_kept(bank, page["sides"][bank]["more"]) == ({UP, ABOVE} if floor_only else {ABOVE})


@pytest.mark.parametrize("bank", list(BANKS))
def test_neither_answer_holds_the_limit_itself(page, bank):
    limit = page["limits"][bank]
    less, more = page["sides"][bank]["less"], page["sides"][bank]["more"]
    assert int(less["high"]) < limit < int(more["low"])
    assert routes_kept(bank, {"low": str(limit), "high": str(limit)}) == {UP, ABOVE}  # exactly the limit settles neither route, so it is for the boxes

"""The copilot's `compare` and the what-if panel's diff.js answer the same question, and the user sees both: the panel shows one
and the copilot's reply shows the other. This feeds the same pairs of results to both and requires the same answer.

The pairs are the cases from test_summary (including a route lost alone and an account with no route at all, which diff.js
lists as a change), every pair of the three fixtures, and a few hundred results scrambled at
random (a fixed seed): plans dropped and reordered, routes and items dropped, needs and document keys changed. The only
differences allowed are the two things diff.js adds and `compare` leaves out: `ok` and each account's `state`."""
import json
import random
import shutil
import subprocess
from itertools import product
from pathlib import Path
from typing import get_args

import pytest
from pydantic import ValidationError

from contract import models
from contract.fixtures import FIXTURES
from extras.copilot.summary import compare
from extras.copilot.test_summary import (ABOVE, SBI, SCENARIOS, UP_TO, branch_of, empty_account_gone, empty_account_new, item_of,
                                         result_of)

ROOT = Path(__file__).resolve().parents[2]
DIFF_JS = ROOT / "static/extras/whatif/diff.js"
NODE = shutil.which("node")
needs_node = pytest.mark.skipif(NODE is None, reason="node is not installed, so diff.js was not compared")

DRIVER = """
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
const [diffPath, pairsPath] = process.argv.slice(1);
const { diffResults } = await import(pathToFileURL(diffPath).href);
const pairs = JSON.parse(readFileSync(pairsPath, 'utf8'));
process.stdout.write(JSON.stringify(pairs.map(([before, after]) => diffResults(before, after))));
"""

NEEDS = get_args(models.Need)
KEYS = get_args(models.DocKey)


def diff_js(pairs, directory):
    """What diff.js says about each (before, after), as it comes back from node: {ok, accounts: [{..., state}]}."""
    file = directory / "pairs.json"
    file.write_text(json.dumps([[a.model_dump(mode="json"), b.model_dump(mode="json")] for a, b in pairs]), encoding="utf-8")
    run = subprocess.run([NODE, "--input-type=module", "-e", DRIVER, str(DIFF_JS), str(file)], capture_output=True, timeout=60)
    assert run.returncode == 0, run.stderr.decode("utf-8", "replace")
    answers = json.loads(run.stdout.decode("utf-8"))
    assert len(answers) == len(pairs)
    return answers


def without_ok_and_state(answer):
    assert answer["ok"] is True
    return {"accounts": [{k: v for k, v in account.items() if k != "state"} for account in answer["accounts"]]}


def disagreements(pairs, directory):
    """The named pairs on which `compare` and diff.js differ, as (name, compare's answer, diff.js's answer)."""
    answers = diff_js([pair for _, pair in pairs], directory)
    return [(name, compare(*pair)[0], without_ok_and_state(answer))
            for (name, pair), answer in zip(pairs, answers) if compare(*pair)[0] != without_ok_and_state(answer)]


# ---- the named pairs -----------------------------------------------------------------------------------------------

def need_only_change():
    after = result_of()
    next(i for i in branch_of(after, SBI, UP_TO).checklist if i.docs[0].key == "disclaimer").need = "required"
    return result_of(), after


def needs_met_in_four_places():
    after = result_of()
    first, second = branch_of(after, SBI, UP_TO), branch_of(after, SBI, ABOVE)
    first.checklist.append(item_of("court_order", "if_applicable"))
    second.checklist.append(item_of("court_order", "required"))
    second.alternatives[0].append(item_of("court_order", "if_applicable"))
    second.alternatives[1].append(item_of("court_order", "bank_may_ask"))
    return result_of(), after


def reversed_and_changed():
    after = result_of()
    for plan in after.plans:
        plan.branches = [b for b in plan.branches if b.route != ABOVE]
    after.plans.reverse()
    return result_of(), after


def kept_and_changed_while_the_other_is_gone():
    before, after = result_of(), result_of()
    after.plans = [after.plans[1]]
    after.plans[0].branches = [b for b in after.plans[0].branches if b.route != ABOVE]
    return before, after


NAMED = {
    **{f"fixture {a} to {b}": (FIXTURES[a][1], FIXTURES[b][1]) for a, b in product(FIXTURES, repeat=2)},
    **{name: build() for name, build in SCENARIOS.items()},
    "a change of need alone": need_only_change(),
    "needs met in four places": needs_met_in_four_places(),
    "accounts reversed and changed": reversed_and_changed(),
    "one kept and changed, the other gone": kept_and_changed_while_the_other_is_gone(),
    "an account with no route comes": empty_account_new(),
    "an account with no route goes": empty_account_gone(),
}


@needs_node
def test_every_named_pair_gets_the_same_answer_from_both(tmp_path):
    assert disagreements(list(NAMED.items()), tmp_path) == []


def test_the_named_pairs_are_not_all_the_same_answer():
    """So that agreeing on all of them means something."""
    answers = [json.dumps(compare(*pair)[0], sort_keys=True) for pair in NAMED.values()]
    assert len(set(answers)) >= 8 and any(a != '{"accounts": []}' for a in answers)


# ---- results scrambled at random ------------------------------------------------------------------------------------

def scramble(result, rng):
    """A random smaller, reordered, re-needed and re-keyed copy of a result; None if the contract would not accept it."""
    out = result.model_copy(deep=True)
    out.plans = [p for p in out.plans if rng.random() < 0.8] or out.plans[:1]
    rng.shuffle(out.plans)
    for plan in out.plans:
        plan.branches = [b for b in plan.branches if rng.random() < 0.8]
        for branch in plan.branches:
            branch.checklist = [i for i in branch.checklist if rng.random() < 0.8] or branch.checklist[:1]
            if rng.random() < 0.2:
                branch.alternatives = []
            for item in [*branch.checklist, *(i for package in branch.alternatives for i in package)]:
                item.need = rng.choice(NEEDS)
                for doc in item.docs:
                    if rng.random() < 0.3:
                        doc.key = rng.choice(KEYS)
    try:
        return models.CaseResult.model_validate(out.model_dump(mode="json"))
    except ValidationError:
        return None


def scrambled_pairs(trials, seed=20261124):
    rng, names, found = random.Random(seed), list(FIXTURES), []
    for n in range(trials):
        first = rng.choice(names)
        second = first if rng.random() < 0.7 else rng.choice(names)
        pair = scramble(FIXTURES[first][1], rng), scramble(FIXTURES[second][1], rng)
        if None not in pair:
            found.append((f"{n}: {first} to {second}", pair))
    return found


def test_the_scrambled_pairs_are_many_and_differ_in_routes_and_in_documents():
    """So that agreeing on them means something. Measured at seed 20261124: 319 pairs, 318 of them different, with 2,895 document
    entries and 472 route entries between them (the pair that is the same is covered by the named pairs, which hold six more)."""
    found = scrambled_pairs(400)
    diffs = [compare(*pair)[0]["accounts"] for _, pair in found]
    assert len(found) >= 250 and sum(1 for d in diffs if d) >= 250
    assert sum(len(a["docs"]["added"]) + len(a["docs"]["removed"]) for d in diffs for a in d) >= 1000
    assert sum(len(a["routes"]["added"]) + len(a["routes"]["removed"]) for d in diffs for a in d) >= 200


@needs_node
def test_every_scrambled_pair_gets_the_same_answer_from_both(tmp_path):
    assert disagreements(scrambled_pairs(400), tmp_path) == []

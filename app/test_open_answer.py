"""The answers the page's lead-in can name are the facts the engine's gates rest on, no more and no fewer (static/view.js, engine/data.py).

An account that waits on an answer ("Not sure") says first which answer it is. view.js lists the facts it can name, in the order it names them. A gate fact that is
missing from that list would be an answer the engine waits on that the page never names; a name that is no gate fact would ask about something that decides nothing.
ASCII only."""
import re
from pathlib import Path

from engine import data

VIEW = (Path(__file__).resolve().parent.parent / "static" / "view.js").read_text(encoding="utf-8")


def listed(const):
    """The names in `export const NAME = [...]` of view.js, in order."""
    found = re.search(rf"export const {const} = \[([^\]]*)\];", VIEW)
    assert found, f"view.js has no list {const}"
    return re.findall(r'"(\w+)"', found.group(1))


def gate_facts():
    """The last part of the pointer of every fact the engine's gates look at, whichever route and account."""
    pointers = [pointer for gates in data.GATES.values() for _, pointer, _ in gates]
    pointers += [pointer for _, pointer, _ in data.SURVIVOR_GATES]
    pointers += [pointer for pairs in data.ANY_OF.values() for _, pointer in pairs]
    return {pointer.rsplit("/", 1)[-1] for pointer in pointers}


def test_the_lead_in_names_every_fact_the_gates_rest_on_and_nothing_else():
    order = listed("OPEN_ORDER")
    assert len(order) == len(set(order)), "a fact is listed twice"
    assert set(order) == gate_facts()


def test_the_answers_only_the_bank_can_give_are_among_the_ones_it_names():
    assert set(listed("ASK_THE_BRANCH")) <= set(listed("OPEN_ORDER"))
    assert listed("ASK_THE_BRANCH"), "the list is empty, so no answer would send the family to the branch"

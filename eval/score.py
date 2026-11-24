"""Scorers: a draft against the gold draft, a Q&A pick against the gold passage ids. Pure functions; no model is called."""
from dataclasses import dataclass, field

from contract.models import Balance
from intake.core import ACCOUNT_FACTS, CASE_FACTS
from intake.models import Draft, DraftAccount


def grade(gold, got):
    """How one fact came out: correct, wrong (another value), missing (not given), extra (the text does not say it).

    None means "not stated" on either side; when neither states it there is nothing to score.
    """
    if gold is None:
        return None if got is None else "extra"
    if got is None:
        return "missing"
    return "correct" if gold == got else "wrong"


@dataclass
class IntakeScore:
    correct: int = 0
    wrong: int = 0
    missing: int = 0
    extra: int = 0
    misquotes: int = 0  # quotes the model gave that the user's text does not contain
    misses: list = field(default_factory=list)  # (where, gold, got, outcome) for everything not correct

    def add(self, where, gold, got):
        outcome = grade(gold, got)
        if outcome:
            setattr(self, outcome, getattr(self, outcome) + 1)
            if outcome != "correct":
                self.misses.append((where, gold, got, outcome))


def _say(v):
    return None if v == "unknown" else v


def _stated(a: DraftAccount) -> dict:
    """What an account states: "unknown" and a balance of no information say nothing."""
    facts = {n: _say(getattr(a, n)) for n in ACCOUNT_FACTS}
    facts["balance"] = None if a.balance == Balance() else (a.balance.low, a.balance.high)  # ponytail: "at least 0" reads as no balance, which it is
    return facts


def _pair(gold, got):
    """Gold index -> got index. Greedy by agreement (most shared facts first); accounts that share none are not a pair.

    ponytail: greedy, not an optimal assignment; the two differ only with three or more look-alike accounts.
    """
    shared = [(sum(v is not None and v == h[n] for n, v in g.items()), i, j)
              for i, g in enumerate(gold) for j, h in enumerate(got)]
    pairs, taken = {}, set()
    for _, i, j in sorted((-n, i, j) for n, i, j in shared if n):
        if i not in pairs and j not in taken:
            pairs[i] = j
            taken.add(j)
    return pairs


def score_intake(gold: Draft, got: Draft) -> IntakeScore:
    s = IntakeScore(misquotes=sum(n.kind == "quote_not_found" for n in got.notices))
    fg, fh = [_stated(a) for a in gold.accounts], [_stated(a) for a in got.accounts]
    pairs = _pair(fg, fh)
    for i, g in enumerate(fg):
        h = fh[pairs[i]] if i in pairs else {}
        for name, value in g.items():
            s.add(f"accounts[{i}].{name}", value, h.get(name))
    for j in sorted(set(range(len(fh))) - set(pairs.values())):
        for name, value in fh[j].items():
            s.add(f"extra accounts[{j}].{name}", None, value)
    for name in CASE_FACTS:
        s.add(name, _say(getattr(gold, name)), _say(getattr(got, name)))
    for kind in dict.fromkeys([*gold.out_of_scope, *got.out_of_scope]):
        s.add("out_of_scope", kind if kind in gold.out_of_scope else None, kind if kind in got.out_of_scope else None)
    n, m = (sum(x.kind == "bank_not_covered" for x in d.notices) for d in (gold, got))  # accounts the app does not cover: counted, not compared by name
    for k in range(max(n, m)):
        s.add("bank_not_covered", True if k < n else None, True if k < m else None)
    return s


def score_qa(gold, related, pick):
    """(outcome, noise) for the passage ids shown, each once. Any one gold passage answers the question.

    hit; wrong_passage (something shown, none of it gold); over_refused (nothing shown, gold exists); refused (nothing
    shown, nothing exists); answered_uncovered (something shown for a question the corpus does not answer). noise = the
    shown passages that are neither gold nor related: the cost of a pick that is wider than the answer.
    """
    noise = sum(p not in gold and p not in related for p in pick)
    if not pick:
        return ("over_refused" if gold else "refused"), noise
    if not gold:
        return "answered_uncovered", noise
    return ("hit" if any(p in gold for p in pick) else "wrong_passage"), noise

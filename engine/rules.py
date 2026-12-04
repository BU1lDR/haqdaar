"""The rule engine: route(case) -> CaseResult. No model call.

Every claim is data in data.py (passage ids, document lists, limits) or a text in texts.json; this file only decides
which of it applies. A route is in a plan unless a fact the case states rules it out. A fact the case leaves unknown
keeps the route in, shown as 'unknown'. Nothing is dropped silently: what the sources cannot yet answer raises Unsupported.
"""
import json
from pathlib import Path

from contract.citations import cite, corpus_retrieved
from contract.models import AccountPlan, Branch, CaseResult, ChecklistItem, Condition, Doc, Note, Text, Threshold
from engine.data import ANY_OF, BALANCE_KEYS, BANKS, GATES, OUT_OF_SCOPE_WORDS, SURVIVOR_GATES

TEXTS = json.loads(Path(__file__).with_name("texts.json").read_text(encoding="utf-8"))


class Unsupported(ValueError):
    """The case needs something the engine has no sourced answer for yet. The message says what, in plain English."""


def _text(key, **fmt):
    """A value in fmt is an (English, Hindi) pair, each filled into its own language."""
    entry = TEXTS[key]
    en, hi = entry["en"], entry.get("hi")
    if fmt:
        en = en.format(**{k: v[0] for k, v in fmt.items()})
        hi = hi and hi.format(**{k: v[1] for k, v in fmt.items()})
    return Text(en=en, hi=hi)


def _cites(ids, p="", r=""):
    return [cite(i.format(p=p, r=r)) for i in ids]


def _note(kind, text_id, ids, p=""):
    return Note(kind=kind, text=_text(text_id), citations=_cites(ids, p))


def _fact(case, pointer):
    value = case
    for part in pointer.strip("/").split("/"):
        value = value[int(part)] if part.isdigit() else getattr(value, part)
    return value


def _items(entries, docs, p, r):
    """Checklist items from (need, document id, ...) entries: several documents in one item means any one will do."""
    return [ChecklistItem(need=need, docs=[Doc(key=docs[d][0], name=docs[d][1], form=docs[d][2],
                                               citations=_cites(docs[d][3], p, r)) for d in ids])
            for need, *ids in entries]


def _routes(account):
    """The routes that can apply to an account, in the order a plan shows them: route -> (its gates, the key of its spec).
    A joint account has the one route, for its surviving holder; the legal heir's routes are for a single account."""
    if account.holders == "joint":
        return {"nominee_or_survivor": (SURVIVOR_GATES, "survivor")}
    return {route: (gates, route) for route, gates in GATES.items()}


def _gates(case, i, route, table):
    """[(key, fact pointer, status)] in the route's order, or None when a fact the case states rules the route out.
    A route with ANY_OF facts also needs one of them to be not ruled out, and shows each one that is not."""
    out = []
    for key, pointer, wanted in table:
        pointer = pointer.format(i=i)
        value = _fact(case, pointer)
        if value not in (wanted, "unknown"):
            return None
        out.append((key, pointer, "met" if value == wanted else "unknown"))
    either = [(key, pointer, "met" if _fact(case, pointer) == "yes" else "unknown")
              for key, pointer in ANY_OF.get(route, ()) if _fact(case, pointer) != "no"]
    if route in ANY_OF and not either:
        return None
    return out + either


def _counted(case, bank):
    """The accounts at this bank that a legal heir's limit is added up over: not those a nominee will be paid for, and not a
    joint account (its surviving holder is paid, whatever the amount)."""
    return [a for a in case.accounts if a.bank == bank and a.nominee != "yes" and a.holders != "joint"]


def _range(case, bank):
    """The balance range compared with the bank's limit: the accounts counted at this bank.
    An account that may have a nominee adds its upper end only (RBI does not say which accounts are added up)."""
    lo, hi = 0, 0
    for a in _counted(case, bank):
        lo += a.balance.low if a.nominee == "no" else 0
        hi = None if hi is None or a.balance.high is None else hi + a.balance.high
    return lo, hi


def _side(lo, hi, limit, floor, has_boundary):
    """(how the balance meets the limit, whether 'up to' stays, whether 'above' stays).

    A limit that is only RBI's floor (HDFC) can be higher, never lower: below it 'up to' is certain, and nothing above
    it is, so no boundary is claimed there; the not-stated note already sends the reader to the branch."""
    if (lo, hi) == (0, None):
        return "unknown", True, True
    if hi is not None and hi < limit:
        return "met", True, False
    if not floor and lo > limit:
        return "met", False, True
    if floor:
        return "floor", True, True
    if has_boundary and limit in (lo, hi):
        return "boundary", True, True
    return "range", True, True


def _unanswerable(case, account):
    """What the sources in hand cannot answer yet, or None. A joint account is answered for its surviving holder only (RBI 284
    to 286, Annex I-A): with no survivorship clause, no holder left alive or a claimant who is not the survivor, no source in
    hand says who is paid or on what papers."""
    role = case.claimant_role
    if account.holders == "unknown":
        return "it is not known whether the account was in one name or in joint names"
    if account.holders == "joint":
        if account.survivorship == "no":
            return "a joint account with no survivorship clause is not covered yet"
        if account.other_holder_alive == "no":
            return ("the claimant is said to be a surviving holder, but no other holder is alive" if role == "surviving_holder"
                    else "a joint account whose holders have all died is not covered yet")
        if role in ("legal_heir", "nominee"):
            return "a joint account claimed by a legal heir or a nominee is not covered yet"
    elif role == "surviving_holder":
        return "the claimant is said to be a surviving holder, but the account is in one name"
    if role == "nominee" and account.nominee == "no":
        return "the claimant is said to be the nominee, but this account has no nominee"
    return None


def _plan(case, i, account):
    bank = BANKS[account.bank]
    p, specs = bank["prefix"], bank["specs"]
    why = _unanswerable(case, account)
    if why:
        raise Unsupported(f"{account.id}: {why}")

    kept = {}  # route -> (its gates, its spec)
    for route, (table, spec_key) in _routes(account).items():
        gates = _gates(case, i, route, table)
        if gates is not None:
            if spec_key not in specs:
                raise Unsupported(f"{account.id}: no sourced route '{route}' for {account.bank} yet")
            kept[route] = gates, specs[spec_key]

    heir = [r for r in kept if r in BALANCE_KEYS]
    limit, basis = bank["threshold"][:2]
    how = "unknown"
    if heir:
        lo, hi = _range(case, account.bank)
        how, up, above = _side(lo, hi, limit, basis == "rbi_floor", bank["boundary"] is not None)
        keep = {"legal_heir_up_to_limit": up, "legal_heir_above_limit": above}
        kept = {r: v for r, v in kept.items() if r not in keep or keep[r]}

    branches = []
    for route, (gates, spec) in kept.items():
        conditions = [Condition(key=key, status=status, text=_text(spec["conds"][key][0]), facts=[pointer],
                                citations=_cites(spec["conds"][key][1], p))
                      for key, pointer, status in gates]
        if route in BALANCE_KEYS:
            side = "up" if route == "legal_heir_up_to_limit" else "above"
            ids = {"floor": spec["balance_cites"] + (bank["not_stated"] or ((), ()))[1],
                   "boundary": (bank["boundary"] or ((), (), ()))[2]}.get(how, spec["balance_cites"])
            kind = bank["boundary"][0] if how == "boundary" else how
            conditions.append(Condition(
                key=BALANCE_KEYS[route], status="met" if how == "met" else "unknown", text=_text(f"cond.{side}.{kind}"),
                facts=[f"/accounts/{i}/balance"], citations=_cites(ids)))
        branches.append(Branch(
            route=route, conditions=conditions,
            checklist=_items(spec["checklist"], spec["docs"], p, spec["r"]),
            alternatives=[_items(package, spec["docs"], p, spec["r"]) for package in spec["alternatives"]],
            notes=[_note(kind, text_id, ids, p) for kind, text_id, ids in spec["notes"]],
            citations=_cites(spec["cites"], p)))

    notes = []
    if case.restraining_order == "yes":
        notes.append(_note("claim_on_hold", "note.claim_on_hold", ("rbi.293",)))
    threshold = None
    if heir:
        threshold = Threshold(inr=limit, basis=basis, text=_text(bank["threshold"][2]), citations=_cites(bank["threshold"][3]))
        if bank["not_stated"]:
            notes.append(_note("threshold_not_stated", *bank["not_stated"]))
        if how == "boundary":
            notes.append(_note("threshold_boundary", *bank["boundary"][1:]))
        counted = _counted(case, account.bank)
        if len(counted) >= 2 and any((a.balance.low, a.balance.high) != (0, None) for a in counted):
            notes.append(_note("aggregation_unstated", "note.aggregation_unstated", ("rbi.287",)))
    if not branches:
        notes.append(Note(kind="not_stated", text=_text("note.no_route")))
    if account.kind == "term_deposit":
        notes.append(_note("term_deposit_premature", *bank["premature"]))
        if account.holders == "joint":
            notes.append(_note(*bank["joint_premature"]))
    if account.kind == "recurring_deposit":
        notes.append(_note("not_stated", "note.recurring_deposit_not_stated", ("rbi.283",)))
    return AccountPlan(account_id=account.id, bank=account.bank, kind=account.kind, threshold=threshold,
                       branches=branches, notes=notes)


def _join(words, and_):
    return words[0] if len(words) == 1 else ", ".join(words[:-1]) + f" {and_} " + words[-1]


def route(case):
    """The plan for each account in the case, in the case's order, with the notes that apply to the whole case."""
    plans = [_plan(case, i, a) for i, a in enumerate(case.accounts)]
    notes = [_note("bank_policy_governs", "policy", ())]
    if case.out_of_scope:
        words = [OUT_OF_SCOPE_WORDS[w] for w in dict.fromkeys(case.out_of_scope)]
        items = (_join([en for en, _ in words], "and"), _join([hi for _, hi in words], "और"))
        notes.append(Note(kind="out_of_scope", text=_text("note.out_of_scope", items=items)))
    notes.append(_note("at_the_counter", "note.at_the_counter", ("rbi.317",)))  # last, so the notes before it keep their places
    return CaseResult(corpus_retrieved=corpus_retrieved(), plans=plans, notes=notes)

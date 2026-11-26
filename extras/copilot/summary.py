"""What the copilot's model reads and what its answer shows, both made from the engine's results and nothing else.

`project` is the compact English view of one result that goes to the model. `compare` is how the result for a changed case
differs from the result for the case as it stands, and the passages that stand behind the difference. The model writes
neither, so nothing it says can add a route, a document or a citation to what the user is shown.

`compare` follows the what-if panel's diff.js (static/extras/whatif/diff.js): documents are matched by key, a change of need
alone is no difference, and an account that is new or gone is always listed. test_parity.py runs the same pairs through both."""
from contract.walk import iter_docs

EMPTY = (None, {}, {})  # an account the result does not have: no plan, no routes, no documents


def _notes(notes):
    return [{"kind": n.kind, "text": n.text.en} for n in notes]


def _doc(doc):
    return {"key": doc.key, "name": doc.name, **({} if doc.form is None else {"form": doc.form})}


def _items(items):
    return [{"need": item.need, "docs": [_doc(d) for d in item.docs]} for item in items]


def project(result):
    """The result for the model: English only, with no citations and no pointers to the user's facts. Several documents in one
    item still mean any one of them will do."""
    return {
        "notes": _notes(result.notes),
        "accounts": [{
            "account_id": plan.account_id, "bank": plan.bank, "kind": plan.kind,
            "threshold": None if plan.threshold is None else
            {"inr": plan.threshold.inr, "basis": plan.threshold.basis, "text": plan.threshold.text.en},
            "notes": _notes(plan.notes),
            "routes": [{
                "route": b.route,
                "conditions": [{"key": c.key, "status": c.status, "text": c.text.en} for c in b.conditions],
                "checklist": _items(b.checklist),
                "alternatives": [_items(package) for package in b.alternatives],
                "notes": _notes(b.notes),
            } for b in plan.branches],
        } for plan in result.plans],
    }


def _plans(result):
    """account id -> (plan, {route: branch}, {document key: (its distinct needs, the citations of every place it is listed)})."""
    found = {plan.account_id: (plan, {b.route: b for b in plan.branches}, {}) for plan in result.plans}
    for plan, _branch, _package, item, doc in iter_docs(result):
        needs, cited = found[plan.account_id][2].setdefault(doc.key, ([], []))
        if item.need not in needs:
            needs.append(item.need)
        cited.extend(doc.citations)
    return found


def _entry(plan, old, new):
    """(changed, the diff entry, the citation lists behind it) for one account, `old` and `new` being its `_plans` values."""
    (_, old_routes, old_docs), (_, new_routes, new_docs) = old, new
    added = [r for r in new_routes if r not in old_routes]
    removed = [r for r in old_routes if r not in new_routes]
    gained = [k for k in new_docs if k not in old_docs]
    lost = [k for k in old_docs if k not in new_docs]
    entry = {
        "account_id": plan.account_id, "bank": plan.bank, "kind": plan.kind,
        "routes": {"added": added, "removed": removed},
        "docs": {"added": [{"key": k, "needs": new_docs[k][0]} for k in gained],
                 "removed": [{"key": k, "needs": old_docs[k][0]} for k in lost]},
    }
    why = [*(new_routes[r].citations for r in added), *(old_routes[r].citations for r in removed),
           *(new_docs[k][1] for k in gained), *(old_docs[k][1] for k in lost)]
    return bool(added or removed or gained or lost), entry, why


def compare(before, after):
    """(diff, citations): how `after` differs from `before`, and the passages behind it, each once, in the order found.
    Accounts come in the order of `after`, those only `before` had last; an account that did not change is left out."""
    was, now = _plans(before), _plans(after)
    accounts, cited = [], {}

    def add(entry, why):
        accounts.append(entry)
        for group in why:
            for citation in group:
                cited.setdefault(citation.passage_id, citation)

    for account_id, new in now.items():
        changed, entry, why = _entry(new[0], was.get(account_id, EMPTY), new)
        if changed or account_id not in was:
            add(entry, why)
    for account_id, old in was.items():
        if account_id not in now:
            add(*_entry(old[0], old, EMPTY)[1:])
    return {"accounts": accounts}, list(cited.values())

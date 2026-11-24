// The gathering list: the documents a family has to collect, grouped by the contract's shared document key across all accounts.
// Pure: a CaseResult in, plain data out. It reads the result and never writes to it, and it never throws on odd data.
// It has no rule of its own: what a document is called, which form it is on and how much it is needed all come from the result.

// What a listing can say about a document at one account, in a fixed order.
export const TAGS = ['needed', 'some_routes', 'choice', 'if_applicable', 'may_ask'];

const list = (x) => (Array.isArray(x) ? x : []);
const text = (x) => (typeof x === 'string' ? x : '');
const object = (x) => x !== null && typeof x === 'object' && !Array.isArray(x);
const addOnce = (into, value) => {
  if (value && !into.includes(value)) into.push(value);
};

// One account's plan: each document key it lists, in the order a walk of the plan meets it
// (routes in order, each route's checklist before its packages), with the bank's own names and forms and the tags.
function readPlan(plan) {
  const seen = new Map();
  const branches = list(plan.branches).filter(object);

  const visit = (items, route, inPackage) => {
    for (const item of list(items)) {
      if (!object(item)) continue;
      const docs = list(item.docs);
      for (const doc of docs) {
        if (!object(doc) || text(doc.key) === '') continue;
        if (!seen.has(doc.key)) seen.set(doc.key, { names: [], forms: [], plain: new Set(), choice: false, if_applicable: false, may_ask: false });
        const s = seen.get(doc.key);
        addOnce(s.names, text(doc.name));
        addOnce(s.forms, text(doc.form));
        if (item.need === 'required') {
          // One of several, or inside a package: the family picks, so it is not a plain requirement.
          if (inPackage || docs.length > 1) s.choice = true;
          else s.plain.add(route);
        } else if (item.need === 'if_applicable') s.if_applicable = true;
        else if (item.need === 'bank_may_ask') s.may_ask = true;
      }
    }
  };
  branches.forEach((branch, route) => {
    visit(branch.checklist, route, false);
    for (const pack of list(branch.alternatives)) visit(pack, route, true);
  });

  const docs = new Map();
  for (const [key, s] of seen) {
    const plain = s.plain.size;
    const on = {
      needed: plain > 0 && plain === branches.length,
      some_routes: plain > 0 && plain < branches.length,
      choice: s.choice,
      if_applicable: s.if_applicable,
      may_ask: s.may_ask,
    };
    docs.set(key, { names: s.names, forms: s.forms, tags: TAGS.filter((tag) => on[tag]) });
  }
  return {
    account: { account_id: plan.account_id, bank: text(plan.bank), kind: text(plan.kind), count: docs.size },
    docs,
  };
}

// What one bank calls a document, on one line: its names, then its forms in brackets. A form with no name stands alone.
export function bankWords(at) {
  const names = list(at?.names).join('; ');
  const forms = list(at?.forms).join(', ');
  if (!forms) return names;
  return names ? `${names} (${forms})` : forms;
}

export function gatherList(result) {
  if (!object(result) || !Array.isArray(result.plans)) return { ok: false, accounts: [], common: [], some: [] };

  const plans = result.plans.filter((plan) => object(plan) && text(plan.account_id) !== '').map(readPlan);
  const byKey = new Map();
  for (const { account, docs } of plans) {
    for (const [key, at] of docs) {
      if (!byKey.has(key)) byKey.set(key, []);
      byKey.get(key).push({ account_id: account.account_id, bank: account.bank, kind: account.kind, ...at });
    }
  }
  const entries = [...byKey].map(([key, at]) => ({ key, at }));
  return {
    ok: true,
    accounts: plans.map((p) => p.account),
    common: entries.filter((e) => e.at.length === plans.length),
    some: entries.filter((e) => e.at.length < plans.length),
  };
}

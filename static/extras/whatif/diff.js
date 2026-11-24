// Compares two CaseResults (the contract's shapes): which accounts, routes and documents a change adds or removes.
// Pure and total: it reads its inputs, changes nothing, and gives ok false for anything that is not a result.
const list = (x) => (Array.isArray(x) ? x : []);
const text = (x) => (typeof x === 'string' ? x : '');
const NONE = { routes: [], docs: [] };

// The routes of one account and every document key under any of them, with the distinct needs it is listed under.
function summarize(plan) {
  const routes = [];
  const needs = new Map();
  const addItem = (item) => {
    for (const doc of list(item?.docs)) {
      if (!text(doc?.key)) continue;
      if (!needs.has(doc.key)) needs.set(doc.key, []);
      const seen = needs.get(doc.key);
      if (text(item.need) && !seen.includes(item.need)) seen.push(item.need);
    }
  };
  for (const branch of list(plan.branches)) {
    if (text(branch?.route)) routes.push(branch.route);
    list(branch?.checklist).forEach(addItem);
    for (const pkg of list(branch?.alternatives)) list(pkg).forEach(addItem);
  }
  return { routes, docs: [...needs].map(([key, n]) => ({ key, needs: n })) };
}

// What `from` has that `to` lacks, matched by route name or by document key.
const lacking = (from, to, id = (x) => x) => from.filter((x) => !to.some((y) => id(y) === id(x)));
const byKey = (doc) => doc.key;

function change(plan, state, from, to) {
  return {
    account_id: plan.account_id, bank: text(plan.bank), kind: text(plan.kind), state,
    routes: { added: lacking(to.routes, from.routes), removed: lacking(from.routes, to.routes) },
    docs: { added: lacking(to.docs, from.docs, byKey), removed: lacking(from.docs, to.docs, byKey) },
  };
}

const unchanged = (c) => !c.routes.added.length && !c.routes.removed.length && !c.docs.added.length && !c.docs.removed.length;

// account_id -> plan, for the plans that have an account id
const byAccount = (result) =>
  new Map(result.plans.filter((p) => text(p?.account_id)).map((p) => [p.account_id, p]));

export function diffResults(before, after) {
  if (!Array.isArray(before?.plans) || !Array.isArray(after?.plans)) return { ok: false, accounts: [] };
  const was = byAccount(before);
  const now = byAccount(after);
  const accounts = [];
  for (const [id, plan] of now) {
    const kept = was.has(id);
    const c = change(plan, kept ? 'kept' : 'added', kept ? summarize(was.get(id)) : NONE, summarize(plan));
    if (!kept || !unchanged(c)) accounts.push(c);
  }
  for (const [id, plan] of was) if (!now.has(id)) accounts.push(change(plan, 'removed', summarize(plan), NONE));
  return { ok: true, accounts };
}

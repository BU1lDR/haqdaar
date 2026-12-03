// The page's reading of a result, as plain data (static/view.js). No browser needed: a result goes in, a view comes out.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import { NEEDS, NOTE_GROUPS, fmtDate, fmtInr, fmtLakh, freshView, groupByNeed, pick, resultView } from '../static/view.js';

const json = (path) => JSON.parse(readFileSync(new URL(`../${path}`, import.meta.url), 'utf8'));
const NAMES = ['two_banks_no_nominee', 'nominee_icici', 'icici_term_deposit_on_threshold'];
const RESULTS = Object.fromEntries(NAMES.map((n) => [n, json(`contract/fixtures/${n}.result.json`)]));
const DOCS = json('contract/doc_info.json');
const SCHEMA = json('contract/result.schema.json');

const RUPEE = '₹';
const DEVANAGARI = /[ऀ-ॿ]/;
const clone = (x) => structuredClone(x);
const view = (name, lang = 'en', edit = () => {}) => {
  const result = clone(RESULTS[name]);
  edit(result);
  return resultView(result, lang, DOCS);
};
const sorted = (list) => [...list].sort();
const ascending = (list) => list.every((n, k) => k === 0 || list[k - 1] < n);
const cite = (id) => ({ passage_id: id, source: 'test', source_title: `Title ${id}`, locator: id, as_of: null });

// --- the small formatters ------------------------------------------------------------------------------------------

test('an amount is written in rupees with lakh and crore grouping and plain digits', () => {
  assert.equal(fmtInr(1500000), `${RUPEE}15,00,000`);
  assert.equal(fmtInr(20000000), `${RUPEE}2,00,00,000`);
  assert.equal(fmtInr(999), `${RUPEE}999`);
  assert.equal(fmtInr(0), `${RUPEE}0`);
});

test('an amount is said the way a reader says it: in lakh or crore when it comes out whole, in full when it does not', () => {
  for (const [inr, en, hi] of [
    [1500000, `${RUPEE}15 lakh`, `${RUPEE}15 लाख`],
    [100000, `${RUPEE}1 lakh`, `${RUPEE}1 लाख`],
    [20000000, `${RUPEE}2 crore`, `${RUPEE}2 करोड़`],
    [10000000, `${RUPEE}1 crore`, `${RUPEE}1 करोड़`],
    [12500000, `${RUPEE}125 lakh`, `${RUPEE}125 लाख`], // whole lakhs but not whole crores: still said in lakh
    [1250000, `${RUPEE}12,50,000`, `${RUPEE}12,50,000`], // half a lakh over: written in full, never as a decimal
    [99999, `${RUPEE}99,999`, `${RUPEE}99,999`],
    [0, `${RUPEE}0`, `${RUPEE}0`], // not "0 crore"
  ]) {
    assert.equal(fmtLakh(inr, 'en'), en, String(inr));
    assert.equal(fmtLakh(inr, 'hi'), hi, String(inr));
  }
});

test('a date is written for the reader, from a full date, a month or a year, with plain digits', () => {
  assert.match(fmtDate('2026-10-01', 'en'), /^1 Oct 2026$/);
  assert.match(fmtDate('2025-09', 'en'), /^Sep 2025$/);
  assert.equal(fmtDate('2025', 'en'), '2025');
  for (const iso of ['2026-10-01', '2025-09', '2025']) {
    const hi = fmtDate(iso, 'hi');
    assert.match(hi, /^[\x20-\x7eऀ-ॿ]+$/, 'Hindi text with ASCII digits only');
    assert.match(hi, /2025|2026/);
  }
  assert.match(fmtDate('2026-10-01', 'hi'), DEVANAGARI);
});

test('a date the formatter cannot read is shown as it came, not as "Invalid Date"', () => {
  // a month that does not exist, a day that does not exist, a timestamp, extra digits, short fields, no separators
  for (const odd of ['soon', '', '2026-13-45', '2026-13-01', '2026-00-05', '2026-02-30', '2026-10-01T00:00', '12026-10-01', '2026-1-5', '20261001']) {
    assert.equal(fmtDate(odd, 'en'), odd);
    assert.equal(fmtDate(odd, 'hi'), odd);
  }
});

test('a date reads the same wherever the browser is: the time zone never moves it to another day', () => {
  const was = process.env.TZ;
  try {
    for (const zone of ['America/Los_Angeles', 'Pacific/Kiritimati']) {
      process.env.TZ = zone;
      assert.equal(fmtDate('2026-10-01', 'en'), '1 Oct 2026', zone);
      assert.match(fmtDate('2026-10-01', 'hi'), /^1 /, zone);
    }
  } finally {
    if (was === undefined) delete process.env.TZ; else process.env.TZ = was;
  }
});

test('a text is shown in Hindi when it has Hindi, and in English, marked as a fallback, when it has not', () => {
  const both = { en: 'Claim form', hi: 'x' };
  assert.deepEqual(pick(both, 'en'), { text: 'Claim form', lang: 'en', fallback: false });
  assert.deepEqual(pick(both, 'hi'), { text: 'x', lang: 'hi', fallback: false });
  assert.deepEqual(pick({ en: 'Claim form', hi: null }, 'hi'), { text: 'Claim form', lang: 'en', fallback: true });
  assert.deepEqual(pick({ en: 'Claim form' }, 'hi'), { text: 'Claim form', lang: 'en', fallback: true });
});

test('documents are grouped required first, then only-in-some-situations, then may-be-asked, each keeping its order', () => {
  const item = (need, id) => ({ need, docs: [{ key: id }] });
  const items = [item('bank_may_ask', 'a'), item('required', 'b'), item('if_applicable', 'c'), item('required', 'd')];
  const groups = groupByNeed(items);
  assert.deepEqual(groups.map((g) => g.need), ['required', 'if_applicable', 'bank_may_ask']);
  assert.deepEqual(groups[0].items.map((i) => i.docs[0].key), ['b', 'd']);
  assert.deepEqual(groupByNeed([item('bank_may_ask', 'a')]).map((g) => g.need), ['bank_may_ask']);
  assert.deepEqual(groupByNeed([]), []);
});

test('the needs and the note groups cover exactly what the contract defines', () => {
  assert.deepEqual(sorted(NEEDS), sorted(SCHEMA.$defs.ChecklistItem.properties.need.enum));
  const grouped = Object.values(NOTE_GROUPS).flat();
  assert.deepEqual(sorted(grouped), sorted(SCHEMA.$defs.Note.properties.kind.enum), 'every note kind in exactly one group');
  assert.equal(new Set(grouped).size, grouped.length);
});

// --- one result --------------------------------------------------------------------------------------------------------

test('the date the documents were retrieved is shown, and the one policy note is kept apart from the other notes', () => {
  const v = view('two_banks_no_nominee');
  assert.match(v.retrieved, /^21 Nov 2026$/);
  const policy = RESULTS.two_banks_no_nominee.notes.find((n) => n.kind === 'bank_policy_governs');
  assert.deepEqual(v.policy, pick(policy.text, 'en'));
  assert.deepEqual(v.notices, []);
});

test('a result-level note other than the policy note is kept, in its group, with its own sources', () => {
  const v = view('two_banks_no_nominee', 'en', (r) => {
    r.notes.push({ kind: 'out_of_scope', text: { en: 'Lockers are not covered.', hi: null }, citations: [] });
  });
  assert.equal(v.notices.length, 1);
  assert.deepEqual([v.notices[0].kind, v.notices[0].group, v.notices[0].text.text], ['out_of_scope', 'check', 'Lockers are not covered.']);
  assert.deepEqual(v.noticeSources, []);
});

test('result-level notes come in the order the page shows them: the ones to check first', () => {
  const note = (kind) => ({ kind, text: { en: kind, hi: null }, citations: [] });
  const v = view('two_banks_no_nominee', 'en', (r) => { r.notes.push(note('nominee_trustee'), note('out_of_scope')); });
  assert.deepEqual(v.notices.map((n) => n.kind), ['out_of_scope', 'nominee_trustee']);
});

test('each account is a plan with its bank and kind, and every branch the engine gave is shown', () => {
  const v = view('two_banks_no_nominee');
  const raw = RESULTS.two_banks_no_nominee;
  assert.deepEqual(v.plans.map((p) => [p.id, p.bank, p.kind]), raw.plans.map((p) => [p.account_id, p.bank, p.kind]));
  v.plans.forEach((p, i) => assert.deepEqual(p.branches.map((b) => b.route), raw.plans[i].branches.map((b) => b.route)));
  assert.equal(v.plans[0].branches.length, 2);
});

// The limit is said where a route depends on it, in the two legal-heir routes (the old card at the top of the account, with the figure large, is gone).
const LIMIT_SIDE = { legal_heir_up_to_limit: 'up', legal_heir_above_limit: 'above' };
const LIMIT_ROUTES = Object.keys(LIMIT_SIDE);

test('only the two legal-heir routes depend on the limit, so only they carry it, each on its own side', () => {
  for (const name of NAMES) {
    view(name).plans.forEach((p, i) => p.branches.forEach((b) => {
      const want = RESULTS[name].plans[i].threshold ? (LIMIT_SIDE[b.route] ?? null) : null;
      assert.equal(b.limit === null ? null : b.limit.side, want, `${name}: ${b.route}`);
    }));
  }
  assert.deepEqual(view('nominee_icici').plans[0].branches.map((b) => b.limit), [null], 'a route by a nominee has no limit to say');
  assert.ok(view('two_banks_no_nominee').plans.every((p) => p.branches.length === 2 && p.branches.every((b) => b.limit !== null)), 'the example has two limit routes in each plan, or the checks above prove little');
  assert.ok(view('two_banks_no_nominee').plans.every((p) => !('threshold' in p)), 'the account no longer has a limit of its own to show above its routes');
});

test('a limit the bank states and a limit that is only the lowest RBI allows are never mixed up', () => {
  const [sbi, hdfc] = view('two_banks_no_nominee').plans;
  const said = (p) => p.branches.map((b) => [b.limit.side, b.limit.basis, b.limit.amount]);
  assert.deepEqual(said(sbi), [['up', 'bank_stated', `${RUPEE}15 lakh`], ['above', 'bank_stated', `${RUPEE}15 lakh`]]);
  assert.deepEqual(said(hdfc), [['up', 'rbi_floor', `${RUPEE}15 lakh`], ['above', 'rbi_floor', `${RUPEE}15 lakh`]]);
  assert.ok(hdfc.deciding.some((n) => n.kind === 'threshold_not_stated' && n.group === 'check'), 'the figure is only the RBI floor, and the page says to check with the bank, next to the routes');
  const icici = view('icici_term_deposit_on_threshold').plans[0];
  assert.ok(icici.branches.filter((b) => b.limit).length > 0);
  assert.ok(icici.branches.filter((b) => b.limit).every((b) => b.limit.basis === 'bank_stated' && b.limit.amount === `${RUPEE}2 crore`));
  assert.equal(view('two_banks_no_nominee', 'hi').plans[0].branches[0].limit.amount, `${RUPEE}15 लाख`, 'and in Hindi the amount is said in Hindi');
});

test('a route is told whether the engine already has the balance on its side: only then does the page say the limit is met', () => {
  const open = (edit) => view('two_banks_no_nominee', 'en', (r) => edit(r.plans[0].branches)).plans[0].branches.map((b) => b.limit.open);
  const balance = (b, key) => b.conditions.find((c) => c.key === key);
  assert.deepEqual(open(() => {}), [true, true], 'the examples leave the balance open');
  assert.deepEqual(open(([up]) => { balance(up, 'balance_up_to_threshold').status = 'met'; }), [false, true]);
  assert.deepEqual(open(([, above]) => { balance(above, 'balance_above_threshold').status = 'met'; }), [true, false]);
  // a route with no balance condition at all is never called met
  assert.deepEqual(open(([up]) => { up.conditions = up.conditions.filter((c) => c.key !== 'balance_up_to_threshold'); }), [true, true]);
  // and the other side's condition says nothing about this one
  assert.deepEqual(open(([up]) => { balance(up, 'balance_up_to_threshold').key = 'balance_above_threshold'; }), [true, true]);
});

test("the engine's own statement of the limit is carried once, by the first route that depends on it, and rests on the sources the limit rests on", () => {
  const v = view('two_banks_no_nominee');
  v.plans.forEach((p, i) => {
    const raw = RESULTS.two_banks_no_nominee.plans[i].threshold;
    assert.deepEqual(p.branches.map((b) => b.limit.text?.text ?? null), [raw.text.en, null]);
    assert.ok(p.branches[0].limit.refs.length > 0);
    assert.deepEqual(p.branches[1].limit.refs, p.branches[0].limit.refs, 'both routes rest on the same sources for the limit');
    assert.equal(p.limitAlone, null);
  });
  // when the engine has dropped the first of the two, the one left carries it
  const above = view('two_banks_no_nominee', 'en', (r) => { r.plans[0].branches.shift(); }).plans[0];
  assert.deepEqual(above.branches.map((b) => [b.limit.side, b.limit.text !== null]), [['above', true]]);
  // in Hindi it is Hindi; a statement with no Hindi is English, marked, and counted once however many routes carry the limit
  const hi = view('two_banks_no_nominee', 'hi');
  assert.deepEqual([hi.plans[0].branches[0].limit.text.lang, hi.fallbackCount], ['hi', 0]);
  const none = view('two_banks_no_nominee', 'hi', (r) => { r.plans[0].threshold.text.hi = null; });
  assert.deepEqual([none.plans[0].branches[0].limit.text.lang, none.plans[0].branches[0].limit.text.fallback, none.fallbackCount], ['en', true, 1]);
});

test('a limit the engine gives to a plan with no route that depends on it is not dropped: it is told on its own, with its sources', () => {
  const stated = RESULTS.icici_term_deposit_on_threshold.plans[0].threshold;
  const p = view('nominee_icici', 'en', (r) => { r.plans[0].threshold = clone(stated); }).plans[0];
  assert.deepEqual(p.branches.map((b) => b.limit), [null]);
  assert.equal(p.limitAlone.text.text, stated.text.en);
  assert.ok(p.limitAlone.refs.length > 0);
  assert.equal(view('nominee_icici').plans[0].limitAlone, null, 'and a plan with no limit says nothing of one');
  assert.equal(view('two_banks_no_nominee').plans[0].limitAlone, null, 'nor does a plan whose routes already carry it');
});

test('every condition is kept in the order given, and every open one stays visible as open', () => {
  const v = view('two_banks_no_nominee');
  const raw = RESULTS.two_banks_no_nominee;
  v.plans.forEach((p, i) => p.branches.forEach((b, j) => {
    const want = raw.plans[i].branches[j].conditions;
    assert.deepEqual(b.conditions.map((c) => [c.key, c.status]), want.map((c) => [c.key, c.status]));
    assert.equal(b.conditions.filter((c) => c.status === 'unknown').length, 1);
    assert.deepEqual(b.conditions.map((c) => c.text.text), want.map((c) => c.text.en));
  }));
  const nominee = view('nominee_icici').plans[0].branches[0].conditions;
  assert.deepEqual(nominee.map((c) => c.status), ['met', 'met', 'unknown']);
});

test('the documents of a branch are grouped by how sure the source is, and "any one will do" is flagged', () => {
  const [sbi] = view('two_banks_no_nominee').plans;
  const [upTo, above] = sbi.branches;
  assert.deepEqual(upTo.needs.map((g) => g.need), ['required', 'if_applicable']);
  const required = upTo.needs[0].items;
  assert.deepEqual(required.map((i) => i.docs.map((d) => d.key)),
    [['claim_form'], ['death_proof'], ['ovd'], ['indemnity_bond'], ['legal_heir_certificate', 'independent_declaration']]);
  assert.deepEqual(required.map((i) => i.anyOne), [false, false, false, false, true]);
  assert.deepEqual(upTo.needs[1].items.map((i) => i.docs[0].key), ['disclaimer']);
  assert.deepEqual(above.needs.map((g) => g.need), ['required', 'bank_may_ask']);
  assert.deepEqual(above.needs[1].items.map((i) => i.docs[0].key), ['surety_bond']);
});

test('a document line has our plain label and the source\'s own name and form number, each in its own language', () => {
  const doc = view('two_banks_no_nominee').plans[0].branches[0].needs[0].items[0].docs[0];
  const raw = RESULTS.two_banks_no_nominee.plans[0].branches[0].checklist[0].docs[0];
  assert.equal(doc.key, 'claim_form');
  assert.deepEqual(doc.label, { text: DOCS.claim_form.label.en, lang: 'en', fallback: false });
  assert.deepEqual([doc.name, doc.form], [raw.name, raw.form]);
  const hi = view('two_banks_no_nominee', 'hi').plans[0].branches[0].needs[0].items[0].docs[0];
  assert.deepEqual(hi.label, { text: DOCS.claim_form.label.hi, lang: 'hi', fallback: false });
  assert.equal(hi.name, raw.name, 'the bank\'s own words are never translated');
});

test('a document the labels do not know is still shown, under the source\'s own name', () => {
  const v = resultView(clone(RESULTS.nominee_icici), 'en', {});
  const doc = v.plans[0].branches[0].needs[0].items[0].docs[0];
  assert.deepEqual(doc.label, { text: doc.name, lang: 'en', fallback: false });
});

test('a limit above which the source offers two sets of documents shows both sets, each grouped', () => {
  const [sbi] = view('two_banks_no_nominee').plans;
  const raw = RESULTS.two_banks_no_nominee.plans[0].branches[1].alternatives;
  const above = sbi.branches[1];
  assert.equal(above.packages.length, raw.length);
  above.packages.forEach((pkg, i) => {
    const keys = pkg.flatMap((g) => g.items.flatMap((it) => it.docs.map((d) => d.key)));
    assert.deepEqual(sorted(keys), sorted(raw[i].flatMap((it) => it.docs.map((d) => d.key))));
    const needs = pkg.map((g) => g.need);
    assert.deepEqual(needs, [...needs].sort((a, b) => NEEDS.indexOf(a) - NEEDS.indexOf(b)), 'grouped in the fixed order');
  });
  assert.deepEqual(sbi.branches[0].packages, []);
});

test('notes are told apart: things to check with the bank, and things that are good to know', () => {
  const nominee = view('nominee_icici').plans[0].branches[0].notes;
  assert.deepEqual(nominee.map((n) => [n.kind, n.group]), [['nominee_trustee', 'know'], ['nominee_any_amount', 'know']]);
  const td = view('icici_term_deposit_on_threshold').plans[0];
  assert.deepEqual([...td.deciding, ...td.notes].map((n) => [n.kind, n.group]), [['threshold_boundary', 'check'], ['term_deposit_premature', 'know']]);
  const above = view('two_banks_no_nominee').plans[0].branches[1].notes;
  assert.deepEqual(above.map((n) => [n.kind, n.group]), [['not_stated', 'check'], ['document_formality', 'check']]);
});

test('a note kind the page does not know yet is shown as something to check, never dropped', () => {
  const v = view('nominee_icici', 'en', (r) => { r.plans[0].branches[0].notes[0].kind = 'some_future_kind'; });
  assert.equal(v.plans[0].branches[0].notes[0].group, 'check');
});

test('the notes that can change which route applies are told apart from the rest of an account\'s notes, to be shown next to the routes', () => {
  const kinds = (notes) => notes.map((n) => n.kind);
  const hdfc = view('two_banks_no_nominee').plans[1];
  assert.deepEqual([kinds(hdfc.deciding), kinds(hdfc.notes)], [['threshold_not_stated'], []], 'a bank that does not state its limit: that decides the route');
  const td = view('icici_term_deposit_on_threshold').plans[0];
  assert.deepEqual([kinds(td.deciding), kinds(td.notes)], [['threshold_boundary'], ['term_deposit_premature']], 'a balance on the limit decides the route, the early withdrawal does not');
  const note = (kind) => ({ kind, text: { en: kind, hi: null }, citations: [] });
  // the three kinds that can change the route, among kinds that cannot, in an order of the engine's own
  const mixed = view('nominee_icici', 'en', (r) => {
    r.plans[0].notes.push(note('claim_on_hold'), note('aggregation_unstated'), note('nominee_trustee'), note('threshold_boundary'), note('not_stated'), note('threshold_not_stated'));
  }).plans[0];
  assert.deepEqual(kinds(mixed.deciding), ['aggregation_unstated', 'threshold_boundary', 'threshold_not_stated'], 'those three kinds, in the order the engine gave them');
  assert.ok(mixed.deciding.every((n) => n.group === 'check'), 'and they stay things to check with the bank');
  assert.deepEqual(kinds(mixed.notes), ['claim_on_hold', 'not_stated', 'nominee_trustee'], 'the others keep the page\'s order: the ones to check first');
  // a route's own notes are about that route and are never split
  const own = view('nominee_icici', 'en', (r) => { r.plans[0].branches[0].notes.push(note('threshold_boundary')); }).plans[0];
  assert.deepEqual([kinds(own.deciding), kinds(own.branches[0].notes)], [[], ['threshold_boundary', 'nominee_trustee', 'nominee_any_amount']]);
});

// --- the sources ---------------------------------------------------------------------------------------------------------

// The page lists a group's notes together, the ones to check first, so that is the order they are shown and numbered in.
const shown = (notes) => Object.values(NOTE_GROUPS).flatMap((kinds) => notes.filter((n) => kinds.includes(n.kind)));

// The notes that can change which route applies stand next to the routes, ahead of them; the account's other notes come after the routes (written out here so that a change in view.js has to be noticed).
const DECIDING = ['threshold_boundary', 'threshold_not_stated', 'aggregation_unstated'];
const decidingOf = (notes) => notes.filter((n) => DECIDING.includes(n.kind));
const restOf = (notes) => notes.filter((n) => !DECIDING.includes(n.kind));

// every citation of a plan in the order the page shows it (view.js says why the numbers follow this order)
function* readingOrder(plan) {
  for (const n of shown(decidingOf(plan.notes))) yield* n.citations;
  // the limit is said in the routes that depend on it, under their heading; a plan with no such route says it on its own, after the notes that can change the route
  const carried = plan.branches.some((b) => LIMIT_ROUTES.includes(b.route));
  if (plan.threshold && !carried) yield* plan.threshold.citations;
  const docs = (items) => items.flatMap((i) => i.docs.flatMap((d) => d.citations));
  const grouped = (items) => NEEDS.flatMap((need) => items.filter((i) => i.need === need));
  for (const b of plan.branches) {
    if (plan.threshold && LIMIT_ROUTES.includes(b.route)) yield* plan.threshold.citations;
    yield* b.citations;
    for (const c of b.conditions) yield* c.citations;
    yield* docs(grouped(b.checklist));
    for (const pkg of b.alternatives) yield* docs(grouped(pkg));
    for (const n of shown(b.notes)) yield* n.citations;
  }
  for (const n of shown(restOf(plan.notes))) yield* n.citations;
}

// every list of source numbers on a plan, one list per claim
function* refLists(p) {
  const docs = (groups) => groups.flatMap((g) => g.items.flatMap((i) => i.docs));
  for (const n of p.deciding) yield n.refs;
  if (p.limitAlone) yield p.limitAlone.refs;
  for (const b of p.branches) {
    if (b.limit) yield b.limit.refs;
    yield b.refs;
    for (const c of b.conditions) yield c.refs;
    for (const d of [...docs(b.needs), ...b.packages.flatMap(docs)]) yield d.refs;
    for (const n of b.notes) yield n.refs;
  }
  for (const n of p.notes) yield n.refs;
}

function refsInReadingOrder(p) {
  const out = [];
  const docs = (groups) => groups.flatMap((g) => g.items.flatMap((i) => i.docs.flatMap((d) => d.refs)));
  for (const n of shown(p.deciding)) out.push(...n.refs);
  out.push(...(p.limitAlone?.refs ?? []));
  for (const b of p.branches) {
    out.push(...(b.limit?.refs ?? []), ...b.refs, ...b.conditions.flatMap((c) => c.refs), ...docs(b.needs));
    for (const pkg of b.packages) out.push(...docs(pkg));
    for (const n of shown(b.notes)) out.push(...n.refs);
  }
  for (const n of shown(p.notes)) out.push(...n.refs);
  return out;
}

// The fixtures cite the same few passages again and again, so the order in which claims are numbered shows only in part.
// This copy gives every claim a source nobody else cites, which makes every step of the order visible.
function everyClaimItsOwnSource(result) {
  const raw = clone(result);
  let k = 0;
  const own = (claim) => { claim.citations = [cite(`u.${++k}`)]; };
  for (const plan of raw.plans) {
    if (plan.threshold) own(plan.threshold);
    plan.notes.forEach(own);
    for (const b of plan.branches) {
      own(b);
      b.conditions.forEach(own);
      for (const item of [...b.checklist, ...b.alternatives.flat()]) item.docs.forEach(own);
      b.notes.forEach(own);
    }
  }
  return raw;
}

// The engine may list a good-to-know note before one to check, though the page shows the ones to check first, and may list a note that can change the route
// after the others, though the page shows it next to the routes. This copy names a good-to-know note first and a note to check last in every list of notes,
// each with a source of its own, and gives every account a note that can change the route after all of them.
function notesAgainstTheOrder(result) {
  const raw = clone(result);
  const note = (kind, id) => ({ kind, text: { en: id, hi: null }, citations: [cite(id)] });
  raw.plans.forEach((plan, i) => {
    plan.notes.unshift(note('nominee_trustee', `n.${i}`));
    plan.notes.push(note('sources_differ', `m.${i}`), note('aggregation_unstated', `d.${i}`));
    plan.branches.forEach((b, j) => {
      b.notes.unshift(note('nominee_trustee', `n.${i}.${j}`));
      b.notes.push(note('sources_differ', `m.${i}.${j}`));
    });
  });
  return raw;
}

// A plan that has a limit and no route that depends on it (the engine does not give this today; the page still says the limit, once, on its own).
function aLimitNoRouteDependsOn() {
  const raw = everyClaimItsOwnSource(RESULTS.nominee_icici);
  raw.plans[0].threshold = { ...clone(RESULTS.icici_term_deposit_on_threshold.plans[0].threshold), citations: [cite('t.1')] };
  return raw;
}

test('each plan lists its sources once each, numbered in the order they first appear on the page', () => {
  const cases = [...NAMES.map((name) => [name, RESULTS[name]]), ['one source per claim', everyClaimItsOwnSource(RESULTS.two_banks_no_nominee)],
    ['a limit no route depends on', aLimitNoRouteDependsOn()],
    ['notes listed against the page order', notesAgainstTheOrder(everyClaimItsOwnSource(RESULTS.icici_term_deposit_on_threshold))]];
  for (const [name, result] of cases) {
    const v = resultView(clone(result), 'en', DOCS);
    result.plans.forEach((raw, i) => {
      const p = v.plans[i];
      const wanted = [...new Set([...readingOrder(raw)].map((c) => c.passage_id))];
      assert.deepEqual(p.sources.map((s) => s.passage_id), wanted, name);
      assert.deepEqual(p.sources.map((s) => s.n), wanted.map((_, k) => k + 1));
      const seen = [];
      for (const r of refsInReadingOrder(p)) if (!seen.includes(r)) seen.push(r);
      assert.deepEqual(seen, wanted.map((_, k) => k + 1), `${name}: new numbers appear 1, 2, 3 ... down the page`);
    });
  }
  const own = everyClaimItsOwnSource(RESULTS.two_banks_no_nominee);
  assert.ok(resultView(clone(own), 'en', DOCS).plans[0].sources.length > 20, 'the copy really gives each claim its own source');
});

test('a number on the page points at the source the claim cites, and a plan numbers from 1 again', () => {
  const v = view('two_banks_no_nominee');
  const [sbi, hdfc] = v.plans;
  const raw = RESULTS.two_banks_no_nominee.plans[0].branches[0];
  const ids = (p, refs) => sorted(refs.map((n) => p.sources[n - 1].passage_id));
  assert.deepEqual(ids(sbi, sbi.branches[0].refs), sorted([...new Set(raw.citations.map((c) => c.passage_id))]));
  assert.equal(sbi.sources[0].n, 1);
  assert.equal(hdfc.sources[0].n, 1);
});

test('the numbers behind one claim come in ascending order and each appears once, wherever the claim is', () => {
  for (const name of NAMES) for (const p of view(name).plans) for (const refs of refLists(p)) assert.ok(ascending(refs), `${name}: ${refs}`);
  // a claim that cites a new source and then an older one is listed oldest number first
  const sbi = view('two_banks_no_nominee').plans[0];
  const asCited = RESULTS.two_banks_no_nominee.plans[0].branches[1].citations.map((c) => sbi.sources.find((s) => s.passage_id === c.passage_id).n);
  assert.ok(!ascending(asCited), 'this fixture has a claim citing a new source and then an older one, or the check above proves nothing');
  assert.deepEqual(sbi.branches[1].refs, [...asCited].sort((a, b) => a - b));
  // twelve sources in one claim: 10, 11 ... come after 9, not after 1 (an ordinary text sort would get this wrong)
  const many = view('nominee_icici', 'en', (r) => {
    r.plans[0].branches[0].conditions[0].citations = Array.from({ length: 12 }, (_, k) => cite(`x.${k + 1}`));
  });
  const refs = many.plans[0].branches[0].conditions[0].refs;
  assert.equal(refs.length, 12);
  assert.ok(ascending(refs), String(refs));
  // the same source cited twice by one claim is one number
  const twice = view('nominee_icici', 'en', (r) => {
    r.plans[0].branches[0].conditions[0].citations = [cite('x.1'), cite('x.2'), cite('x.1')];
  });
  assert.equal(new Set(twice.plans[0].branches[0].conditions[0].refs).size, twice.plans[0].branches[0].conditions[0].refs.length);
  assert.equal(twice.plans[0].branches[0].conditions[0].refs.length, 2);
});

test('a source shows its title, where in it, and its own date, or the retrieval date when it has none', () => {
  const v = view('two_banks_no_nominee');
  const rbi = v.plans[0].sources.find((s) => s.passage_id === 'rbi.290');
  assert.deepEqual([rbi.source_title, rbi.locator, rbi.date, rbi.dated],
    ['Reserve Bank of India (Commercial Banks - Responsible Business Conduct) Directions, 2025, RBI/2025-26/170 (Updated as on October 1, 2026)',
      'para 290', '1 Oct 2026', 'as_of']);
  const raw = JSON.parse(JSON.stringify(RESULTS.two_banks_no_nominee), (key, value) => (key === 'as_of' ? null : value));
  const undated = resultView(raw, 'en', DOCS).plans[0].sources;
  assert.ok(undated.length > 1);
  assert.ok(undated.every((s) => s.date === '21 Nov 2026' && s.dated === 'retrieved'));
});

test('a source carries the id of the file it comes from, so the page can say when that file was last checked', () => {
  const v = view('two_banks_no_nominee');
  const of = (plan, id) => plan.sources.find((s) => s.passage_id === id).source;
  assert.equal(of(v.plans[0], 'rbi.290'), 'rbi-170md-web-page');
  assert.equal(of(v.plans[0], 'sbi.i-b.6'), 'sbi-forms');
  assert.equal(of(v.plans[1], 'hdfc.i-b.6'), 'hdfc-i-b');
  assert.ok(v.plans.every((p) => p.sources.every((s) => typeof s.source === 'string' && s.source !== '')), 'every source has one');
  const notice = view('two_banks_no_nominee', 'en', (r) => {
    r.notes.push({ kind: 'out_of_scope', text: { en: 'Lockers are not covered.', hi: null }, citations: [cite('x.1')] });
  });
  assert.deepEqual(notice.noticeSources.map((s) => s.source), ['test'], 'a notice at the top of the page too');
});

// --- Hindi -----------------------------------------------------------------------------------------------------------------

test('in Hindi every text that has Hindi is shown in it, and the page is told how many fell back to English', () => {
  const hi = view('two_banks_no_nominee', 'hi');
  assert.equal(hi.fallbackCount, 0);
  assert.match(hi.plans[0].branches[0].conditions[0].text.text, DEVANAGARI);
  assert.equal(hi.plans[0].branches[0].conditions[0].text.lang, 'hi');
  const one = view('two_banks_no_nominee', 'hi', (r) => { r.plans[0].branches[0].conditions[0].text.hi = null; });
  assert.equal(one.fallbackCount, 1);
  const c = one.plans[0].branches[0].conditions[0].text;
  assert.deepEqual([c.lang, c.fallback], ['en', true]);
  assert.equal(view('two_banks_no_nominee', 'en').fallbackCount, 0);
});

test('a hostile string comes through as the plain text it is: the view neither escapes nor builds markup', () => {
  const evil = '<img src=x onerror=alert(1)> & "quotes"';
  const v = view('nominee_icici', 'en', (r) => { r.plans[0].branches[0].conditions[0].text.en = evil; });
  assert.equal(v.plans[0].branches[0].conditions[0].text.text, evil);
});

// --- the page-watch line (app/watch.py says it, GET /api/freshness carries it) ------------------------------------------------

const WATCH = {
  sbi: { state: 'ok', date: '2026-12-02', since: '2026-12-01' },
  hdfc: { state: 'changed', date: '2026-12-05' },
};

test('a bank whose pages were checked and never changed gets the line with the last check and the first look', () => {
  assert.deepEqual(freshView(WATCH, 'sbi', 'en'), { kind: 'ok', key: 'fresh.ok', vars: { date: '2 Dec 2026', since: '1 Dec 2026' } });
});

test('a bank whose page changed gets the line with the day of the change, however old the check is', () => {
  assert.deepEqual(freshView(WATCH, 'hdfc', 'en'), { kind: 'changed', key: 'fresh.changed', vars: { date: '5 Dec 2026' } });
});

test('the dates of the line are written for the reader, in Hindi too, with plain digits', () => {
  const v = freshView(WATCH, 'sbi', 'hi');
  assert.equal(v.key, 'fresh.ok');
  for (const d of [v.vars.date, v.vars.since]) {
    assert.match(d, /^[\x20-\x7eऀ-ॿ]+$/, 'Hindi text with ASCII digits only');
    assert.match(d, DEVANAGARI);
    assert.match(d, /2026/);
  }
});

test('a bank the watch says nothing about, or no answer at all, gets no line', () => {
  assert.equal(freshView(WATCH, 'icici', 'en'), null);
  for (const none of [null, undefined, {}, [], 'ok', 7, true]) assert.equal(freshView(none, 'sbi', 'en'), null, String(none));
  // a name every object has is not a bank
  for (const bank of ['constructor', 'toString', '__proto__', 'hasOwnProperty']) assert.equal(freshView({}, bank, 'en'), null, bank);
});

test('a claim the page cannot read as it is gets no line: nothing odd reaches the screen', () => {
  const bad = [
    null, 'ok', 7, [], {},
    { state: 'fine', date: '2026-12-02', since: '2026-12-01' },                // a state the page does not know
    { state: 'ok', date: '2026-12-02' },                                      // no first look
    { state: 'ok', since: '2026-12-01' },                                     // no last check
    { state: 'ok', date: 20261202, since: '2026-12-01' },                     // not text
    { state: 'ok', date: '2026-12-02', since: null },
    { state: 'ok', date: 'soon', since: '2026-12-01' },                       // not a date
    { state: 'ok', date: '2026-13-45', since: '2026-12-01' },
    { state: 'ok', date: '2026-12', since: '2026-12-01' },                    // a month is not a day
    { state: 'ok', date: '2026-12-02T06:00:00Z', since: '2026-12-01' },
    { state: 'ok', date: '<img src=x onerror=alert(1)>', since: '2026-12-01' },
    { state: 'changed' },
    { state: 'changed', date: '' },
    { state: 'changed', date: '2026-02-30' },
  ];
  for (const claim of bad) assert.equal(freshView({ sbi: claim }, 'sbi', 'en'), null, JSON.stringify(claim));
});

test('nothing but the state and the dates is carried: a field the server never sends is not copied', () => {
  const claim = { state: 'changed', date: '2026-12-05', summary: 'the page now says <b>this</b>', url: 'https://example.invalid/', id: 'monitor_x' };
  assert.deepEqual(freshView({ sbi: claim }, 'sbi', 'en'), { kind: 'changed', key: 'fresh.changed', vars: { date: '5 Dec 2026' } });
});

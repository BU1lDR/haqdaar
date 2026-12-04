import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import { diffResults } from '../../../static/extras/whatif/diff.js';

const NAMES = ['two_banks_no_nominee', 'nominee_icici', 'icici_term_deposit_on_threshold'];
const load = (name) =>
  JSON.parse(readFileSync(new URL(`../../../contract/fixtures/${name}.result.json`, import.meta.url), 'utf8'));

// small hand-made results: the contract's shapes with only the fields the diff reads

const doc = (key) => ({ key, name: key, form: null, citations: [] });
const item = (need, ...keys) => ({ need, docs: keys.map(doc) });
const branch = (route, checklist = [], alternatives = []) => ({
  route, conditions: [], checklist, alternatives, notes: [], citations: [],
});
const plan = (account_id, branches, bank = 'sbi', kind = 'savings') => ({
  account_id, bank, kind, threshold: null, branches, notes: [],
});
const result = (...plans) => ({ contract_version: '2', corpus_retrieved: '2026-01-01', plans, notes: [] });

// nothing changed

test('a result compared with itself has no changed accounts', () => {
  for (const name of NAMES) {
    assert.deepEqual(diffResults(load(name), load(name)), { ok: true, accounts: [] }, name);
  }
});

// accounts that come or go

test('accounts only in the new result are added and accounts only in the old one are removed', () => {
  const diff = diffResults(load('two_banks_no_nominee'), load('nominee_icici'));
  assert.equal(diff.ok, true);
  assert.deepEqual(
    diff.accounts.map((a) => [a.account_id, a.state]),
    [['icici-savings', 'added'], ['sbi-savings', 'removed'], ['hdfc-savings', 'removed']],
  );
});

test('an added account lists all its routes and documents, a removed one lists its own', () => {
  const only = result(
    plan('a1', [
      branch('nominee_or_survivor', [item('required', 'claim_form', 'death_proof')]),
      branch('legal_heir_up_to_limit', [item('required', 'claim_form')], [[item('required', 'indemnity_bond')]]),
    ]),
  );
  const routes = ['nominee_or_survivor', 'legal_heir_up_to_limit'];
  const docs = [
    { key: 'claim_form', needs: ['required'] },
    { key: 'death_proof', needs: ['required'] },
    { key: 'indemnity_bond', needs: ['required'] },
  ];
  assert.deepEqual(diffResults(result(), only).accounts, [{
    account_id: 'a1', bank: 'sbi', kind: 'savings', state: 'added',
    routes: { added: routes, removed: [] }, docs: { added: docs, removed: [] },
  }]);
  assert.deepEqual(diffResults(only, result()).accounts, [{
    account_id: 'a1', bank: 'sbi', kind: 'savings', state: 'removed',
    routes: { added: [], removed: routes }, docs: { added: [], removed: docs },
  }]);
});

// an account that stays

const TWO_ROUTES = result(plan('a1', [
  branch('legal_heir_up_to_limit', [item('required', 'claim_form')]),
  branch('legal_heir_above_limit', [item('required', 'claim_form', 'succession_certificate')]),
]));
const ONE_ROUTE = result(plan('a1', [branch('legal_heir_up_to_limit', [item('required', 'claim_form')])]));

test('a kept account that loses a route lists the route and the documents only that route needed', () => {
  assert.deepEqual(diffResults(TWO_ROUTES, ONE_ROUTE).accounts, [{
    account_id: 'a1', bank: 'sbi', kind: 'savings', state: 'kept',
    routes: { added: [], removed: ['legal_heir_above_limit'] },
    docs: { added: [], removed: [{ key: 'succession_certificate', needs: ['required'] }] },
  }]);
});

test('a kept account that gains a route lists the route and the documents only that route needs', () => {
  assert.deepEqual(diffResults(ONE_ROUTE, TWO_ROUTES).accounts, [{
    account_id: 'a1', bank: 'sbi', kind: 'savings', state: 'kept',
    routes: { added: ['legal_heir_above_limit'], removed: [] },
    docs: { added: [{ key: 'succession_certificate', needs: ['required'] }], removed: [] },
  }]);
});

test('a kept account with the same routes but another document lists just the document', () => {
  const route = (...keys) => result(plan('a1', [branch('legal_heir_up_to_limit', [item('required', ...keys)])]));
  assert.deepEqual(diffResults(route('claim_form'), route('claim_form', 'probate')).accounts, [{
    account_id: 'a1', bank: 'sbi', kind: 'savings', state: 'kept',
    routes: { added: [], removed: [] },
    docs: { added: [{ key: 'probate', needs: ['required'] }], removed: [] },
  }]);
  assert.deepEqual(diffResults(route('claim_form', 'probate'), route('claim_form')).accounts, [{
    account_id: 'a1', bank: 'sbi', kind: 'savings', state: 'kept',
    routes: { added: [], removed: [] },
    docs: { added: [], removed: [{ key: 'probate', needs: ['required'] }] },
  }]);
});

test('a kept account that gains or loses a route whose documents are all listed already still reports the route', () => {
  const same = result(plan('a1', [
    branch('legal_heir_up_to_limit', [item('required', 'claim_form')]),
    branch('legal_heir_above_limit', [item('required', 'claim_form')]),
  ]));
  const kept = (added, removed) => [{
    account_id: 'a1', bank: 'sbi', kind: 'savings', state: 'kept',
    routes: { added, removed }, docs: { added: [], removed: [] },
  }];
  assert.deepEqual(diffResults(ONE_ROUTE, same).accounts, kept(['legal_heir_above_limit'], []));
  assert.deepEqual(diffResults(same, ONE_ROUTE).accounts, kept([], ['legal_heir_above_limit']));
});

test('a document whose need changes but whose key stays is not reported', () => {
  const listed = (need) => result(plan('a1', [branch('legal_heir_up_to_limit', [item(need, 'will_copy')])]));
  assert.deepEqual(diffResults(listed('if_applicable'), listed('required')), { ok: true, accounts: [] });
});

test('a document that only moves between the routes of one account is not reported', () => {
  const before = result(plan('a1', [
    branch('legal_heir_up_to_limit', [item('required', 'claim_form')]),
    branch('legal_heir_above_limit', [item('required', 'death_proof')]),
  ]));
  const after = result(plan('a1', [
    branch('legal_heir_up_to_limit', [item('required', 'death_proof')]),
    branch('legal_heir_above_limit', [item('required', 'claim_form')]),
  ]));
  assert.deepEqual(diffResults(before, after), { ok: true, accounts: [] });
});

test('accounts come in the new result’s order, then the removed ones in the old order', () => {
  const a = (id, ...keys) => plan(id, [branch('legal_heir_up_to_limit', [item('required', ...keys)])]);
  const before = result(a('a1', 'claim_form'), a('a2', 'claim_form'), a('a3', 'claim_form'));
  const after = result(a('a4', 'claim_form'), a('a3', 'claim_form'), a('a1', 'claim_form', 'death_proof'));
  assert.deepEqual(
    diffResults(before, after).accounts.map((x) => [x.account_id, x.state]),
    [['a4', 'added'], ['a1', 'kept'], ['a2', 'removed']],
  );
});

// what a document is listed under

test('a document listed under several needs shows each need once, in order of first appearance', () => {
  const listed = result(plan('a1', [
    branch(
      'legal_heir_up_to_limit',
      [item('if_applicable', 'indemnity_bond')],
      [[item('required', 'indemnity_bond')], [item('required', 'indemnity_bond'), item('bank_may_ask', 'indemnity_bond')]],
    ),
  ]));
  assert.deepEqual(diffResults(result(), listed).accounts[0].docs.added, [
    { key: 'indemnity_bond', needs: ['if_applicable', 'required', 'bank_may_ask'] },
  ]);
});

test('a document under an item with no need is listed with no needs', () => {
  const bare = result(plan('a1', [branch('legal_heir_up_to_limit', [{ docs: [doc('claim_form')] }])]));
  assert.deepEqual(diffResults(result(), bare).accounts[0].docs.added, [{ key: 'claim_form', needs: [] }]);
});

// bad input

test('anything that is not a result gives ok false and no accounts, and never throws', () => {
  for (const bad of [null, undefined, 7, 'x', [], {}, { plans: 'x' }, { plans: null }]) {
    assert.deepEqual(diffResults(bad, result()), { ok: false, accounts: [] });
    assert.deepEqual(diffResults(result(), bad), { ok: false, accounts: [] });
  }
});

test('malformed plans, branches, items and documents are skipped without throwing', () => {
  const junk = result(
    null, 7, 'x', {},
    { account_id: 'a1', branches: 'x' },
    { account_id: 'a2', branches: [null, { route: 7, checklist: [null, { docs: 'x' }, { docs: [null, { key: 3 }] }], alternatives: ['x', [null]] }] },
  );
  assert.deepEqual(diffResults(junk, junk), { ok: true, accounts: [] });
  assert.deepEqual(diffResults(result(), junk).accounts, [
    { account_id: 'a1', bank: '', kind: '', state: 'added', routes: { added: [], removed: [] }, docs: { added: [], removed: [] } },
    { account_id: 'a2', bank: '', kind: '', state: 'added', routes: { added: [], removed: [] }, docs: { added: [], removed: [] } },
  ]);
});

test('the inputs are not changed', () => {
  const freeze = (x) => (x && typeof x === 'object' ? Object.values(Object.freeze(x)).forEach(freeze) : x);
  freeze(TWO_ROUTES);
  freeze(ONE_ROUTE);
  assert.doesNotThrow(() => diffResults(TWO_ROUTES, ONE_ROUTE));
  assert.doesNotThrow(() => diffResults(ONE_ROUTE, TWO_ROUTES));
});

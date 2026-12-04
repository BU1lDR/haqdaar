// The picture questions as plain data (static/flow.js): the card's questions as a list of screens, one question each, worked out from the answers so far.
// No browser needed: the answers go in, the next screens come out.
import { test } from 'node:test';
import assert from 'node:assert/strict';

import { ACCOUNT_FIELDS, CASE_FIELDS, MAX_ACCOUNTS, SAMPLE, blankValues, buildDraft, draftToValues } from '../static/card.js';
import { answer, revive, screens } from '../static/flow.js';
import { answerFrom } from './flow-walk.mjs';

const ids = (values) => screens(values).map((s) => s.id);
const screenFor = (values, id) => screens(values).find((s) => s.id === id);
const clone = (x) => structuredClone(x);
const joint = () => { const v = blankValues(); v.accounts[0].holders = 'joint'; return v; };

test('the screens ask what the card asks: every account question once for each account, the amount, and every question about the claim once', () => {
  const v = joint();
  v.will = 'yes';
  const later = ['will', 'will_probated', 'dispute']; // not asked of a joint account: nothing in its plan uses them
  const want = [
    ...ACCOUNT_FIELDS.map((f) => `/accounts/0/${f.key}`), '/accounts/0/balance', '/accounts/0/another',
    ...CASE_FIELDS.filter((f) => !later.includes(f.key)).map((f) => `/${f.key}`),
  ];
  assert.deepEqual(ids(v).sort(), want.sort());
  assert.equal(new Set(ids(v)).size, ids(v).length, 'no screen twice');
  const one = blankValues();
  one.will = 'yes';
  assert.deepEqual(ids(one).filter((id) => !id.startsWith('/accounts/')).sort(), CASE_FIELDS.map((f) => `/${f.key}`).sort(), 'one name: every question about the claim');
});

test('the bank comes first, and the questions about the claim come after the accounts', () => {
  const list = ids(blankValues());
  assert.equal(list[0], '/accounts/0/bank');
  assert.ok(list.indexOf('/accounts/0/another') < list.indexOf('/claimant_role'));
});

test('a question that depends on an answer comes right after it, and only while that answer calls for it', () => {
  const plain = ids(blankValues());
  for (const id of ['/accounts/0/survivorship', '/accounts/0/other_holder_alive', '/will_probated']) assert.ok(!plain.includes(id), `${id} before it is called for`);

  const v = joint();
  const list = ids(v);
  assert.deepEqual(list.slice(list.indexOf('/accounts/0/holders'), list.indexOf('/accounts/0/holders') + 4),
    ['/accounts/0/holders', '/accounts/0/nominee', '/accounts/0/survivorship', '/accounts/0/other_holder_alive']);
  const w = blankValues();
  w.will = 'yes';
  assert.equal(ids(w)[ids(w).indexOf('/will') + 1], '/will_probated');
});

test('the questions about a will and a dispute are left out while no account could use them, and come back the moment one could', () => {
  const claim = (...accounts) => { const v = blankValues(); v.accounts = accounts.map((a) => ({ ...blankValues().accounts[0], ...a })); v.will = 'yes'; return ids(v).filter((id) => /^\/(will|will_probated|dispute)$/.test(id)); };
  assert.deepEqual(claim({ holders: 'single', nominee: 'no' }), ['/will', '/will_probated', '/dispute']);
  assert.deepEqual(claim({ holders: 'joint', nominee: 'no' }), []);
  assert.deepEqual(claim({ holders: 'single', nominee: 'yes' }), []);
  assert.deepEqual(claim({ holders: 'joint' }, { holders: 'single', nominee: 'yes' }), []);
  assert.deepEqual(claim({ holders: 'joint' }, { holders: 'single', nominee: 'unknown' }), ['/will', '/will_probated', '/dispute']);
  const v = joint();
  assert.ok(ids(v).includes('/claimant_role') && ids(v).includes('/restraining_order'), 'who is claiming and a court order are always asked');
  assert.ok(!ids(v).includes('/will'), 'a joint account asks nothing about a will');
  // the person goes back and says it is in one name: the questions are there again, in their place after the account
  const back = answer(v, screenFor(v, '/accounts/0/holders'), 'single');
  assert.deepEqual(ids(back).filter((id) => /^\/(claimant_role|will|dispute|restraining_order)$/.test(id)), ['/claimant_role', '/will', '/dispute', '/restraining_order']);
});

test('each account gets its own questions, in order, and after each one the question whether there is another', () => {
  const v = blankValues();
  v.accounts.push(blankValues().accounts[0]);
  const list = ids(v);
  const one = [...ACCOUNT_FIELDS.filter((f) => !f.when).map((f) => f.key), 'balance', 'another'];
  assert.deepEqual(list.slice(0, one.length * 2), [0, 1].flatMap((i) => one.map((k) => `/accounts/${i}/${k}`)));
});

test('there is no question about another account once the card is full', () => {
  const v = blankValues();
  while (v.accounts.length < MAX_ACCOUNTS) v.accounts.push(blankValues().accounts[0]);
  const list = ids(v);
  assert.ok(!list.includes(`/accounts/${MAX_ACCOUNTS - 1}/another`));
  assert.ok(list.includes(`/accounts/${MAX_ACCOUNTS - 2}/another`));
  assert.equal(answer(v, { kind: 'another', account: MAX_ACCOUNTS - 1 }, true).accounts.length, MAX_ACCOUNTS, 'and saying yes anyway adds nothing');
});

test('an answer sets one place and leaves the rest, and the values it was given stay as they were', () => {
  const v = blankValues();
  const before = clone(v);
  const next = answer(v, screenFor(v, '/accounts/0/bank'), 'hdfc');
  assert.deepEqual(v, before);
  assert.equal(next.accounts[0].bank, 'hdfc');
  assert.deepEqual({ ...next, accounts: [{ ...next.accounts[0], bank: '' }] }, v, 'nothing else changed');

  const claim = answer(v, screenFor(v, '/will'), 'no');
  assert.equal(claim.will, 'no');
  assert.deepEqual({ ...claim, will: 'unknown' }, v);

  const ticked = answer(v, screenFor(v, '/out_of_scope'), ['loan', 'locker']);
  assert.deepEqual(ticked.out_of_scope, ['loan', 'locker']);
  assert.deepEqual(v.out_of_scope, [], 'a list is copied, not kept');
});

test('"not sure" puts back what a new card has: unknown for a question, nothing chosen for a bank or a kind, nothing ticked for a list, empty boxes for the amount', () => {
  const v = blankValues();
  const filled = answer(answer(answer(answer(v, screenFor(v, '/accounts/0/bank'), 'sbi'), screenFor(v, '/accounts/0/nominee'), 'yes'),
    screenFor(v, '/out_of_scope'), ['loan']), screenFor(v, '/accounts/0/balance'), { low: '100', high: '200' });
  assert.deepEqual([filled.accounts[0].bank, filled.accounts[0].nominee, filled.out_of_scope, filled.accounts[0].low, filled.accounts[0].high],
    ['sbi', 'yes', ['loan'], '100', '200']);
  let back = filled;
  for (const id of ['/accounts/0/bank', '/accounts/0/nominee', '/out_of_scope', '/accounts/0/balance']) back = answer(back, screenFor(back, id), null);
  assert.deepEqual(back, v);
});

test('the amount is the two boxes of the card, left as typed', () => {
  const v = blankValues();
  const next = answer(v, screenFor(v, '/accounts/0/balance'), { low: '1,50,000', high: '' });
  assert.deepEqual([next.accounts[0].low, next.accounts[0].high], ['1,50,000', '']);
  assert.deepEqual(buildDraft(next).draft.accounts[0].balance, { low: 150000, high: null });
});

test('yes to another account adds one blank account, once; no drops any accounts after this one', () => {
  const v = blankValues();
  const s = screenFor(v, '/accounts/0/another');
  const two = answer(v, s, true);
  assert.equal(two.accounts.length, 2);
  assert.deepEqual(two.accounts[1], blankValues().accounts[0]);
  assert.equal(answer(two, s, true).accounts.length, 2, 'asked again after going back, it does not add a third');

  const three = answer(two, screenFor(two, '/accounts/1/another'), true);
  assert.equal(three.accounts.length, 3);
  const cut = answer(three, screenFor(three, '/accounts/0/another'), false);
  assert.equal(cut.accounts.length, 1, 'no after going back removes the accounts that came after');
  assert.ok(!ids(cut).includes('/accounts/1/bank'));
});

test('changing an earlier answer so that a later question no longer applies takes that question out, and what was answered there is not sent', () => {
  let v = answer(joint(), screenFor(joint(), '/accounts/0/survivorship'), 'yes');
  assert.equal(buildDraft(v).draft.accounts[0].survivorship, 'yes');
  v = answer(v, screenFor(v, '/accounts/0/holders'), 'single');
  assert.ok(!ids(v).includes('/accounts/0/survivorship'));
  assert.equal(buildDraft(v).draft.accounts[0].survivorship, 'unknown');
});

test('going through every screen with the example\'s answers makes the example\'s card', () => {
  const want = draftToValues(SAMPLE.draft);
  let v = blankValues();
  let walked = 0;
  for (let i = 0; i < screens(v).length; i++) {
    const s = screens(v)[i];
    v = answer(v, s, answerFrom(want, s));
    walked += 1;
  }
  assert.deepEqual(v, want);
  assert.equal(walked, screens(v).length, 'and the list ends where the walk does');
});

// --- what a tab keeps of the questions (static/keep.js): revived from what was kept, cleaned as it is read ----------------------------------------------------------

const kept = (over = {}) => ({ values: draftToValues(SAMPLE.draft), at: '/will', answered: { '/accounts/0/bank': true, '/will': true }, typed: null, ...over });

test('revive gives back questions as they were kept: the answers, the question the reader was on, the ones answered, and what was typed in the amount', () => {
  assert.deepEqual(revive(clone(kept())), kept());
  const onAmount = kept({ at: '/accounts/0/balance', typed: { low: '15,00,000', high: '' } });
  assert.deepEqual(revive(clone(onAmount)), onAmount);
});

test('revive puts the reader on the last question when theirs is no longer one, and keeps no mark for a question that is not asked', () => {
  const list = screens(kept().values);
  const back = revive(clone(kept({ at: '/accounts/9/bank', answered: { '/will': true, '/accounts/9/bank': true, '/nope': true, '/dispute': 'yes' } })));
  assert.equal(back.at, list[list.length - 1].id);
  assert.deepEqual(back.answered, { '/will': true }, 'only a mark that is true, on a question that is asked');
});

test('revive keeps what was typed in the amount only on the amount\'s own question, and only as digits and commas', () => {
  const typed = { low: 'about 5', high: '1,00,000' };
  assert.deepEqual(revive(clone(kept({ at: '/accounts/0/balance', typed }))).typed, { low: '', high: '1,00,000' });
  assert.equal(revive(clone(kept({ at: '/will', typed }))).typed, null, 'not on the amount');
  assert.equal(revive(clone(kept({ at: '/accounts/0/balance', typed: 'x' }))).typed, null, 'not two boxes');
  assert.equal(revive(clone(kept({ at: '/accounts/9/balance', typed }))).typed, null, 'the question is gone, so is what was typed in it');
});

test('revive gives nothing for what is not questions', () => {
  for (const bad of [null, undefined, 3, 'x', [], {}, { values: 1 }, { values: { accounts: [] } }]) assert.equal(revive(bad), null, JSON.stringify(bad) ?? 'undefined');
});

test('revive cleans the answers as the card does: only what the card can hold comes back', () => {
  const dirty = kept();
  dirty.values.will = 'a story';
  dirty.values.accounts[0].low = 'many';
  const back = revive(clone(dirty));
  assert.equal(back.values.will, 'unknown');
  assert.equal(back.values.accounts[0].low, '');
});

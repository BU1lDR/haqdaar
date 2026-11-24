import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import { init, step, view, FIELDS, ACCOUNT_FIELDS } from '../../../static/extras/whatif/controller.js';
import { diffResults } from '../../../static/extras/whatif/diff.js';

const read = (name, kind) =>
  JSON.parse(readFileSync(new URL(`../../../contract/fixtures/${name}.${kind}.json`, import.meta.url), 'utf8'));
const CASE = read('two_banks_no_nominee', 'case');
const RESULT = read('two_banks_no_nominee', 'result');
const OTHER_CASE = read('nominee_icici', 'case');
const OTHER_RESULT = read('nominee_icici', 'result');
const THIRD_RESULT = read('icici_term_deposit_on_threshold', 'result');

// the same value with every object's fields in the opposite order
const backwards = (x) =>
  Array.isArray(x)
    ? x.map(backwards)
    : x && typeof x === 'object'
      ? Object.fromEntries(Object.entries(x).reverse().map(([k, v]) => [k, backwards(v)]))
      : x;

// feed inputs one after another; keep every effect asked for along the way
const run = (state, ...inputs) =>
  inputs.reduce(
    (acc, input) => {
      const next = step(acc.state, input);
      return { state: next.state, effects: [...acc.effects, ...next.effects] };
    },
    { state, effects: [] },
  );
const host = (c, r) => [{ type: 'case', case: c }, { type: 'result', result: r }, { type: 'flush' }];
const start = () => run(init(), ...host(CASE, RESULT)).state;
const toggle = (field, value, account) => ({ type: 'toggle', field, value, ...(account ? { account } : {}) });
const withField = (c, field, value) => ({ ...c, [field]: value });
const requests = (effects) => effects.filter((e) => e.type === 'request');

// before the host has given anything

test('a new controller has nothing to show', () => {
  assert.deepEqual(view(init()), { ready: false, draft: null, active: false, diff: null, waiting: false, failed: false });
});

// what the host gives

test('a case and a result given in one tick become the answers the toggles show', () => {
  const { state, effects } = run(init(), ...host(CASE, RESULT));
  const v = view(state);
  assert.equal(v.ready, true);
  assert.deepEqual(v.draft, CASE);
  assert.equal(v.active, false);
  assert.equal(v.diff, null);
  assert.deepEqual(effects, []);
});

test('a case given without a result is not shown until its result arrives', () => {
  const waiting = run(init(), { type: 'case', case: CASE }, { type: 'flush' });
  assert.equal(view(waiting.state).ready, false);
  const settled = run(waiting.state, { type: 'result', result: RESULT }, { type: 'flush' });
  assert.deepEqual(view(settled.state).draft, CASE);
});

test('a result given alone pairs with the case the panel already has and is what later answers are compared with', () => {
  const { state } = run(start(), { type: 'result', result: OTHER_RESULT }, { type: 'flush' });
  assert.deepEqual(view(state).draft, CASE);
  assert.equal(view(state).active, false);
  const asked = run(state, toggle('will', 'yes'), ...host(withField(CASE, 'will', 'yes'), THIRD_RESULT)).state;
  assert.deepEqual(view(asked).diff, diffResults(OTHER_RESULT, THIRD_RESULT));
  assert.notDeepEqual(diffResults(OTHER_RESULT, THIRD_RESULT), diffResults(RESULT, THIRD_RESULT));
});

test('a result given alone while a what-if is on show changes nothing, since it cannot be told which answers it belongs to', () => {
  const shown = run(start(), toggle('will', 'yes'), ...host(withField(CASE, 'will', 'yes'), OTHER_RESULT)).state;
  const { state, effects } = run(shown, { type: 'result', result: THIRD_RESULT }, { type: 'flush' });
  assert.deepEqual(effects, []);
  assert.deepEqual(view(state), view(shown));
  assert.equal(view(state).active, true);
});

test('a result given before any case waits for the case', () => {
  const early = run(init(), { type: 'result', result: RESULT }, { type: 'flush' });
  assert.equal(view(early.state).ready, false);
  const settled = run(early.state, { type: 'case', case: CASE }, { type: 'flush' });
  assert.equal(view(settled.state).ready, true);
});

test('the host may set the result before the case in the same tick', () => {
  const { state } = run(init(), { type: 'result', result: RESULT }, { type: 'case', case: CASE }, { type: 'flush' });
  assert.equal(view(state).ready, true);
  assert.deepEqual(view(state).draft, CASE);
});

test('nothing is settled until the flush', () => {
  const { state } = run(init(), { type: 'case', case: CASE }, { type: 'result', result: RESULT });
  assert.equal(view(state).ready, false);
});

test('a flush with nothing new given changes nothing', () => {
  const waiting = run(start(), toggle('will', 'yes')).state;
  const { state, effects } = run(waiting, { type: 'flush' }, { type: 'flush' });
  assert.deepEqual(state, waiting);
  assert.deepEqual(effects, []);
});

// asking for a change

test('flipping a toggle asks the host for the changed case and waits for the answer', () => {
  const { state, effects } = run(start(), toggle('will', 'yes'));
  assert.deepEqual(effects, [{ type: 'request', case: withField(CASE, 'will', 'yes') }, { type: 'wait', token: 1 }]);
  const v = view(state);
  assert.equal(v.draft.will, 'yes');
  assert.equal(v.waiting, true);
  assert.equal(v.active, false);
  assert.notEqual(effects[0].case, v.draft);
});

test('an account toggle changes only that account', () => {
  const asked = requests(run(start(), toggle('nominee', 'yes', 'hdfc-savings')).effects)[0].case;
  assert.equal(asked.accounts[1].nominee, 'yes');
  assert.deepEqual(asked.accounts[0], CASE.accounts[0]);
  assert.deepEqual({ ...asked, accounts: CASE.accounts }, CASE);
});

test('a toggle that leaves the value as it is asks for nothing', () => {
  const before = start();
  const { state, effects } = run(before, toggle('will', 'no'), toggle('holders', 'single', 'sbi-savings'));
  assert.deepEqual(effects, []);
  assert.deepEqual(view(state), view(before));
});

test('a toggle for a field, value or account the panel does not offer asks for nothing', () => {
  const before = start();
  for (const bad of [
    toggle('nope', 'yes'),
    toggle('will', 'maybe'),
    toggle('will', 'yes', 'sbi-savings'),
    toggle('nominee', 'yes'),
    toggle('nominee', 'yes', 'missing'),
    toggle('balance', 'yes', 'sbi-savings'),
    toggle('__proto__', 'yes'),
    { type: 'toggle' },
  ]) {
    const { state, effects } = run(before, bad);
    assert.deepEqual(effects, [], JSON.stringify(bad));
    assert.deepEqual(view(state), view(before), JSON.stringify(bad));
  }
});

test('a toggle before the host has given anything asks for nothing', () => {
  const { state, effects } = run(init(), toggle('will', 'yes'), toggle('nominee', 'yes', 'sbi-savings'));
  assert.deepEqual(effects, []);
  assert.equal(view(state).ready, false);
});

test('a second toggle while waiting asks again with both changes and waits for the newer request', () => {
  const first = withField(CASE, 'will', 'yes');
  const both = withField(first, 'dispute', 'yes');
  const { state, effects } = run(start(), toggle('will', 'yes'), toggle('dispute', 'yes'));
  assert.deepEqual(requests(effects).map((e) => e.case), [first, both]);
  assert.deepEqual(effects.filter((e) => e.type === 'wait').map((e) => e.token), [1, 2]);
  assert.deepEqual(view(state).draft, both);
});

// answers the host left out

const bare = () => ({ accounts: [{ id: 'a1', bank: 'sbi', kind: 'savings' }] });

test('answers the host left out show as unknown, in the case and in each account', () => {
  const draft = view(run(init(), ...host(bare(), RESULT)).state).draft;
  for (const field of Object.keys(FIELDS)) assert.equal(draft[field], 'unknown', field);
  for (const field of Object.keys(ACCOUNT_FIELDS)) assert.equal(draft.accounts[0][field], 'unknown', field);
  assert.deepEqual(
    { id: draft.accounts[0].id, bank: draft.accounts[0].bank, kind: draft.accounts[0].kind },
    { id: 'a1', bank: 'sbi', kind: 'savings' },
  );
});

test('flipping an answer the host left out to unknown asks for nothing', () => {
  const state = run(init(), ...host(bare(), RESULT)).state;
  assert.deepEqual(run(state, toggle('will', 'unknown'), toggle('nominee', 'unknown', 'a1')).effects, []);
});

test('flipping an answer to anything else asks for the case with the left-out answers filled in', () => {
  const state = run(init(), ...host(bare(), RESULT)).state;
  const asked = requests(run(state, toggle('will', 'yes')).effects)[0].case;
  assert.equal(asked.will, 'yes');
  assert.equal(asked.dispute, 'unknown');
  assert.equal(asked.accounts[0].nominee, 'unknown');
});

// answers to a request

test('the answer to a request is shown against the answers the person started with', () => {
  const asked = withField(CASE, 'will', 'yes');
  const { state, effects } = run(start(), toggle('will', 'yes'), ...host(asked, OTHER_RESULT));
  const v = view(state);
  assert.equal(v.active, true);
  assert.equal(v.waiting, false);
  assert.deepEqual(v.draft, asked);
  assert.equal(v.diff.ok, true);
  assert.notDeepEqual(v.diff.accounts, []);
  assert.deepEqual(v.diff, diffResults(RESULT, OTHER_RESULT));
  assert.equal(requests(effects).length, 1);
});

test('an answer whose case has its fields in another order is still the answer', () => {
  const asked = withField(CASE, 'will', 'yes');
  const { state } = run(start(), toggle('will', 'yes'), ...host(backwards(asked), OTHER_RESULT));
  assert.equal(view(state).active, true);
  assert.equal(view(state).waiting, false);
});

test('a case that answers no request becomes the new answers the person started with', () => {
  const { state } = run(start(), toggle('will', 'yes'), ...host(OTHER_CASE, OTHER_RESULT));
  const v = view(state);
  assert.deepEqual(v.draft, OTHER_CASE);
  assert.equal(v.active, false);
  assert.equal(v.waiting, false);
  assert.equal(v.diff, null);
  assert.deepEqual(requests(run(state, toggle('will', 'yes')).effects)[0].case, withField(OTHER_CASE, 'will', 'yes'));
});

test('a case that answers no request keeps the request count going, so an old timer cannot end a new request', () => {
  const started = run(start(), toggle('will', 'yes'), ...host(OTHER_CASE, OTHER_RESULT)).state;
  const again = run(started, toggle('will', 'yes'));
  assert.deepEqual(again.effects, [{ type: 'request', case: withField(OTHER_CASE, 'will', 'yes') }, { type: 'wait', token: 2 }]);
  const late = run(again.state, timeout(1)).state;
  assert.equal(view(late).failed, false);
  assert.equal(view(late).waiting, true);
});

test('a case that answers no request clears an earlier failure', () => {
  const failed = run(start(), toggle('will', 'yes'), timeout(1)).state;
  assert.equal(view(failed).failed, 'timeout');
  assert.equal(view(run(failed, ...host(OTHER_CASE, OTHER_RESULT)).state).failed, false);
});

test('a case equal to one asked about earlier, given after the host started over, is the new starting answers', () => {
  const { state } = run(start(), toggle('will', 'yes'), ...host(OTHER_CASE, OTHER_RESULT), ...host(withField(CASE, 'will', 'yes'), THIRD_RESULT));
  assert.deepEqual(view(state).draft, withField(CASE, 'will', 'yes'));
  assert.equal(view(state).active, false);
  assert.equal(view(state).diff, null);
});

test('every answer is compared with the answers the person started with, not with the one before', () => {
  const first = withField(CASE, 'will', 'yes');
  const second = withField(first, 'dispute', 'yes');
  const { state } = run(
    start(), toggle('will', 'yes'), ...host(first, OTHER_RESULT), toggle('dispute', 'yes'), ...host(second, THIRD_RESULT),
  );
  assert.deepEqual(view(state).diff, diffResults(RESULT, THIRD_RESULT));
  assert.notDeepEqual(diffResults(RESULT, THIRD_RESULT), diffResults(OTHER_RESULT, THIRD_RESULT));
});

test('flipping back to the starting answers and getting that answer is no what-if', () => {
  const { state } = run(
    start(), toggle('will', 'yes'), ...host(withField(CASE, 'will', 'yes'), OTHER_RESULT), toggle('will', 'no'), ...host(CASE, RESULT),
  );
  const v = view(state);
  assert.equal(v.active, false);
  assert.equal(v.diff, null);
  assert.equal(v.waiting, false);
});

test('the answer to an older request is ignored while a newer one waits', () => {
  const first = withField(CASE, 'will', 'yes');
  const second = withField(first, 'dispute', 'yes');
  const early = run(start(), toggle('will', 'yes'), toggle('dispute', 'yes'), ...host(first, OTHER_RESULT)).state;
  assert.equal(view(early).waiting, true);
  assert.equal(view(early).active, false);
  assert.deepEqual(view(early).draft, second);
  const done = view(run(early, ...host(second, THIRD_RESULT)).state);
  assert.equal(done.waiting, false);
  assert.deepEqual(done.diff, diffResults(RESULT, THIRD_RESULT));
});

test('an answer given a second time changes nothing', () => {
  const asked = withField(CASE, 'will', 'yes');
  const answered = run(start(), toggle('will', 'yes'), ...host(asked, OTHER_RESULT)).state;
  const again = run(answered, ...host(asked, THIRD_RESULT)).state;
  assert.deepEqual(view(again), view(answered));
});

// requests that fail

const FIRST = withField(CASE, 'will', 'yes');
const SECOND = withField(FIRST, 'dispute', 'yes');
const noRoute = (c) => ({ type: 'noRoute', case: c });
const timeout = (token) => ({ type: 'timeout', token });
const back = { type: 'back' };
const shownFirst = () => run(start(), toggle('will', 'yes'), ...host(FIRST, OTHER_RESULT)).state;

test('a case the host says has no route puts the answers back and says why', () => {
  const { state, effects } = run(start(), toggle('will', 'yes'), noRoute(FIRST));
  const v = view(state);
  assert.deepEqual(v.draft, CASE);
  assert.equal(v.failed, 'no_route');
  assert.equal(v.waiting, false);
  assert.equal(v.active, false);
  assert.equal(requests(effects).length, 1);
});

test('a no-route report is matched to its request whatever the order of the fields', () => {
  const { state } = run(start(), toggle('will', 'yes'), noRoute(backwards(FIRST)));
  assert.equal(view(state).failed, 'no_route');
});

test('a no-route report for an older request, a case never asked about or no case at all changes nothing', () => {
  const waiting = run(start(), toggle('will', 'yes'), toggle('dispute', 'yes')).state;
  const idle = start();
  for (const state of [waiting, idle]) {
    for (const c of [FIRST, OTHER_CASE, CASE, null, 7, {}, undefined]) {
      assert.deepEqual(view(run(state, noRoute(c)).state), view(state), String(JSON.stringify(c)));
    }
    assert.deepEqual(view(run(state, { type: 'noRoute' }).state), view(state));
  }
});

test('a failed request leaves the answer on show as it was, with its comparison', () => {
  const { state } = run(shownFirst(), toggle('dispute', 'yes'), noRoute(SECOND));
  const v = view(state);
  assert.deepEqual(v.draft, FIRST);
  assert.equal(v.active, true);
  assert.deepEqual(v.diff, diffResults(RESULT, OTHER_RESULT));
  assert.equal(v.failed, 'no_route');
});

test('a timeout for the request being waited on puts the answers back and says why', () => {
  const { state } = run(start(), toggle('will', 'yes'), timeout(1));
  const v = view(state);
  assert.deepEqual(v.draft, CASE);
  assert.equal(v.failed, 'timeout');
  assert.equal(v.waiting, false);
  assert.equal(v.active, false);
});

test('a timeout for an older request, an unknown request or one already answered changes nothing', () => {
  const waiting = run(start(), toggle('will', 'yes'), toggle('dispute', 'yes')).state;
  for (const late of [timeout(1), timeout(3), timeout('2'), { type: 'timeout' }]) {
    assert.deepEqual(view(run(waiting, late).state), view(waiting), JSON.stringify(late));
  }
  const answered = run(waiting, ...host(SECOND, THIRD_RESULT)).state;
  assert.deepEqual(view(run(answered, timeout(2)).state), view(answered));
  const idle = start();
  assert.deepEqual(view(run(idle, { type: 'timeout' }, timeout(0)).state), view(idle));
});

test('flipping a toggle or going back clears an earlier failure', () => {
  const failed = run(shownFirst(), toggle('dispute', 'yes'), timeout(2)).state;
  assert.equal(view(failed).failed, 'timeout');
  assert.equal(view(run(failed, toggle('dispute', 'yes')).state).failed, false);
  assert.equal(view(run(failed, back).state).failed, false);
});

test('an answer that comes after a failure is ignored', () => {
  for (const failure of [noRoute(FIRST), timeout(1)]) {
    const failed = run(start(), toggle('will', 'yes'), failure).state;
    const late = run(failed, ...host(FIRST, OTHER_RESULT)).state;
    assert.deepEqual(view(late), view(failed));
  }
});

// going back to the answers the person started with

test('going back asks the host for the starting answers and waits for them', () => {
  const { state, effects } = run(shownFirst(), back);
  assert.deepEqual(effects, [{ type: 'request', case: CASE }, { type: 'wait', token: 2 }]);
  const v = view(state);
  assert.deepEqual(v.draft, CASE);
  assert.equal(v.waiting, true);
  assert.equal(v.active, true);
});

test('the answer to going back ends the what-if and is an answer, not a new start', () => {
  const { state } = run(shownFirst(), back, ...host(CASE, RESULT));
  const v = view(state);
  assert.equal(v.active, false);
  assert.equal(v.diff, null);
  assert.equal(v.waiting, false);
  assert.deepEqual(v.draft, CASE);
  // an answer to the earlier request that turns up late is still ignored
  assert.deepEqual(view(run(state, ...host(FIRST, OTHER_RESULT)).state), v);
});

test('the answer to going back is no what-if even when its fields come in another order', () => {
  const { state } = run(shownFirst(), back, ...host(backwards(CASE), RESULT));
  const v = view(state);
  assert.equal(v.active, false);
  assert.equal(v.diff, null);
  assert.equal(v.waiting, false);
});

test('going back when nothing was changed asks for nothing', () => {
  const before = start();
  const { state, effects } = run(before, back);
  assert.deepEqual(effects, []);
  assert.deepEqual(view(state), view(before));
  assert.deepEqual(run(init(), back).effects, []);
});

test('going back while a request waits replaces that request', () => {
  const { state, effects } = run(start(), toggle('will', 'yes'), back);
  assert.deepEqual(requests(effects).map((e) => e.case), [FIRST, CASE]);
  assert.equal(view(state).waiting, true);
  const late = run(state, ...host(FIRST, OTHER_RESULT)).state;
  assert.equal(view(late).waiting, true);
  assert.equal(view(late).active, false);
  assert.equal(view(run(late, ...host(CASE, RESULT)).state).waiting, false);
});

// input the host should never send

const loop = () => {
  const x = {};
  x.self = x;
  return x;
};
const freeze = (x) => (x && typeof x === 'object' ? Object.values(Object.freeze(x)).forEach(freeze) : x);

test('input that is not an input changes nothing and never throws', () => {
  const before = start();
  const nonsense = { null: null, undefined: undefined, number: 7, text: 'x', yes: true, list: [], empty: {}, kind: { type: 7 }, none: { type: null }, other: { type: 'nope' } };
  for (const [label, bad] of Object.entries(nonsense)) {
    const { state, effects } = run(before, bad);
    assert.deepEqual(effects, [], label);
    assert.deepEqual(state, before, label);
  }
});

test('a case that is not a case clears the panel', () => {
  const unreadable = { accounts: [{ id: 'a1', bank: 'sbi', kind: 'savings', extra: 1n }] };
  const bad = {
    null: null, undefined: undefined, number: 7, text: 'x', list: [], empty: {}, accounts: { accounts: 'x' },
    nullAccount: { accounts: [null] }, numberAccount: { accounts: [7] }, listAccount: { accounts: [[]] }, bigint: unreadable, loop: loop(),
  };
  for (const [label, value] of Object.entries(bad)) {
    const cleared = run(start(), { type: 'case', case: value });
    assert.deepEqual(view(cleared.state), view(init()), label);
    assert.deepEqual(cleared.effects, [], label);
    assert.deepEqual(view(run(cleared.state, ...host(CASE, RESULT)).state).draft, CASE, label);
  }
});

test('a result that is not an object clears the panel', () => {
  const bad = { null: null, undefined: undefined, number: 7, text: 'x', list: [], bigint: { n: 1n }, loop: loop() };
  for (const [label, value] of Object.entries(bad)) {
    assert.deepEqual(view(run(start(), { type: 'result', result: value }).state), view(init()), label);
  }
});

test('clearing the panel in the middle of a request drops its answer and keeps the request count going', () => {
  const cleared = run(start(), toggle('will', 'yes'), { type: 'case', case: null }).state;
  assert.deepEqual(view(cleared), view(init()));
  const again = run(cleared, ...host(CASE, RESULT), toggle('will', 'yes'));
  assert.deepEqual(again.effects.filter((e) => e.type === 'wait'), [{ type: 'wait', token: 2 }]);
  const late = run(again.state, timeout(1)).state;
  assert.equal(view(late).failed, false);
  assert.equal(view(late).waiting, true);
});

test('clearing the panel also drops what was given before it in the same tick', () => {
  const { state } = run(
    init(), { type: 'result', result: RESULT }, { type: 'case', case: null }, { type: 'case', case: CASE }, { type: 'flush' },
  );
  assert.equal(view(state).ready, false);
});

test('a result with no plans is still a result and the comparison says it could not compare', () => {
  const { state } = run(start(), toggle('will', 'yes'), ...host(FIRST, {}));
  const v = view(state);
  assert.equal(v.active, true);
  assert.deepEqual(v.diff, { ok: false, accounts: [] });
});

test('a no-route report that cannot be read changes nothing and never throws', () => {
  const waiting = run(start(), toggle('will', 'yes')).state;
  for (const bad of [loop(), { n: 1n }, 1n]) {
    assert.deepEqual(view(run(waiting, noRoute(bad)).state), view(waiting));
  }
});

test('a toggle with a field, value or account of the wrong kind asks for nothing', () => {
  const before = start();
  const odd = (extra) => ({ type: 'toggle', field: 'nominee', value: 'yes', ...extra });
  for (const bad of [
    toggle({}, 'yes'), toggle('will', {}), toggle('will', null), toggle(undefined, undefined), toggle('will', ['yes']),
    odd({ account: {} }), odd({ account: null }), odd({ account: 7 }), odd({ account: ['sbi-savings'] }),
  ]) {
    const { state, effects } = run(before, bad);
    assert.deepEqual(effects, []);
    assert.deepEqual(view(state), view(before));
  }
});

// the reducer changes nothing it is given

test('states, inputs and effects can be frozen all the way down without it throwing', () => {
  const story = [
    ...host(CASE, RESULT), toggle('will', 'yes'), toggle('nominee', 'yes', 'sbi-savings'), ...host(FIRST, OTHER_RESULT),
    toggle('dispute', 'yes'), timeout(3), noRoute(SECOND), toggle('dispute', 'yes'), noRoute(SECOND), back,
    ...host(CASE, RESULT), ...host(bare(), RESULT), toggle('will', 'yes'), { type: 'case', case: null },
  ];
  let state = init();
  for (const input of story) {
    freeze(state);
    const given = structuredClone(input);
    freeze(given);
    const next = step(state, given);
    freeze(next.effects);
    assert.doesNotThrow(() => view(next.state));
    state = next.state;
  }
});

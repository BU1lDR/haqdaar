// The copilot panel's reducer: step(state, input) gives { state, effects }. No page, no timers, no network.
// Run by test_web.py, or alone: node --test extras/copilot/web_tests/
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { init, step, view, askForPage, CODES, MAX_QUESTION, MAX_HISTORY } from '../../../static/extras/copilot/controller.js';

const fixture = (name) => JSON.parse(readFileSync(new URL(`../../../contract/fixtures/${name}.case.json`, import.meta.url), 'utf8'));
const CASE = fixture('two_banks_no_nominee');
const OTHER = fixture('nominee_icici');

// What the route sends back, as copilot/tools.py and summary.py build it.
const RECORD = {
  assumed: [{ fact: 'will', account_id: null, from: 'no', to: 'yes' }],
  diff: {
    accounts: [{
      account_id: 'sbi-savings', bank: 'sbi', kind: 'savings',
      routes: { added: ['will_with_probate'], removed: ['legal_heir_up_to_limit'] },
      docs: { added: [{ key: 'probate', needs: ['required'] }], removed: [] },
    }],
  },
  citations: [{ passage_id: 'rbi.283', source: 'rbi-170md', source_title: 'RBI 170MD', locator: 'para 283', as_of: '2026-10-01' }],
};
const ANSWER = { answered: true, scenarios: [RECORD], explanation: 'A Will adds a route.' };
const NO_ANSWER = { answered: false };
// The list of days the sources were last checked, as freshness.py builds it: the app's own words, each in both languages.
const SOURCE_LIST = [
  { title: 'ICICI Bank, Annex 1', text: { en: "Checked 2026-12-01: still in the bank's file.", hi: '2026-12-01 को जाँचा गया: ये शब्द अब भी बैंक की फ़ाइल में हैं।' } },
  { title: 'RBI 170MD', text: { en: 'No recent check on record.', hi: 'हाल की कोई जाँच दर्ज नहीं है।' } },
];
const LISTED = { answered: true, scenarios: [], freshness: SOURCE_LIST, explanation: null };
const MIXED = { answered: true, scenarios: [RECORD], freshness: SOURCE_LIST, explanation: null };

const run = (state, ...inputs) => {
  const effects = [];
  for (const input of inputs) {
    const next = step(state, input);
    state = next.state;
    effects.push(...next.effects);
  }
  return { state, effects };
};
// The person has ticked the box before any question goes out; `unticked` is the panel before that.
const unticked = (c = CASE) => run(init(), { type: 'case', case: c }).state;
const withCase = (c = CASE) => run(unticked(c), { type: 'agree', value: true }).state;
const asked = (state, text) => run(state, { type: 'draft', text }, { type: 'ask' });
const reply = (token, body, status = 200, extra = {}) => ({ type: 'reply', token, status, body, ...extra });
const failure = (code, message = 'm') => ({ error: { code, message } });
// A question asked and answered, so the next one has history behind it.
const exchange = (state, text, body = ANSWER) => {
  const { state: waiting } = asked(state, text);
  return step(waiting, reply(waiting.awaiting.token, body)).state;
};

test('a new panel has no case and nothing to ask', () => {
  assert.deepEqual(view(init()), { visible: false, lang: 'en', draft: '', busy: false, canAsk: false, agreed: false, turns: [], failed: null });
});

test('the case is copied, so the host changing its own object later changes nothing here', () => {
  const given = structuredClone(CASE);
  const { state } = run(init(), { type: 'case', case: given }, { type: 'agree', value: true });
  given.accounts.length = 0;
  given.will = 'yes';
  const { effects } = asked(state, 'What if there is a Will?');
  assert.deepEqual(effects[0].body.case, CASE);
  assert.equal(view(state).visible, true);
});

test('what is not a case, or cannot be copied, is no case', () => {
  const loop = {};
  loop.self = loop;
  for (const given of [undefined, null, 7, 'case', [], 10n, { n: 10n }, loop]) {
    const { state } = run(withCase(), { type: 'case', case: given });
    assert.equal(view(state).visible, false);
    assert.deepEqual(state.history, []);
  }
});

test('setting the same case again, its fields in another order, keeps the conversation', () => {
  const state = exchange(withCase(), 'What if there is a Will?');
  const reordered = Object.fromEntries(Object.entries(CASE).reverse());
  const next = run(state, { type: 'case', case: reordered }).state;
  assert.equal(view(next).turns.length, 1);
  assert.equal(next.history.length, 2);
});

test('a different case starts the conversation again but keeps the language, the tick and the request count', () => {
  const lang = run(withCase(), { type: 'lang', lang: 'hi' }).state;
  const state = exchange(lang, 'What if there is a Will?');
  const { state: waiting } = asked(state, 'And a dispute?');
  const next = run(waiting, { type: 'draft', text: 'x' }, { type: 'case', case: OTHER }).state;
  assert.deepEqual(view(next), { visible: true, lang: 'hi', draft: '', busy: false, canAsk: false, agreed: true, turns: [], failed: null });
  assert.deepEqual(next.history, []);
  assert.equal(next.seq, waiting.seq);
});

test('only "hi" means Hindi', () => {
  assert.equal(view(run(init(), { type: 'lang', lang: 'hi' }).state).lang, 'hi');
  for (const lang of ['en', 'HI', 'fr', '', null, 7, undefined]) {
    assert.equal(view(run(init(), { type: 'lang', lang: 'hi' }, { type: 'lang', lang }).state).lang, 'en', String(lang));
  }
});

test('a question goes out with the case, the question, the language and the earlier turns, and the panel waits for it', () => {
  const { state, effects } = asked(withCase(), '  What if there is a Will?  ');
  assert.deepEqual(effects, [
    { type: 'request', token: 1, body: { case: CASE, question: 'What if there is a Will?', lang: 'en', history: [] } },
    { type: 'wait', token: 1 },
  ]);
  assert.equal(view(state).busy, true);
  assert.equal(view(state).canAsk, false);
});

test('the earlier turns are sent back with the next question', () => {
  const state = exchange(withCase(), 'What if there is a Will?');
  const { effects } = asked(state, 'And a dispute?');
  assert.deepEqual(effects[0].body.history, [
    { role: 'user', text: 'What if there is a Will?' },
    { role: 'assistant', text: 'A Will adds a route.' },
  ]);
  assert.equal(effects[0].body.question, 'And a dispute?');
});

test('the length limit counts characters as the server does, not UTF-16 units', () => {
  const at = (text) => asked(withCase(), text).effects.length;
  assert.equal(at('अ'.repeat(MAX_QUESTION)), 2);
  assert.equal(at('अ'.repeat(MAX_QUESTION + 1)), 0);
  assert.equal(at('😀'.repeat(MAX_QUESTION)), 2); // 400 characters, 800 UTF-16 units
  assert.equal(at('😀'.repeat(MAX_QUESTION + 1)), 0);
  assert.equal(at(` ${'a'.repeat(MAX_QUESTION)} `), 2); // the spaces are trimmed first
});

test('nothing is asked without a case, without a question, or while an answer is awaited', () => {
  assert.deepEqual(run(init(), { type: 'draft', text: 'hello' }, { type: 'ask' }).effects, []);
  for (const text of ['', '   ', '\n\t', ' ']) assert.deepEqual(asked(withCase(), text).effects, [], JSON.stringify(text));
  const { state } = asked(withCase(), 'What if there is a Will?');
  assert.deepEqual(run(state, { type: 'ask' }).effects, []);
  assert.equal(run(state, { type: 'ask' }).state.seq, 1);
});

test('the draft cannot be changed while an answer is awaited, so a failure shows the question that failed', () => {
  const { state } = asked(withCase(), 'What if there is a Will?');
  assert.equal(run(state, { type: 'draft', text: 'something else' }).state.draft, 'What if there is a Will?');
  const failed = step(state, reply(1, failure('rate_limited'), 429)).state;
  assert.equal(failed.draft, 'What if there is a Will?');
});

test('a draft that is not text changes nothing', () => {
  const state = run(withCase(), { type: 'draft', text: 'hello' }).state;
  for (const text of [undefined, null, 7, ['a'], { a: 1 }]) assert.equal(run(state, { type: 'draft', text }).state.draft, 'hello');
});

test('an answer is shown, the draft is cleared and the exchange is remembered', () => {
  const { state } = asked(withCase(), 'What if there is a Will?');
  const next = step(state, reply(1, ANSWER)).state;
  assert.deepEqual(view(next), {
    visible: true, lang: 'en', draft: '', busy: false, canAsk: false, agreed: true, failed: null,
    turns: [{ question: 'What if there is a Will?', answered: true, scenarios: [RECORD], freshness: [], explanation: 'A Will adds a route.' }],
  });
});

test('a reply that ran the rules with no explanation is remembered by a fixed note, and one that did not by another', () => {
  const quiet = exchange(withCase(), 'What if there is a Will?', { answered: true, scenarios: [RECORD], explanation: null });
  const missing = exchange(withCase(), 'What if there is a Will?', { answered: true, scenarios: [RECORD] });
  const blank = exchange(withCase(), 'What if there is a Will?', { answered: true, scenarios: [RECORD], explanation: ' \n ' });
  const none = exchange(withCase(), 'Tell me a joke', NO_ANSWER);
  for (const s of [quiet, missing, blank]) {
    assert.equal(s.history[1].role, 'assistant');
    assert.match(s.history[1].text, /rules were run/);
    assert.equal(view(s).turns[0].explanation, null);
  }
  assert.match(none.history[1].text, /not run/);
  assert.deepEqual(view(none).turns, [{ question: 'Tell me a joke', answered: false, scenarios: [], freshness: [], explanation: null }]);
  for (const s of [quiet, none]) assert.ok(s.history.every((e) => e.text.length > 0 && e.text.length <= 800 && !/\d/.test(e.text) || e.role === 'user'));
});

test('a reply that lists the days the sources were checked is an answer with its list, remembered by a note that holds no day', () => {
  const next = exchange(withCase(), 'Are these rules current?', LISTED);
  assert.deepEqual(view(next).turns, [{ question: 'Are these rules current?', answered: true, scenarios: [], freshness: SOURCE_LIST, explanation: null }]);
  assert.equal(view(next).failed, null);
  assert.deepEqual(next.history.map((e) => e.role), ['user', 'assistant']);
  assert.equal(next.history[1].text, 'The days the sources were last checked were listed.');
  assert.doesNotMatch(next.history[1].text, /\d|current|up to date|unchanged/i, 'the note cannot be read as a claim that anything is current');
});

test('a reply with a list and scenarios keeps both, and is remembered as the rules having been run', () => {
  const next = exchange(withCase(), 'What if there is a Will, and are the rules current?', MIXED);
  assert.deepEqual(view(next).turns[0].scenarios, [RECORD]);
  assert.deepEqual(view(next).turns[0].freshness, SOURCE_LIST);
  assert.match(next.history[1].text, /rules were run/);
});

test('a reply with no list, or an empty or null one, has an empty list on its turn', () => {
  for (const freshness of [undefined, null, []]) {
    const next = exchange(withCase(), 'What if there is a Will?', { ...ANSWER, freshness });
    assert.deepEqual(view(next).turns[0].freshness, [], String(freshness));
    assert.equal(view(next).turns[0].explanation, 'A Will adds a route.');
  }
});

test('the history is never more than six entries, whole pairs, and starts with a question', () => {
  let state = withCase();
  for (let i = 1; i <= 5; i += 1) {
    state = exchange(state, `Question ${i}`, { ...ANSWER, explanation: `Answer ${i}` });
    assert.ok(state.history.length <= MAX_HISTORY);
    assert.equal(state.history.length % 2, 0);
    assert.equal(state.history[0].role, 'user');
  }
  assert.deepEqual(state.history.map((e) => e.text), ['Question 3', 'Answer 3', 'Question 4', 'Answer 4', 'Question 5', 'Answer 5']);
  assert.equal(view(state).turns.length, 5, 'the screen keeps every turn; only what is sent back is capped');
});

test('every failure keeps the question, shows its code and records nothing', () => {
  for (const code of CODES) {
    const { state } = asked(withCase(), 'What if there is a Will?');
    const next = step(state, reply(1, failure(code), 400)).state;
    assert.deepEqual(view(next).failed, { code, retryAfter: null }, code);
    assert.equal(view(next).draft, 'What if there is a Will?');
    assert.equal(view(next).busy, false);
    assert.deepEqual(next.history, []);
    assert.deepEqual(view(next).turns, []);
  }
});

test('what the route would not say is an unexpected failure, never a thrown error', () => {
  const bad = [
    [200, null], [200, 'ok'], [200, {}], [200, { answered: 'yes' }], [200, { answered: true }], [200, { answered: true, scenarios: 'x' }],
    [200, { answered: true, scenarios: [], explanation: 7 }], [200, { answered: true, scenarios: [null] }],
    [200, { answered: true, scenarios: [] }], // the route never says "answered" without a scenario or a list to show
    [200, { answered: true, scenarios: [], freshness: [] }], [200, { answered: true, scenarios: [], freshness: null }],
    // each of these has a scenario to show and no words of the model's, so the list's own shape is the only thing wrong with it
    [200, { ...MIXED, freshness: 'x' }], [200, { ...MIXED, freshness: {} }], [200, { ...MIXED, freshness: [null] }], [200, { ...MIXED, freshness: ['x'] }],
    [200, { ...MIXED, freshness: [{ title: 'a' }] }], [200, { ...MIXED, freshness: [{ text: { en: 'a', hi: 'b' } }] }],
    [200, { ...MIXED, freshness: [{ title: 7, text: { en: 'a', hi: 'b' } }] }], [200, { ...MIXED, freshness: [{ title: 'a', text: 'b' }] }],
    [200, { ...MIXED, freshness: [{ title: 'a', text: { en: 'a' } }] }], [200, { ...MIXED, freshness: [{ title: 'a', text: { en: 'a', hi: 5 } }] }],
    [200, { ...MIXED, freshness: [...SOURCE_LIST, null] }], [200, { ...MIXED, freshness: [{ title: '', text: { en: 'a', hi: 'b' } }] }],
    [200, { ...MIXED, freshness: [{ title: 'a', text: { en: '', hi: 'b' } }] }], [200, { ...MIXED, freshness: [{ title: 'a', text: { en: 'a', hi: '' } }] }],
    // the model's words never come with the list: a reply that has both is not one the route makes, and is not shown
    [200, { ...LISTED, explanation: 'Everything is current.' }], [200, { ...ANSWER, freshness: SOURCE_LIST }],
    [200, { answered: true, scenarios: [{ ...RECORD, assumed: 'will' }] }], [200, { answered: true, scenarios: [{ ...RECORD, diff: {} }] }],
    [200, { answered: true, scenarios: [{ ...RECORD, citations: [{ passage_id: 1 }] }] }],
    [200, { answered: true, scenarios: [{ ...RECORD, diff: { accounts: [{ ...RECORD.diff.accounts[0], docs: { added: [{ key: 'x' }], removed: [] } }] } }] }],
    [0, null], [500, null], [500, 'down'], [502, { error: 'flat' }], [400, { error: { code: 7 } }], [400, { error: { code: 'brand_new' } }], [404, {}], [201, ANSWER],
  ];
  for (const [status, body] of bad) {
    const { state } = asked(withCase(), 'What if there is a Will?');
    const next = step(state, reply(1, body, status)).state;
    assert.deepEqual(view(next).failed, { code: 'unexpected', retryAfter: null }, JSON.stringify([status, body]));
    assert.equal(view(next).draft, 'What if there is a Will?');
  }
});

test('the wait to retry is kept for a rate limit only, and only as a whole number of seconds up to an hour', () => {
  const after = (code, retryAfter) => view(step(asked(withCase(), 'q').state, reply(1, failure(code), 429, { retryAfter })).state).failed;
  assert.deepEqual(after('rate_limited', 7), { code: 'rate_limited', retryAfter: 7 });
  assert.deepEqual(after('rate_limited', 3600), { code: 'rate_limited', retryAfter: 3600 });
  for (const bad of [0, -1, 3601, 1.5, NaN, Infinity, '7', null, undefined, {}]) assert.deepEqual(after('rate_limited', bad), { code: 'rate_limited', retryAfter: null }, String(bad));
  assert.deepEqual(after('copilot_failed', 7), { code: 'copilot_failed', retryAfter: null });
});

test('a timeout fails the question it was set for, and only that one', () => {
  const { state } = asked(withCase(), 'What if there is a Will?');
  assert.equal(run(state, { type: 'timeout', token: 2 }).state, state);
  assert.equal(run(state, { type: 'timeout', token: '1' }).state, state);
  const next = step(state, { type: 'timeout', token: 1 }).state;
  assert.deepEqual(view(next).failed, { code: 'timeout', retryAfter: null });
  assert.equal(view(next).draft, 'What if there is a Will?');
  assert.equal(view(next).busy, false);
});

test('a late answer, to a question that timed out, was cleared away or belonged to another case, is ignored', () => {
  const asking = asked(withCase(), 'What if there is a Will?').state;
  const timedOut = run(asking, { type: 'timeout', token: 1 }).state;
  assert.equal(step(timedOut, reply(1, ANSWER)).state, timedOut);
  const cleared = run(asking, { type: 'clear' }).state;
  assert.equal(step(cleared, reply(1, ANSWER)).state, cleared);
  const changed = run(asking, { type: 'case', case: OTHER }).state;
  assert.equal(step(changed, reply(1, ANSWER)).state, changed);
});

test('the request count keeps going, so an old token can never match a new question', () => {
  const first = asked(withCase(), 'One').state;
  const timedOut = run(first, { type: 'timeout', token: 1 }).state;
  const second = run(timedOut, { type: 'ask' }).state;
  assert.equal(second.awaiting.token, 2);
  assert.equal(step(second, reply(1, ANSWER)).state, second);
  assert.equal(step(second, { type: 'timeout', token: 1 }).state, second);
  assert.equal(view(step(second, reply(2, ANSWER)).state).turns.length, 1);
});

test('starting again clears the conversation but keeps the case, the language, the tick and the count', () => {
  const lang = run(withCase(), { type: 'lang', lang: 'hi' }).state;
  const state = run(exchange(lang, 'What if there is a Will?'), { type: 'draft', text: 'half a question' }).state;
  const next = step(state, { type: 'clear' }).state;
  assert.deepEqual(view(next), { visible: true, lang: 'hi', draft: '', busy: false, canAsk: false, agreed: true, turns: [], failed: null });
  assert.deepEqual(next.history, []);
  assert.equal(next.seq, state.seq);
  assert.deepEqual(asked(next, 'Again').effects[0].body.case, CASE);
});

test('a question can be asked again after a failure, with the same words', () => {
  const failed = step(asked(withCase(), 'What if there is a Will?').state, reply(1, failure('copilot_unavailable'), 503)).state;
  const again = run(failed, { type: 'ask' });
  assert.equal(again.effects[0].body.question, 'What if there is a Will?');
  assert.equal(again.effects[0].token, 2);
  assert.equal(view(again.state).failed, null);
});

test('canAsk is true only for a case, a question of the right length and no pending answer', () => {
  const state = withCase();
  assert.equal(view(state).canAsk, false);
  assert.equal(view(run(state, { type: 'draft', text: 'Hello' }).state).canAsk, true);
  assert.equal(view(run(state, { type: 'draft', text: 'a'.repeat(MAX_QUESTION + 1) }).state).canAsk, false);
  assert.equal(view(asked(state, 'Hello').state).canAsk, false);
});

// ---- the tick before a question goes to the AI service ----

test('a new panel has not been agreed to; only true ticks it, false takes it back, and anything else changes nothing', () => {
  const state = unticked();
  assert.equal(view(state).agreed, false);
  const ticked = run(state, { type: 'agree', value: true }).state;
  assert.equal(view(ticked).agreed, true);
  assert.equal(view(run(ticked, { type: 'agree', value: false }).state).agreed, false);
  for (const value of [undefined, null, 1, 0, 'true', 'yes', [], {}, [true]]) {
    assert.equal(run(ticked, { type: 'agree', value }).state, ticked, JSON.stringify(value));
    assert.equal(run(state, { type: 'agree', value }).state, state, JSON.stringify(value));
  }
});

test('a question asked before the tick sends nothing, keeps the draft, says why, and the button is not dimmed', () => {
  const typed = run(unticked(), { type: 'draft', text: 'What if there is a Will?' }).state;
  assert.equal(view(typed).canAsk, true, 'a press says what is missing; a dimmed button would say nothing');
  const { state, effects } = run(typed, { type: 'ask' });
  assert.deepEqual(effects, []);
  assert.deepEqual(view(state).failed, { code: 'consent', retryAfter: null });
  assert.equal(view(state).draft, 'What if there is a Will?');
  assert.equal(view(state).busy, false);
  assert.equal(state.awaiting, null);
  assert.equal(state.seq, typed.seq, 'no request was counted');
});

test('there is nothing to say about the tick when there was nothing to ask', () => {
  assert.equal(view(run(unticked(), { type: 'ask' }).state).failed, null);
  assert.equal(view(run(init(), { type: 'draft', text: 'hello' }, { type: 'ask' }).state).failed, null, 'no case');
  assert.equal(view(run(unticked(), { type: 'draft', text: 'a'.repeat(MAX_QUESTION + 1) }, { type: 'ask' }).state).failed, null, 'too long');
});

test('ticking takes the message away and the same question then goes out; taking the tick back stops the next one', () => {
  const refused = run(unticked(), { type: 'draft', text: 'What if there is a Will?' }, { type: 'ask' }).state;
  const ticked = run(refused, { type: 'agree', value: true }).state;
  assert.equal(view(ticked).failed, null);
  assert.equal(view(ticked).draft, 'What if there is a Will?');
  const sent = run(ticked, { type: 'ask' });
  assert.deepEqual(sent.effects.map((e) => e.type), ['request', 'wait']);
  assert.equal(sent.effects[0].body.question, 'What if there is a Will?');
  const answered = step(sent.state, reply(1, ANSWER)).state;
  const taken = run(answered, { type: 'agree', value: false }, { type: 'draft', text: 'And a dispute?' }, { type: 'ask' });
  assert.deepEqual(taken.effects, []);
  assert.deepEqual(view(taken.state).failed, { code: 'consent', retryAfter: null });
  assert.equal(view(taken.state).turns.length, 1, 'what was answered stays on the screen');
});

test('ticking or unticking clears only the message about the tick, never another failure', () => {
  const failed = step(asked(withCase(), 'What if there is a Will?').state, reply(1, failure('copilot_unavailable'), 503)).state;
  for (const value of [true, false]) assert.deepEqual(view(run(failed, { type: 'agree', value }).state).failed, { code: 'copilot_unavailable', retryAfter: null });
});

test('the tick is the person\'s, so a new case, no case and "Start again" keep it, and an untouched panel keeps it off', () => {
  const state = exchange(withCase(), 'What if there is a Will?');
  assert.equal(view(run(state, { type: 'case', case: OTHER }).state).agreed, true);
  assert.equal(view(run(state, { type: 'case', case: null }).state).agreed, true);
  assert.equal(view(run(state, { type: 'clear' }).state).agreed, true);
  assert.equal(view(run(unticked(), { type: 'case', case: OTHER }, { type: 'clear' }).state).agreed, false);
});

test('states, inputs and effects may be frozen all the way down', () => {
  const freeze = (x) => {
    if (x && typeof x === 'object' && !Object.isFrozen(x)) {
      Object.freeze(x);
      Object.values(x).forEach(freeze);
    }
    return x;
  };
  let state = freeze(init());
  const inputs = [
    { type: 'case', case: CASE }, { type: 'agree', value: true }, { type: 'lang', lang: 'hi' }, { type: 'draft', text: 'What if there is a Will?' }, { type: 'ask' },
    reply(1, ANSWER), { type: 'draft', text: 'And a dispute?' }, { type: 'ask' }, { type: 'timeout', token: 2 }, { type: 'ask' },
    reply(3, failure('rate_limited'), 429, { retryAfter: 5 }), { type: 'clear' },
  ];
  for (const input of inputs) {
    const next = step(freeze(state), freeze(input));
    state = freeze(next.state);
    freeze(next.effects);
    view(state);
  }
  assert.equal(state.seq, 3);
});

test('input that is not an input changes nothing and never throws', () => {
  const state = exchange(withCase(), 'What if there is a Will?');
  const loop = {};
  loop.type = loop;
  for (const input of [undefined, null, 0, 7, 10n, '', 'ask', true, [], [{ type: 'ask' }], {}, { type: 7 }, { type: null }, { type: 'nope' }, { type: ['ask'] }, loop, { type: 'reply' }, { type: 'reply', token: 1n }, { type: 'timeout' }]) {
    const next = step(state, input);
    assert.equal(next.state, state);
    assert.deepEqual(next.effects, []);
  }
  assert.doesNotThrow(() => view(init()));
});

// ---- askForPage: one question for a host that has its own box, its own tick and its own request (the page's box of questions, 5 Dec 2026)
const ONE = (more = {}) => ({ case: CASE, question: 'What if there is a Will?', lang: 'en', agreed: true, ...more });
// A host's send: it records what it was given and answers with `reply`, as { status, body, retryAfter }.
const sending = (reply) => {
  const sent = [];
  return { sent, send: async (body) => { sent.push(body); return reply; } };
};

test('one question is sent once, exactly as the panel would send it, and the answer comes back as the turn the panel would show', async () => {
  const { sent, send } = sending({ status: 200, body: ANSWER, retryAfter: null });
  const turn = await askForPage(ONE(), send);
  assert.deepEqual(sent, [{ case: CASE, question: 'What if there is a Will?', lang: 'en', history: [] }]);
  assert.deepEqual(turn, { question: 'What if there is a Will?', answered: true, scenarios: [RECORD], freshness: [], explanation: 'A Will adds a route.' });
});

test('the language the host is in goes with the question, and so does only the case it gave, copied', async () => {
  const given = structuredClone(CASE);
  const { sent, send } = sending({ status: 200, body: ANSWER });
  await askForPage(ONE({ case: given, lang: 'hi' }), send);
  given.will = 'yes';
  assert.equal(sent[0].lang, 'hi');
  assert.deepEqual(sent[0].case, CASE, 'the host changing its own object afterwards changes nothing that was sent');
});

test('an answer that is only the list of days the sources were last checked is a turn too', async () => {
  const turn = await askForPage(ONE(), sending({ status: 200, body: LISTED }).send);
  assert.deepEqual([turn.answered, turn.scenarios, turn.freshness.length, turn.explanation], [true, [], 2, null]);
});

test('nothing is sent without the host\'s tick (only a real true counts), without a case, or for a question that is empty or longer than the server takes', async () => {
  for (const bad of [{ agreed: false }, { agreed: 'yes' }, { agreed: undefined }, { case: null }, { case: 7 }, { question: '   ' }, { question: 'a'.repeat(MAX_QUESTION + 1) }]) {
    const { sent, send } = sending({ status: 200, body: ANSWER });
    assert.equal(await askForPage(ONE(bad), send), null, JSON.stringify(Object.keys(bad)));
    assert.deepEqual(sent, [], `nothing was sent for ${JSON.stringify(Object.keys(bad))}`);
  }
  const { sent, send } = sending({ status: 200, body: ANSWER });
  assert.notEqual(await askForPage(ONE({ question: 'a'.repeat(MAX_QUESTION) }), send), null, 'a question of exactly the longest length goes');
  assert.equal(sent.length, 1);
});

test('a question the rules could not answer, a refusal, a body of another shape, a failed send and a send that throws all come back as no turn', async () => {
  const replies = [
    { status: 200, body: NO_ANSWER }, { status: 429, body: failure('rate_limited'), retryAfter: 5 }, { status: 502, body: failure('copilot_failed') },
    { status: 422, body: failure('personal_data') }, { status: 200, body: { answered: true } }, { status: 200, body: null }, { status: 0, body: null },
  ];
  for (const reply of replies) assert.equal(await askForPage(ONE(), sending(reply).send), null, JSON.stringify(reply));
  assert.equal(await askForPage(ONE(), async () => { throw new Error('no network'); }), null);
  assert.equal(await askForPage(ONE(), () => undefined), null, 'a send that gives nothing back');
});

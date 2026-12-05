// The state of the case copilot's panel as a pure reducer: step(state, input) gives { state, effects }.
// It holds no timers, sends nothing and touches no page: the element runs the effects (a request, a wait) and draws view(state).
// The case it holds is a copy and is never written to. The conversation lives only in this state: the server keeps none of it,
// so each question goes out with the earlier turns, and "Start again" is the only way to forget them.

export const MAX_QUESTION = 400; // characters, counted as the server counts them: code points, not UTF-16 units
export const MAX_HISTORY = 6; // entries sent back with a question: whole pairs, a question first
// The error codes the route sends (extras/copilot/routes.py). The panel adds three of its own: consent (a question asked before the
// tick box is ticked), timeout and unexpected.
export const CODES = ['bad_request', 'personal_data', 'too_large', 'rate_limited', 'no_route', 'copilot_failed', 'copilot_unavailable'];
// What the model is told a turn said when the page has no words of the model's to send back. Fixed text, no figure in it.
const RAN = 'The rules were run for the changed answers.';
const NOT_RUN = 'The rules were not run for this question.';
const LISTED = 'The days the sources were last checked were listed.'; // no day in it, and no word that says a rule is current

const clone = (x) => JSON.parse(JSON.stringify(x));
// A copy of whatever the host gave, or undefined when it cannot be copied (nothing, a BigInt, a loop).
const copy = (x) => {
  try {
    return clone(x);
  } catch {
    return undefined;
  }
};
const isObject = (x) => x !== null && typeof x === 'object' && !Array.isArray(x);
const isText = (x) => typeof x === 'string';
const isList = Array.isArray;
const same = (state) => ({ state, effects: [] });
// A case's identity does not depend on the order of its fields.
const keyOf = (c) =>
  JSON.stringify(c, (_, v) =>
    v && typeof v === 'object' && !Array.isArray(v) ? Object.fromEntries(Object.keys(v).sort().map((k) => [k, v[k]])) : v);

// What the route sends back (extras/copilot/summary.py), checked before anything is shown: a body of another shape is not an answer.
const strings = (x) => isList(x) && x.every(isText);
const doc = (d) => isObject(d) && isText(d.key) && strings(d.needs);
const changes = (c, item) => isObject(c) && isList(c.added) && c.added.every(item) && isList(c.removed) && c.removed.every(item);
const fact = (f) => isObject(f) && isText(f.fact) && (f.account_id === null || isText(f.account_id)) && 'from' in f && 'to' in f;
const account = (a) => isObject(a) && isText(a.account_id) && isText(a.bank) && isText(a.kind) && changes(a.routes, isText) && changes(a.docs, doc);
const citation = (c) => isObject(c) && isText(c.passage_id) && isText(c.source_title) && isText(c.locator) && (c.as_of == null || isText(c.as_of));
const record = (r) =>
  isObject(r) && isList(r.assumed) && r.assumed.every(fact) && isObject(r.diff) && isList(r.diff.accounts) && r.diff.accounts.every(account) &&
  isList(r.citations) && r.citations.every(citation);
// The days the sources were last checked (extras/copilot/freshness.py): the app's own line for each source, in both languages.
const filled = (x) => isText(x) && x.trim() !== '';
const checked = (l) => isObject(l) && filled(l.title) && isObject(l.text) && filled(l.text.en) && filled(l.text.hi);
const hasList = (b) => isList(b.freshness) && b.freshness.length > 0;
// An answer shows a scenario, a list of days, or both. The list never comes with the model's words: the route drops them, so a
// body that has both is not one it makes, and the words could say what the list does not.
const isAnswer = (b) =>
  isObject(b) && typeof b.answered === 'boolean' &&
  (!b.answered || (
    isList(b.scenarios) && b.scenarios.every(record) &&
    (b.freshness == null || (isList(b.freshness) && b.freshness.every(checked))) &&
    (b.scenarios.length > 0 || hasList(b)) &&
    (hasList(b) ? b.explanation == null : b.explanation == null || isText(b.explanation))));

// `agreed` is the tick box: nothing is sent to the AI service until the person has ticked it. It is the person's, not the case's.
export const init = () => ({ seq: 0, case: null, lang: 'en', agreed: false, draft: '', history: [], turns: [], awaiting: null, failed: null });

// The conversation starts again. The language and the tick are kept, and so is the request count, so a late answer or timer can
// never match a later request.
const fresh = (state, c) => ({ state: { ...init(), case: c, lang: state.lang, agreed: state.agreed, seq: state.seq }, effects: [] });

const setCase = (state, given) => {
  const c = copy(given);
  const next = isObject(c) ? c : null;
  const unchanged = next === null ? state.case === null : state.case !== null && keyOf(next) === keyOf(state.case);
  return unchanged ? same(state) : fresh(state, next);
};

const question = (state) => state.draft.trim();
const askable = (state) => {
  const q = question(state);
  return state.case !== null && state.awaiting === null && q !== '' && [...q].length <= MAX_QUESTION;
};

const ask = (state) => {
  if (!askable(state)) return same(state);
  // Nothing goes out before the tick. The press says why, and the draft stays.
  if (!state.agreed) return { state: { ...state, failed: { code: 'consent', retryAfter: null } }, effects: [] };
  const q = question(state);
  const token = state.seq + 1;
  return {
    state: { ...state, seq: token, awaiting: { token, question: q }, failed: null },
    effects: [
      { type: 'request', token, body: { case: state.case, question: q, lang: state.lang, history: state.history } },
      { type: 'wait', token },
    ],
  };
};

const fail = (state, code, retryAfter = null) => ({ state: { ...state, awaiting: null, failed: { code, retryAfter } }, effects: [] });

const answered = (state, body) => {
  const { question: q } = state.awaiting;
  const words = body.answered && isText(body.explanation) && body.explanation.trim() !== '' ? body.explanation : null;
  const turn = body.answered
    ? { question: q, answered: true, scenarios: body.scenarios, freshness: hasList(body) ? body.freshness : [], explanation: words }
    : { question: q, answered: false, scenarios: [], freshness: [], explanation: null };
  const said = words ?? (!body.answered ? NOT_RUN : body.scenarios.length > 0 ? RAN : LISTED);
  return {
    state: {
      ...state,
      draft: '',
      awaiting: null,
      failed: null,
      turns: [...state.turns, turn],
      history: [...state.history, { role: 'user', text: q }, { role: 'assistant', text: said }].slice(-MAX_HISTORY),
    },
    effects: [],
  };
};

// A wait is worth showing only as a whole number of seconds up to an hour, and only after a rate limit.
const wait = (code, seconds) => (code === 'rate_limited' && Number.isInteger(seconds) && seconds >= 1 && seconds <= 3600 ? seconds : null);

const reply = (state, { token, status, body, retryAfter }) => {
  if (state.awaiting === null || token !== state.awaiting.token) return same(state); // late, or for another conversation
  if (status === 200 && isAnswer(body)) return answered(state, body);
  const code = status !== 200 && isObject(body) && isObject(body.error) ? body.error.code : undefined;
  return CODES.includes(code) ? fail(state, code, wait(code, retryAfter)) : fail(state, 'unexpected');
};

export function step(state, input) {
  if (!isObject(input)) return same(state);
  switch (input.type) {
    case 'case':
      return setCase(state, input.case);
    case 'lang': {
      const lang = input.lang === 'hi' ? 'hi' : 'en';
      return lang === state.lang ? same(state) : { state: { ...state, lang }, effects: [] };
    }
    case 'draft': // the question that failed stays in the box while its answer is awaited and after it fails
      return isText(input.text) && state.awaiting === null ? { state: { ...state, draft: input.text }, effects: [] } : same(state);
    case 'agree': // only a real true or false counts; ticking takes away the message about the tick, and no other failure
      return typeof input.value === 'boolean' && input.value !== state.agreed
        ? { state: { ...state, agreed: input.value, failed: state.failed?.code === 'consent' ? null : state.failed }, effects: [] }
        : same(state);
    case 'ask':
      return ask(state);
    case 'reply':
      return reply(state, input);
    case 'timeout':
      return state.awaiting !== null && input.token === state.awaiting.token ? fail(state, 'timeout') : same(state);
    case 'clear':
      return fresh(state, state.case);
    default:
      return same(state);
  }
}

export const view = (state) => ({
  visible: state.case !== null,
  lang: state.lang,
  draft: state.draft,
  busy: state.awaiting !== null,
  canAsk: askable(state), // the tick is not part of it: a press without the tick is answered, not dimmed
  agreed: state.agreed,
  turns: state.turns,
  failed: state.failed,
});

// For a host that has a box of its own, a tick of its own and a request of its own (the page's box of questions): one question put through this same reducer, so that what is sent and what
// is shown are what the panel's would be. Gives the turn the panel would show, or null when nothing was asked (no tick, no case, no question, a question too long) or there is nothing to show
// (the rules could not answer, the server refused, a body of another shape, a send that failed). `send(body)` gives { status, body, retryAfter }; the host keeps the time it waits.
export async function askForPage({ case: theCase, question: text, lang, agreed }, send) {
  let { state } = step(init(), { type: 'case', case: theCase });
  let effects = [];
  for (const input of [{ type: 'lang', lang }, { type: 'agree', value: agreed === true }, { type: 'draft', text }, { type: 'ask' }]) ({ state, effects } = step(state, input));
  const request = effects.find((e) => e.type === 'request');
  if (!request) return null;
  let answer;
  try {
    answer = await send(request.body);
  } catch {
    return null;
  }
  ({ state } = step(state, { type: 'reply', token: request.token, ...answer }));
  const turn = view(state).turns[0];
  return turn?.answered ? turn : null;
}

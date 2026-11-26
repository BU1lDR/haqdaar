// The state of the what-if panel as a pure reducer: step(state, input) gives { state, effects }.
// It holds no timers and touches no page; the element runs the effects and draws view(state).
// No case it holds is ever written to: a toggle changes a copy and a request carries a copy. So the draft, the
// starting answers and the answer on show may be one object, and the element must not write to view(state).draft.
import { diffResults } from './diff.js';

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
const same = (state) => ({ state, effects: [] });

// A case's identity does not depend on the order of its fields.
const keyOf = (c) =>
  JSON.stringify(c, (_, v) =>
    v && typeof v === 'object' && !Array.isArray(v) ? Object.fromEntries(Object.keys(v).sort().map((k) => [k, v[k]])) : v);

// The answers the panel lets a person flip, each with the values it may take. These are the contract's lists.
const TRI = ['yes', 'no', 'unknown'];
export const FIELDS = {
  claimant_role: ['nominee', 'surviving_holder', 'legal_heir', 'unknown'],
  will: TRI, will_probated: TRI, dispute: TRI, restraining_order: TRI,
};
export const ACCOUNT_FIELDS = {
  holders: ['single', 'joint', 'unknown'],
  survivorship: TRI, other_holder_alive: TRI, nominee: TRI,
};

export const init = () => ({
  staged: {}, baseline: null, current: null, draft: null, seq: 0, awaiting: null, requested: [], failed: false,
});

// What the host gave is nothing the panel can compare, so it hides itself. The request count keeps going,
// so the timer of an earlier request can never match a later one.
const reset = (state) => same({ ...init(), seq: state.seq });

// An answer the host left out is an unknown one, so a draft always holds every answer the panel can flip.
const fill = (obj, table) => {
  for (const field of Object.keys(table)) if (!Object.hasOwn(obj, field)) obj[field] = 'unknown';
  return obj;
};
const normalize = (c) => {
  fill(c, FIELDS);
  c.accounts.forEach((a) => fill(a, ACCOUNT_FIELDS));
  return c;
};

// The host sets case and result as separate properties. They are only paired on a flush, after the tick.
// A pair is one of three things: the answer to the newest request, a late answer to an older one (ignored),
// or a case the panel never asked for, which is the host starting over and becomes the new starting answers.
function flush(state) {
  const { case: given, result } = state.staged;
  if (result === undefined) return same(state);
  const settled = given ?? state.current?.case;
  if (!settled) return same(state);
  const pair = { case: settled, result };
  const key = keyOf(settled);
  const rest = { ...state, staged: {} };
  if (state.awaiting?.key === key) return same({ ...rest, current: pair, awaiting: null });
  if (state.requested.includes(key)) return same(rest);
  return same({ ...rest, baseline: pair, current: pair, draft: settled, awaiting: null, requested: [], failed: false });
}

// Asking the host to route a case: the panel then waits for that one answer. Only the newest request is waited for.
function ask(state, draft) {
  const seq = state.seq + 1;
  const key = keyOf(draft);
  return {
    state: { ...state, draft, seq, failed: false, awaiting: { token: seq, key }, requested: [...state.requested, key] },
    effects: [{ type: 'request', case: clone(draft) }, { type: 'wait', token: seq }],
  };
}

// A flipped answer asks the host to route the changed case.
function toggle(state, { field, value, account }) {
  if (!state.draft) return same(state);
  const table = account === undefined ? FIELDS : ACCOUNT_FIELDS;
  if (!Object.hasOwn(table, field) || !table[field].includes(value)) return same(state);
  const draft = clone(state.draft);
  const target = account === undefined ? draft : draft.accounts.find((a) => a.id === account);
  if (!target || target[field] === value) return same(state);
  target[field] = value;
  return ask(state, draft);
}

// Going back asks the host for the starting answers, so the page it draws follows. If they are already asked, nothing to do.
function back(state) {
  if (!state.baseline || keyOf(state.draft) === keyOf(state.baseline.case)) return same(state);
  return ask(state, state.baseline.case);
}

// A request that failed leaves the answer on show as it was; its late answer, if any, is ignored.
const fail = (state, kind) => same({ ...state, draft: state.current.case, awaiting: null, failed: kind });

export function step(state, input) {
  switch (input?.type) {
    case 'case': {
      const given = copy(input.case);
      return Array.isArray(given?.accounts) && given.accounts.every(isObject)
        ? same({ ...state, staged: { ...state.staged, case: normalize(given) } })
        : reset(state);
    }
    case 'result': {
      const given = copy(input.result);
      return isObject(given) ? same({ ...state, staged: { ...state.staged, result: given } }) : reset(state);
    }
    case 'flush':
      return flush(state);
    case 'toggle':
      return toggle(state, input);
    case 'back':
      return back(state);
    case 'noRoute':
      return state.awaiting && state.awaiting.key === keyOf(copy(input.case)) ? fail(state, 'no_route') : same(state);
    case 'timeout':
      return state.awaiting && state.awaiting.token === input.token ? fail(state, 'timeout') : same(state);
    default:
      return same(state);
  }
}

// A what-if is on while the answer on show was asked with other answers than the person started with.
export function view(state) {
  const active = Boolean(state.current) && keyOf(state.current.case) !== keyOf(state.baseline.case);
  return {
    ready: Boolean(state.current),
    draft: state.draft,
    active,
    diff: active ? diffResults(state.baseline.result, state.current.result) : null,
    waiting: state.awaiting !== null,
    failed: state.failed,
  };
}

// The page's one way to reach the server. A call never throws: it comes back as {ok: true, data}, or as
// {ok: false, status, slug, message?, reason?, pointers?} where status 0 means no answer at all. The server's own refusals look like
// {"error": slug, "message": ..., ...} (app/errors.py); anything else (a proxy's page, a dropped connection) becomes "network" or "generic".
import { has } from './strings.js';

const TIMEOUT_MS = 60_000; // a model call is the slow one: a few seconds when it works

const refusal = (status, slug, rest = {}) => ({ ok: false, status, slug, ...rest });
const isObject = (x) => x !== null && typeof x === 'object' && !Array.isArray(x);

// The time limit covers the whole call, the body included, and is made by hand because the browser's own one-line version needs a newer browser.
export async function request(fetchFn, method, path, body, timeoutMs = TIMEOUT_MS) {
  const stop = new AbortController();
  const timer = setTimeout(() => stop.abort(), timeoutMs);
  try {
    return await send(fetchFn, method, path, body, stop.signal);
  } finally {
    clearTimeout(timer);
  }
}

async function send(fetchFn, method, path, body, signal) {
  let res;
  try {
    res = await fetchFn(path, {
      method,
      headers: body === undefined ? {} : { 'Content-Type': 'application/json' },
      body: JSON.stringify(body), // undefined, so no body at all, for a GET
      signal,
    });
  } catch {
    return refusal(0, 'network'); // what it threw says nothing the user could use
  }
  let data = null;
  try {
    data = await res.json();
  } catch {
    // not JSON, or the body stopped half way: treated as an answer the page cannot read
  }
  if (res.ok) return isObject(data) ? { ok: true, data } : refusal(res.status, 'generic');
  if (!isObject(data) || typeof data.error !== 'string') return refusal(res.status, 'generic');
  const rest = {};
  if (typeof data.message === 'string') rest.message = data.message;
  if (typeof data.reason === 'string') rest.reason = data.reason;
  if (Array.isArray(data.pointers)) rest.pointers = data.pointers.filter((p) => typeof p === 'string');
  return refusal(res.status, data.error, rest);
}

export const get = (fetchFn, path, timeoutMs) => request(fetchFn, 'GET', path, undefined, timeoutMs);
export const post = (fetchFn, path, body, timeoutMs) => request(fetchFn, 'POST', path, body, timeoutMs);

/** What the page says about a refused call, as text keys and data, never as the server's own words (except the engine's English reason). */
export function errorView({ slug, message, reason, pointers }) {
  const key = `error.${slug}`;
  return {
    key: has(key) ? key : 'error.generic',
    reasonKey: slug === 'rejected' && has(`reject.${reason}`) ? `reject.${reason}` : null,
    english: slug === 'not_covered' && message ? message : null, // request() has already made it a string or left it out
    pointers: slug === 'incomplete' ? pointers ?? [] : [],
  };
}

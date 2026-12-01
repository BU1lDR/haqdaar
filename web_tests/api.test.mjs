// The page's one way to reach the server (static/api.js). Every call comes back as {ok: true, data} or {ok: false, status, slug, ...}
// and never throws, so a dropped connection, a proxy's error page and the server's own refusals all reach the page the same way.
import { test } from 'node:test';
import assert from 'node:assert/strict';

import { errorView, get, post } from '../static/api.js';
import { has } from '../static/strings.js';

const json = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
const text = (body, status) => new Response(body, { status, headers: { 'Content-Type': 'text/plain' } });
/** A stand-in for fetch: remembers each call and answers with whatever `make` builds. */
const serving = (make) => {
  const calls = [];
  const fn = async (url, init) => {
    calls.push({ url, init });
    return make(url, init);
  };
  fn.calls = calls;
  return fn;
};
const failing = (make) => serving(() => { throw make(); });

// --- sending ------------------------------------------------------------------------------------------------------------------

test('post sends the body as JSON and hands back what the server answered', async () => {
  const f = serving(() => json({ draft: { accounts: [] }, missing: ['/accounts'] }));
  const res = await post(f, '/api/intake', { text: 'papa guzar gaye' });
  assert.deepEqual(res, { ok: true, data: { draft: { accounts: [] }, missing: ['/accounts'] } });
  assert.equal(f.calls.length, 1);
  const { url, init } = f.calls[0];
  assert.equal(url, '/api/intake');
  assert.equal(init.method, 'POST');
  assert.equal(init.headers['Content-Type'], 'application/json');
  assert.equal(init.body, '{"text":"papa guzar gaye"}');
});

test('get sends no body and no content type', async () => {
  const f = serving(() => json({ intake: false }));
  assert.deepEqual(await get(f, '/api/features'), { ok: true, data: { intake: false } });
  const { url, init } = f.calls[0];
  assert.equal(url, '/api/features');
  assert.equal(init.method, 'GET');
  assert.equal(init.body, undefined);
  assert.equal(init.headers['Content-Type'], undefined);
});

test('every call carries a time limit, so a server that never answers does not leave the page waiting', async () => {
  const f = serving(() => json({}));
  await get(f, '/api/features');
  assert.ok(f.calls[0].init.signal instanceof AbortSignal);
  assert.equal(f.calls[0].init.signal.aborted, false);
});

// --- what comes back ----------------------------------------------------------------------------------------------------------

test('a refusal keeps its status and name, and the message, reason and pointers the page reads', async () => {
  const cases = [
    [422, { error: 'not_covered', message: 'a1: no sourced route' }, { message: 'a1: no sourced route' }],
    [422, { error: 'incomplete', message: 'm', pointers: ['/accounts/0/bank', '/will'] }, { message: 'm', pointers: ['/accounts/0/bank', '/will'] }],
    [422, { error: 'rejected', message: 'm', reason: 'pan' }, { message: 'm', reason: 'pan' }],
    [503, { error: 'intake_unavailable', message: 'm' }, { message: 'm' }],
    [500, { error: 'server_error' }, {}],
  ];
  for (const [status, body, kept] of cases) {
    assert.deepEqual(await post(serving(() => json(body, status)), '/api/x', {}), { ok: false, status, slug: body.error, ...kept }, body.error);
  }
});

test('anything else the server sends with a refusal is left out, and a field of the wrong kind is dropped', async () => {
  const body = { error: 'incomplete', message: 5, reason: ['pan'], pointers: ['/will', 7, null, { a: 1 }], detail: 'x', trace: 'File "app.py"' };
  assert.deepEqual(await post(serving(() => json(body, 422)), '/api/x', {}), { ok: false, status: 422, slug: 'incomplete', pointers: ['/will'] });
  for (const pointers of ['/will', { 0: '/will', length: 1 }, 7, null, true]) {
    const res = await post(serving(() => json({ error: 'incomplete', pointers }, 422)), '/api/x', {});
    assert.deepEqual(res, { ok: false, status: 422, slug: 'incomplete' }, JSON.stringify(pointers));
  }
});

test('a refusal in a shape the page does not know is "generic", with the status kept', async () => {
  const bodies = [{ detail: 'Not Found' }, { error: 5 }, { error: null }, { error: ['x'] }, [], 'a string', null, 7];
  for (const body of bodies) {
    assert.deepEqual(await get(serving(() => json(body, 404)), '/api/x'), { ok: false, status: 404, slug: 'generic' }, JSON.stringify(body));
  }
});

test('a proxy\'s or the framework\'s plain-text error page is "generic", with the status kept', async () => {
  for (const [body, status] of [['Request Entity Too Large', 413], ['<html>Bad gateway</html>', 502], ['', 500]]) {
    assert.deepEqual(await post(serving(() => text(body, status)), '/api/x', {}), { ok: false, status, slug: 'generic' }, body);
  }
});

test('a success the page cannot read is "generic" too: not JSON, or not an object', async () => {
  const wrong = [text('<html>Sign in to the wifi</html>', 200), text('', 200), json(null), json([]), json('ok'), json(3)];
  for (const reply of wrong) {
    assert.deepEqual(await get(serving(() => reply), '/api/features'), { ok: false, status: 200, slug: 'generic' });
  }
});

test('a connection that fails is "network" with status 0, whatever it throws, and nothing it says reaches the page', async () => {
  for (const make of [() => new TypeError('Failed to fetch'), () => new DOMException('timed out', 'TimeoutError'), () => 'a string', () => undefined]) {
    assert.deepEqual(await get(failing(make), '/api/features'), { ok: false, status: 0, slug: 'network' });
  }
});

test('a body that stops half way is "generic", not an exception', async () => {
  const half = new Response(new ReadableStream({ pull(c) { c.error(new TypeError('network error')); } }), { status: 200, headers: { 'Content-Type': 'application/json' } });
  assert.deepEqual(await get(serving(() => half), '/api/features'), { ok: false, status: 200, slug: 'generic' });
});

const hangs = async (url, { signal }) => new Promise((_, reject) => signal.addEventListener('abort', () => reject(signal.reason)));

test('a call is given up on after its time limit, and that is "network" too', async () => {
  const gone = { ok: false, status: 0, slug: 'network' };
  assert.deepEqual(await get(hangs, '/api/features', 30), gone);
  assert.deepEqual(await post(hangs, '/api/intake', { text: 'x' }, 30), gone);
});

test('a body that never finishes is given up on at the time limit too, as an answer the page cannot read', async () => {
  const stalls = async (url, { signal }) => new Response(new ReadableStream({ start(c) { signal.addEventListener('abort', () => c.error(signal.reason)); } }), { status: 200 });
  assert.deepEqual(await get(stalls, '/api/features', 30), { ok: false, status: 200, slug: 'generic' });
});

test('a call given no time limit gets one long enough for a model to answer and short enough not to leave the page waiting for good, and its timer does not outlive it', async () => {
  const real = { set: globalThis.setTimeout, clear: globalThis.clearTimeout };
  const set = [], cleared = [];
  globalThis.setTimeout = (fn, ms, ...rest) => { const id = real.set(fn, ms, ...rest); set.push({ id, ms }); return id; };
  globalThis.clearTimeout = (id) => { cleared.push(id); return real.clear(id); };
  try {
    await get(serving(() => json({})), '/api/features');
  } finally {
    globalThis.setTimeout = real.set;
    globalThis.clearTimeout = real.clear;
  }
  const limit = set.filter(({ ms }) => ms >= 30_000 && ms <= 120_000);
  assert.equal(limit.length, 1, `timers set: ${set.map(({ ms }) => ms)}`);
  assert.ok(cleared.includes(limit[0].id), 'the limit timer is cleared once the call is over');
});

// --- what the page says about a refusal ---------------------------------------------------------------------------------------

test('a refusal is said with the page\'s own text for its name, and any name the page has no text for becomes the general one', () => {
  assert.equal(errorView({ slug: 'network' }).key, 'error.network');
  assert.equal(errorView({ slug: 'too_large' }).key, 'error.too_large');
  assert.equal(errorView({ slug: 'generic' }).key, 'error.generic');
  for (const slug of ['unheard_of', '', 'constructor', '__proto__', 'toString', undefined, null]) {
    assert.equal(errorView({ slug }).key, 'error.generic', String(slug));
  }
  for (const slug of ['network', 'generic', 'not_covered', 'rejected', 'incomplete', 'server_error']) assert.ok(has(errorView({ slug }).key), slug);
});

test('a text the server refused says why, in the page\'s words, when the page has them', () => {
  assert.equal(errorView({ slug: 'rejected', reason: 'pan' }).reasonKey, 'reject.pan');
  for (const reason of ['empty', 'too_long', 'long_number', 'email']) assert.equal(errorView({ slug: 'rejected', reason }).reasonKey, `reject.${reason}`, reason);
  for (const reason of ['unheard_of', '', 'constructor', '__proto__', undefined]) assert.equal(errorView({ slug: 'rejected', reason }).reasonKey, null, String(reason));
  assert.equal(errorView({ slug: 'server_error', reason: 'pan' }).reasonKey, null, 'a reason only means something for a refused text');
});

test('the engine\'s own English reason is passed on for a situation that is not covered, and for nothing else', () => {
  assert.equal(errorView({ slug: 'not_covered', message: 'a1: no sourced route for sbi' }).english, 'a1: no sourced route for sbi');
  assert.equal(errorView({ slug: 'not_covered' }).english, null);
  assert.equal(errorView({ slug: 'not_covered', message: '' }).english, null);
  for (const slug of ['rejected', 'too_large', 'server_error', 'generic', 'network']) assert.equal(errorView({ slug, message: 'something' }).english, null, slug);
});

test('the fields still to answer are passed on for an incomplete card, and for nothing else', () => {
  assert.deepEqual(errorView({ slug: 'incomplete', pointers: ['/accounts/0/bank', '/will'] }).pointers, ['/accounts/0/bank', '/will']);
  assert.deepEqual(errorView({ slug: 'incomplete' }).pointers, []);
  assert.deepEqual(errorView({ slug: 'server_error', pointers: ['/will'] }).pointers, []);
});

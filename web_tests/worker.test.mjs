// The script the browser keeps the page's own files with (app/sw.js). The server puts a version and a list of addresses in front of it (app/web.py, tested in app/test_web.py);
// here it runs against a made-up browser, with the same two lines in front, so every branch of it is tried without a real worker.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';

const SOURCE = readFileSync(new URL('../app/sw.js', import.meta.url), 'utf8');
const ORIGIN = 'https://site.example';
const FILES = ['/', '/privacy', '/static/app.js', '/static/style.css'];

const reply = (text) => ({ ok: true, status: 200, text });

// A made-up browser: a cache store that records every write, a network that records every address asked for, and the worker's own events.
function browser({ version = 'v1', files = FILES, kept = {}, down = [] } = {}) {
  const store = new Map(Object.entries(kept).map(([name, entries]) => [name, new Map(Object.entries(entries))]));
  const asked = [];
  const writes = [];
  const handlers = {};
  const calls = [];
  const network = (request) => {
    const url = new URL(typeof request === 'string' ? request : request.url, ORIGIN);
    asked.push(url.pathname);
    return down.includes(url.pathname) ? Promise.resolve({ ok: false, status: 404 }) : Promise.resolve(reply(`network ${url.pathname}`));
  };
  const caches = {
    open: async (name) => {
      if (!store.has(name)) store.set(name, new Map());
      return {
        addAll: async (urls) => {
          const answers = await Promise.all(urls.map((u) => network(u)));
          if (answers.some((a) => !a.ok)) throw new TypeError('addAll: a request failed');
          urls.forEach((u, i) => { writes.push([name, u]); store.get(name).set(u, answers[i]); });
        },
      };
    },
    keys: async () => [...store.keys()],
    delete: async (name) => store.delete(name),
    match: async (address, options) => {
      assert.equal(typeof address, 'string');
      assert.equal(options.ignoreVary, true, 'the answer is stored with Vary: Accept-Encoding, which a later request does not repeat');
      return store.get(options.cacheName)?.get(address);
    },
  };
  const self = {
    location: { origin: ORIGIN },
    addEventListener: (type, fn) => { handlers[type] = fn; },
    skipWaiting: () => { calls.push('skipWaiting'); return Promise.resolve(); },
    clients: { claim: () => { calls.push('claim'); return Promise.resolve(); } },
  };
  vm.runInNewContext(`const VERSION = ${JSON.stringify(version)};\nconst FILES = ${JSON.stringify(files)};\n${SOURCE}`, { self, caches, fetch: network, URL, Promise });

  async function fire(type) { // install and activate: wait for what the worker waits on
    const waits = [];
    handlers[type]({ waitUntil: (p) => waits.push(p) });
    await Promise.all(waits);
  }
  function ask(url, { method = 'GET' } = {}) { // a fetch event: the answer, or null when the worker leaves the request to the browser
    let answer = null;
    handlers.fetch({ request: { method, url }, respondWith: (p) => { answer = p; } });
    return answer;
  }
  return { store, asked, writes, handlers, calls, fire, ask };
}

test('it listens for exactly three things: install, activate and fetch', () => {
  assert.deepEqual(Object.keys(browser().handlers).sort(), ['activate', 'fetch', 'install']);
});

test('install fetches each kept address once, into a copy named for the version, and then takes over at once', async () => {
  const b = browser();
  await b.fire('install');
  assert.deepEqual(b.asked, FILES);
  assert.deepEqual([...b.store.keys()], ['claim-navigator-v1']);
  assert.deepEqual([...b.store.get('claim-navigator-v1').keys()], FILES);
  assert.deepEqual(b.calls, ['skipWaiting']);
});

test('install fails as a whole when one kept file cannot be fetched, so an old copy is never swapped for one with a hole in it', async () => {
  const b = browser({ down: ['/static/app.js'] });
  await assert.rejects(b.fire('install'), TypeError);
  assert.deepEqual(b.calls, []);
});

test('activate removes the older copies of this site and nothing else, then takes the open pages over', async () => {
  const b = browser({ kept: { 'claim-navigator-old': {}, 'claim-navigator-v1': { '/': reply('kept') }, 'claim-navigator-': {}, 'somebody-elses-cache': {}, 'v1': {} } });
  await b.fire('activate');
  assert.deepEqual([...b.store.keys()].sort(), ['claim-navigator-v1', 'somebody-elses-cache', 'v1']);
  assert.deepEqual([...b.store.get('claim-navigator-v1').keys()], ['/']);
  assert.deepEqual(b.calls, ['claim']);
});

test('a kept address is answered from the copy, with no request to the network, whatever the query', async () => {
  const b = browser();
  await b.fire('install');
  b.asked.length = 0;
  for (const [url, path] of [['/', '/'], ['/?lang=hi', '/'], ['/privacy', '/privacy'], ['/privacy?lang=hi', '/privacy'], ['/static/app.js', '/static/app.js'], ['/static/style.css?x=1#y', '/static/style.css']]) {
    const answer = b.ask(ORIGIN + url);
    assert.ok(answer, `${url} is answered by the worker`);
    assert.equal((await answer).text, `network ${path}`, 'the copy made at install');
  }
  assert.deepEqual(b.asked, []);
});

test('a kept address that the browser has dropped from its copy is fetched from the network, and is not written back', async () => {
  const b = browser({ kept: { 'claim-navigator-v1': {} } });
  const answer = b.ask(`${ORIGIN}/static/app.js`);
  assert.equal((await answer).text, 'network /static/app.js');
  assert.deepEqual(b.asked, ['/static/app.js']);
  assert.deepEqual(b.writes, []);
});

test('only a plain GET of a kept address on this site is touched: the API, the worker itself, other files, other methods and other sites go to the network as if there were no worker', async () => {
  const b = browser();
  await b.fire('install');
  for (const url of ['/api/ask', '/api/intake', '/api/route', '/api/features', '/sw.js', '/static/other.js', '/static/extras/voice/voice-input.js', '/nothing', '/privacy/', '/static/app.js/'])
    assert.equal(b.ask(ORIGIN + url), null, url);
  assert.equal(b.ask(`${ORIGIN}/`, { method: 'POST' }), null, 'POST');
  assert.equal(b.ask(`${ORIGIN}/static/app.js`, { method: 'HEAD' }), null, 'HEAD');
  assert.equal(b.ask('https://elsewhere.example/static/app.js'), null, 'another site with a kept path');
  assert.equal(b.ask('http://site.example/static/app.js'), null, 'the same name over another scheme');
});

test('the copy is written at install and at no other time, and holds only the kept addresses', async () => {
  const b = browser();
  await b.fire('install');
  const after = b.writes.length;
  for (const url of ['/', '/api/ask', '/static/app.js', '/elsewhere']) await b.ask(ORIGIN + url);
  assert.equal(b.writes.length, after);
  assert.deepEqual(b.writes.map(([, u]) => u), FILES);
});

test('the script itself never writes an answer into the copy, never reads a page or its storage, and never sends anything anywhere', () => {
  assert.doesNotMatch(SOURCE, /\.(put|add)\(/, 'only addAll, at install');
  assert.doesNotMatch(SOURCE, /localStorage|sessionStorage|indexedDB|cookie|document\.|postMessage|XMLHttpRequest|sendBeacon|importScripts|eval\(|new Function/);
  assert.equal([...SOURCE.matchAll(/\bfetch\(/g)].length, 1, 'one fetch: the fall-back when the copy lacks a kept address');
});

test('the script is plain JavaScript of 2017 or older: no module, no optional chaining, no spread of objects, no top-level await', () => {
  assert.doesNotMatch(SOURCE, /^\s*(import|export)\s/m);
  assert.doesNotMatch(SOURCE, /\?\.|\?\?|\.\.\.\w|\bawait\b|\bclass\b|#\w+\s*[=;(]/);
});

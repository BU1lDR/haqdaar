// The two requests the browser makes, against a fake fetch. The real server is checked by the Python integration test.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createApi, langOf, VoiceApiError, CODES } from '../../../static/extras/voice/upload.js';

const json = (status, body) => ({ ok: status >= 200 && status < 300, status, json: async () => body });
const notJson = (status) => ({ ok: status >= 200 && status < 300, status, json: async () => { throw new SyntaxError('Unexpected token <'); } });

function fakeFetch(reply) {
  const calls = [];
  const fetch = async (url, init) => {
    calls.push({ url, init });
    if (reply instanceof Error) throw reply;
    return reply;
  };
  fetch.calls = calls;
  return fetch;
}

const wav = new Uint8Array([1, 2, 3]);
const failsWith = (code) => (error) => {
  assert.ok(error instanceof VoiceApiError, `expected a VoiceApiError, got ${error}`);
  assert.equal(error.code, code);
  return true;
};

test('transcribe posts the bytes with the consent header and nothing ambient', async () => {
  const fetch = fakeFetch(json(200, { transcript: 'namaste', seconds: 1, lang: 'hi' }));
  const signal = new AbortController().signal;
  const text = await createApi({ fetch }).transcribe(wav, { lang: 'hi', signal });
  assert.equal(text, 'namaste');
  assert.equal(fetch.calls.length, 1);
  const { url, init } = fetch.calls[0];
  assert.equal(url, '/api/voice/transcribe?lang=hi');
  assert.equal(init.method, 'POST');
  assert.deepEqual(init.headers, { 'Content-Type': 'audio/wav', 'X-Consent': '1' });
  assert.equal(init.body, wav);
  assert.equal(init.signal, signal);
  assert.equal(init.credentials, 'omit');
  assert.equal(init.cache, 'no-store');
});

test('the language is hi or en and nothing else is ever sent', async () => {
  for (const [given, sent] of [['en', 'en'], ['hi', 'hi'], ['EN', 'en'], [' en ', 'en'], ['fr', 'hi'], ['', 'hi'], [undefined, 'hi'], ['hi&x=1', 'hi'], [{}, 'hi']]) {
    const fetch = fakeFetch(json(200, { transcript: 'x' }));
    await createApi({ fetch }).transcribe(wav, { lang: given });
    assert.equal(fetch.calls[0].url, `/api/voice/transcribe?lang=${sent}`, `for ${JSON.stringify(given)}`);
    assert.equal(langOf(given), sent);
  }
});

test('the base address can be changed, and a trailing slash does not double up', async () => {
  for (const base of ['/voice', '/voice/', '/voice//']) {
    const fetch = fakeFetch(json(200, { transcript: 'x' }));
    await createApi({ base, fetch }).transcribe(wav, { lang: 'hi' });
    assert.equal(fetch.calls[0].url, '/voice/transcribe?lang=hi');
  }
});

test('the transcript is returned exactly as sent, empty or padded; the caller decides what it means', async () => {
  for (const transcript of ['', '  namaste \n']) {
    assert.equal(await createApi({ fetch: fakeFetch(json(200, { transcript })) }).transcribe(wav, {}), transcript);
  }
});

test('every code the server can send is passed on as that code', async () => {
  assert.deepEqual([...CODES].sort(), ['bad_audio', 'bad_request', 'consent_required', 'rate_limited', 'too_large', 'too_long', 'upstream_error', 'voice_off']);
  for (const code of CODES) {
    const reply = json(400, { error: { code, message: 'server text that must not reach the screen' } });
    await assert.rejects(createApi({ fetch: fakeFetch(reply) }).transcribe(wav, {}), failsWith(code));
  }
});

test('anything else from the server is a generic server error', async () => {
  const replies = [
    json(400, { error: { code: 'something_new' } }),
    json(500, { error: { code: 42 } }),
    json(500, { error: 'boom' }),
    json(500, {}),
    json(500, null),
    json(500, 'text'),
    notJson(502), // a proxy's HTML error page
    json(200, {}),
    json(200, { transcript: 42 }),
    json(200, { transcript: null }),
    json(200, null),
    notJson(200),
  ];
  for (const reply of replies) {
    await assert.rejects(createApi({ fetch: fakeFetch(reply) }).transcribe(wav, {}), failsWith('server_error'), JSON.stringify(reply));
  }
});

test('inherited object keys are not codes', async () => {
  for (const code of ['constructor', 'toString', '__proto__', 'hasOwnProperty']) {
    await assert.rejects(createApi({ fetch: fakeFetch(json(400, { error: { code } })) }).transcribe(wav, {}), failsWith('server_error'));
  }
});

test('a failed or aborted request is a network error', async () => {
  for (const error of [new TypeError('Failed to fetch'), Object.assign(new Error('aborted'), { name: 'AbortError' })]) {
    await assert.rejects(createApi({ fetch: fakeFetch(error) }).transcribe(wav, {}), failsWith('network'));
  }
});

test('the error holds a code and no text from the server', () => {
  const error = new VoiceApiError('voice_off');
  assert.ok(error instanceof Error);
  assert.equal(error.name, 'VoiceApiError');
  assert.equal(error.code, 'voice_off');
  assert.equal(error.message, 'voice_off');
});

test('enabled asks the status route and reads only a real true', async () => {
  const fetch = fakeFetch(json(200, { enabled: true }));
  assert.equal(await createApi({ fetch }).enabled(), true);
  const { url, init } = fetch.calls[0];
  assert.equal(url, '/api/voice/status');
  assert.equal(init.method ?? 'GET', 'GET');
  assert.equal(init.body, undefined);
  assert.equal(init.credentials, 'omit');
  assert.equal(init.cache, 'no-store');
  assert.equal(init.headers, undefined);
});

test('enabled is false for anything but a clear yes', async () => {
  const replies = [
    json(200, { enabled: false }),
    json(200, { enabled: 'true' }),
    json(200, { enabled: 1 }),
    json(200, {}),
    json(200, null),
    json(404, { enabled: true }), // the routes do not exist while the feature is off
    json(503, { enabled: true }),
    notJson(200),
    new TypeError('Failed to fetch'),
  ];
  for (const reply of replies) {
    assert.equal(await createApi({ fetch: fakeFetch(reply) }).enabled(), false, String(JSON.stringify(reply)));
  }
});

test('enabled uses the base address too', async () => {
  const fetch = fakeFetch(json(200, { enabled: true }));
  await createApi({ base: '/v/', fetch }).enabled();
  assert.equal(fetch.calls[0].url, '/v/status');
});

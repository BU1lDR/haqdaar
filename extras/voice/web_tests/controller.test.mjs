// The control's state machine, driven with a manual clock and a recorder and api whose answers the test decides.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createController, formatTime, MAX_MS, SEND_TIMEOUT_MS } from '../../../static/extras/voice/controller.js';
import { MAX_SECONDS } from '../../../static/extras/voice/wav.js';
import { VoiceApiError } from '../../../static/extras/voice/upload.js';
import { fakeApi, fakeClock, fakeRecorder, settle } from './helpers.mjs';

const WAV = new Uint8Array([82, 73, 70, 70]);
const coded = (code) => Object.assign(new Error(code), { code });
const at = (phase, message = null, text = '', elapsedMs = 0) => ({ phase, message, text, elapsedMs });

function rig({ obeysAbort, ...options } = {}) {
  const clock = fakeClock();
  const recorder = fakeRecorder();
  const api = fakeApi({ obeysAbort });
  const changes = [];
  const used = [];
  const controller = createController({ clock, recorder, api, onChange: (state) => changes.push(state), onUse: (text) => used.push(text), ...options });
  return { controller, clock, recorder, api, changes, used };
}

async function toConsent(r) { const done = r.controller.check(); r.api.checks[0].resolve(true); await done; }
async function toIdle(r) { await toConsent(r); r.controller.agree(); }
async function toRecording(r) { await toIdle(r); const done = r.controller.start(); r.recorder.starts[0].resolve(); await done; }
async function toProcessing(r, ms = 2000) { await toRecording(r); await r.clock.advance(ms); r.controller.stop(); await settle(); }
async function toUploading(r, ms) { await toProcessing(r, ms); r.recorder.stops[0].resolve(WAV); await settle(); }
async function toReview(r, text = 'namaste') { await toUploading(r); r.api.sends[0].resolve(text); await settle(); }

// asking and consent

test('it starts by checking, and a yes from the server asks for consent', async () => {
  const r = rig();
  assert.deepEqual(r.controller.state, at('checking'));
  await toConsent(r);
  assert.deepEqual(r.controller.state, at('consent'));
  assert.equal(r.api.checks.length, 1);
});

test('a no from the server switches the control off for good', async () => {
  const r = rig();
  const done = r.controller.check();
  r.api.checks[0].resolve(false);
  await done;
  assert.deepEqual(r.controller.state, at('off', 'voice_off'));
  r.controller.agree();
  await r.controller.start();
  assert.deepEqual(r.recorder.log, []);
  assert.equal(r.controller.state.phase, 'off');
});

test('check does nothing once the first answer is in', async () => {
  const r = rig();
  await toConsent(r);
  r.controller.check(); // not awaited: if it did ask again, it would wait for an answer that never comes
  await settle();
  assert.equal(r.api.checks.length, 1);
  assert.equal(r.controller.state.phase, 'consent');
});

test('nothing records before the user agrees, and only agreeing moves on', async () => {
  const r = rig();
  await r.controller.start();
  r.controller.agree();
  assert.equal(r.controller.state.phase, 'checking');
  await toConsent(r);
  await r.controller.start();
  assert.deepEqual(r.recorder.log, []);
  assert.equal(r.controller.state.phase, 'consent');
  r.controller.agree();
  assert.equal(r.controller.state.phase, 'idle');
});

// recording

test('start opens the microphone, then records with the timer at zero', async () => {
  const r = rig();
  await toIdle(r);
  const started = r.controller.start();
  assert.equal(r.controller.state.phase, 'starting');
  assert.deepEqual(r.recorder.log, ['start']);
  r.recorder.starts[0].resolve();
  await started;
  assert.deepEqual(r.controller.state, at('recording'));
});

test('the timer is refreshed every quarter of a second and follows the clock', async () => {
  const r = rig();
  await toRecording(r);
  await r.clock.advance(249);
  assert.equal(r.controller.state.elapsedMs, 0);
  await r.clock.advance(51);
  assert.equal(r.controller.state.elapsedMs, 250);
  await r.clock.advance(300);
  assert.equal(r.controller.state.elapsedMs, 500);
  await r.clock.advance(2400);
  assert.equal(r.controller.state.elapsedMs, 3000);
});

test('a second start while recording is ignored', async () => {
  const r = rig();
  await toRecording(r);
  await r.controller.start();
  assert.deepEqual(r.recorder.log, ['start']);
});

test('the cap stops the recording at 60 seconds and not a moment before', async () => {
  const r = rig();
  await toRecording(r);
  await r.clock.advance(59_999);
  assert.equal(r.controller.state.phase, 'recording');
  assert.deepEqual(r.recorder.log, ['start']);
  await r.clock.advance(1);
  assert.equal(r.controller.state.phase, 'processing');
  assert.deepEqual(r.recorder.log, ['start', 'stop']);
});

test('the cap is the same as the encoder\'s cap', () => {
  assert.equal(MAX_MS, MAX_SECONDS * 1000);
});

test('a second stop is ignored', async () => {
  const r = rig();
  await toProcessing(r);
  await r.controller.stop();
  assert.deepEqual(r.recorder.log, ['start', 'stop']);
});

test('stopping clears the timers, and the timer display stops moving', async () => {
  const r = rig();
  await toProcessing(r);
  assert.equal(r.clock.pending, 0);
  await r.clock.advance(1000);
  assert.deepEqual(r.controller.state, at('processing'));
});

test('a recording under half a second is thrown away without being sent', async () => {
  const r = rig();
  await toRecording(r);
  await r.clock.advance(499);
  await r.controller.stop();
  assert.deepEqual(r.recorder.log, ['start', 'cancel']);
  assert.equal(r.api.sends.length, 0);
  assert.deepEqual(r.controller.state, at('idle', 'too_short'));
  assert.equal(r.clock.pending, 0);
});

test('half a second is long enough', async () => {
  const r = rig();
  await toRecording(r);
  await r.clock.advance(500);
  r.controller.stop();
  assert.deepEqual(r.recorder.log, ['start', 'stop']);
});

test('a microphone that cannot be used returns to idle with the reason', async () => {
  for (const code of ['mic_denied', 'mic_missing', 'mic_failed', 'unsupported']) {
    const r = rig();
    await toIdle(r);
    const started = r.controller.start();
    r.recorder.starts[0].reject(coded(code));
    await started;
    assert.deepEqual(r.controller.state, at('idle', code), code);
    assert.equal(r.clock.pending, 0, code);
  }
});

test('an unknown microphone failure gets the general microphone message', async () => {
  for (const error of [new Error('boom'), coded('not_a_code'), coded('constructor'), 'text', null, undefined]) {
    const r = rig();
    await toIdle(r);
    const started = r.controller.start();
    r.recorder.starts[0].reject(error);
    await started;
    assert.equal(r.controller.state.message, 'mic_failed', String(error));
  }
});

test('a recording that cannot be read returns to idle with the reason', async () => {
  for (const [error, message] of [[coded('decode_failed'), 'decode_failed'], [coded('unsupported'), 'unsupported'], [new Error('boom'), 'decode_failed'], [coded('constructor'), 'decode_failed']]) {
    const r = rig();
    await toProcessing(r);
    r.recorder.stops[0].reject(error);
    await settle();
    assert.deepEqual(r.controller.state, at('idle', message), String(error));
    assert.equal(r.api.sends.length, 0);
  }
});

// sending

test('stop sends what the recorder returns, in the language asked for at that moment, and ends in review', async () => {
  let language = 'hi';
  const r = rig({ lang: () => language });
  await toRecording(r);
  await r.clock.advance(2000);
  language = 'en';
  const stopped = r.controller.stop();
  assert.deepEqual(r.controller.state, at('processing'));
  assert.deepEqual(r.recorder.log, ['start', 'stop']);
  r.recorder.stops[0].resolve(WAV);
  await settle();
  assert.equal(r.api.sends.length, 1);
  assert.equal(r.api.sends[0].wav, WAV);
  assert.equal(r.api.sends[0].lang, 'en');
  assert.ok(r.api.sends[0].signal instanceof AbortSignal);
  r.api.sends[0].resolve('namaste duniya');
  await stopped;
  assert.deepEqual(r.controller.state, at('review', null, 'namaste duniya'));
  assert.equal(r.clock.pending, 0);
});

test('the language defaults to Hindi', async () => {
  const r = rig();
  await toUploading(r);
  assert.equal(r.api.sends[0].lang, 'hi');
});

test('an error from the speech service returns to idle with its code', async () => {
  for (const code of ['bad_request', 'consent_required', 'bad_audio', 'too_long', 'too_large', 'rate_limited', 'upstream_error', 'network', 'server_error']) {
    const r = rig();
    await toUploading(r);
    r.api.sends[0].reject(new VoiceApiError(code));
    await settle();
    assert.deepEqual(r.controller.state, at('idle', code), code);
    assert.equal(r.clock.pending, 0, code);
  }
});

test('a failure that is not an api error is a general server error', async () => {
  const r = rig();
  await toUploading(r);
  r.api.sends[0].reject(new TypeError('x'));
  await settle();
  assert.deepEqual(r.controller.state, at('idle', 'server_error'));
});

test('the server saying voice is off switches the control off', async () => {
  const r = rig();
  await toUploading(r);
  r.api.sends[0].reject(new VoiceApiError('voice_off'));
  await settle();
  assert.deepEqual(r.controller.state, at('off', 'voice_off'));
  assert.equal(r.clock.pending, 0);
});

test('a transcript with nothing in it is reported and not shown for review', async () => {
  for (const text of ['', '   ', '\n\t ']) {
    const r = rig();
    await toUploading(r);
    r.api.sends[0].resolve(text);
    await settle();
    assert.deepEqual(r.controller.state, at('idle', 'empty'), JSON.stringify(text));
  }
});

test('a request that takes more than 45 seconds is cancelled and reported as a timeout', async () => {
  const r = rig();
  await toUploading(r);
  const { signal } = r.api.sends[0];
  await r.clock.advance(44_999);
  assert.equal(signal.aborted, false);
  assert.equal(r.controller.state.phase, 'processing');
  await r.clock.advance(1);
  assert.equal(signal.aborted, true);
  assert.deepEqual(r.controller.state, at('idle', 'timeout'));
  assert.equal(r.clock.pending, 0);
});

// cancel

test('cancel while the microphone is starting releases it, even if it opens afterwards', async () => {
  const r = rig();
  await toIdle(r);
  const started = r.controller.start();
  r.controller.cancel();
  assert.deepEqual(r.controller.state, at('idle'));
  assert.deepEqual(r.recorder.log, ['start', 'cancel']);
  r.recorder.starts[0].resolve();
  await started;
  assert.deepEqual(r.controller.state, at('idle'));
  assert.deepEqual(r.recorder.log, ['start', 'cancel', 'cancel']);
  assert.equal(r.clock.pending, 0);
});

test('a late microphone answer from a cancelled start does not touch a newer recording', async () => {
  for (const phase of ['starting', 'recording', 'processing']) {
    const r = rig();
    await toIdle(r);
    const first = r.controller.start();
    r.controller.cancel();
    const second = r.controller.start();
    if (phase !== 'starting') {
      r.recorder.starts[1].resolve();
      await second;
    }
    if (phase === 'processing') {
      await r.clock.advance(2000);
      r.controller.stop();
    }
    const before = [...r.recorder.log];
    r.recorder.starts[0].resolve();
    await first;
    assert.deepEqual(r.recorder.log, before, phase);
    assert.equal(r.controller.state.phase, phase, phase);
    if (phase === 'starting') {
      r.recorder.starts[1].resolve();
      await second;
      assert.deepEqual(r.controller.state, at('recording'));
    }
  }
});

test('cancel while recording releases the microphone and stops the timer', async () => {
  const r = rig();
  await toRecording(r);
  await r.clock.advance(2000);
  r.controller.cancel();
  assert.deepEqual(r.controller.state, at('idle'));
  assert.deepEqual(r.recorder.log, ['start', 'cancel']);
  assert.equal(r.clock.pending, 0);
  assert.equal(r.api.sends.length, 0);
});

test('cancel while the recording is being prepared sends nothing', async () => {
  const r = rig();
  await toProcessing(r);
  r.controller.cancel();
  r.recorder.stops[0].resolve(WAV);
  await settle();
  assert.equal(r.api.sends.length, 0);
  assert.deepEqual(r.controller.state, at('idle'));
});

test('a failure of a cancelled start or of a cancelled preparation is not shown', async () => {
  const early = rig();
  await toIdle(early);
  const started = early.controller.start();
  early.controller.cancel();
  early.recorder.starts[0].reject(coded('mic_denied'));
  await started;
  assert.deepEqual(early.controller.state, at('idle'));

  const late = rig();
  await toProcessing(late);
  late.controller.cancel();
  late.recorder.stops[0].reject(coded('decode_failed'));
  await settle();
  assert.deepEqual(late.controller.state, at('idle'));
});

test('cancel while uploading aborts the request and ignores any answer', async () => {
  const r = rig();
  await toUploading(r);
  const { signal } = r.api.sends[0];
  r.controller.cancel();
  assert.equal(signal.aborted, true);
  assert.equal(r.clock.pending, 0);
  assert.deepEqual(r.recorder.log, ['start', 'stop']);
  r.api.sends[0].resolve('late text');
  await settle();
  assert.deepEqual(r.controller.state, at('idle'));
});

test('an answer that was already on its way when the user cancelled is ignored', async () => {
  const r = rig({ obeysAbort: false });
  await toUploading(r);
  r.controller.cancel();
  r.api.sends[0].resolve('late text');
  await settle();
  assert.deepEqual(r.controller.state, at('idle'));
  assert.equal(r.used.length, 0);
});

test('an answer or an error that arrives after the timeout is ignored', async () => {
  for (const settleWith of [(send) => send.resolve('late text'), (send) => send.reject(new VoiceApiError('upstream_error'))]) {
    const r = rig({ obeysAbort: false });
    await toUploading(r);
    await r.clock.advance(SEND_TIMEOUT_MS);
    assert.deepEqual(r.controller.state, at('idle', 'timeout'));
    settleWith(r.api.sends[0]);
    await settle();
    assert.deepEqual(r.controller.state, at('idle', 'timeout'));
  }
});

test('cancel in review throws the text away', async () => {
  const r = rig();
  await toReview(r);
  r.controller.cancel();
  assert.deepEqual(r.controller.state, at('idle'));
});

test('cancel does nothing when nothing is under way, and does not lose a pending check', async () => {
  const r = rig();
  const checked = r.controller.check();
  r.controller.cancel();
  assert.equal(r.controller.state.phase, 'checking');
  r.api.checks[0].resolve(true);
  await checked;
  assert.equal(r.controller.state.phase, 'consent');
  r.controller.cancel();
  assert.equal(r.controller.state.phase, 'consent');
  r.controller.agree();
  const before = r.changes.length;
  r.controller.cancel();
  assert.equal(r.changes.length, before);
  assert.deepEqual(r.recorder.log, []);
});

test('answers from a cancelled recording do not leak into the next one', async () => {
  const r = rig();
  await toUploading(r);
  r.controller.cancel();
  const started = r.controller.start();
  r.recorder.starts[1].resolve();
  await started;
  r.api.sends[0].resolve('old text');
  await settle();
  assert.deepEqual(r.controller.state, at('recording'));
});

// review

test('edit changes the text during review and nowhere else', async () => {
  const r = rig();
  await toIdle(r);
  r.controller.edit('not now');
  assert.deepEqual(r.controller.state, at('idle'));
  await toReview(r, 'namaste');
  r.controller.edit('namaste, SBI');
  assert.deepEqual(r.controller.state, at('review', null, 'namaste, SBI'));
});

test('edit keeps the text exactly as typed, spaces included, and turns anything else into text', async () => {
  const r = rig();
  await toReview(r, 'namaste');
  r.controller.edit('namaste ');
  assert.equal(r.controller.state.text, 'namaste ');
  r.controller.edit(42);
  assert.equal(r.controller.state.text, '42');
});

test('the review shows the transcript exactly as the speech service returned it', async () => {
  const r = rig();
  await toReview(r, '  namaste \n');
  assert.equal(r.controller.state.text, '  namaste \n');
});

test('use hands the edited text to the host, then returns to idle with a notice', async () => {
  const r = rig();
  await toReview(r, 'namaste');
  r.controller.edit('  papa guzar gaye  ');
  r.controller.use();
  assert.deepEqual(r.used, ['papa guzar gaye']);
  assert.deepEqual(r.controller.state, at('idle', 'used'));
});

test('the host is told about the text only once the control is back at idle', async () => {
  const seen = [];
  const r = rig({ onUse: () => seen.push(r.controller.state) });
  await toReview(r, 'namaste');
  r.controller.use();
  assert.deepEqual(seen, [at('idle', 'used')]);
});

test('use with no text does nothing', async () => {
  const r = rig();
  await toReview(r);
  r.controller.edit('   ');
  r.controller.use();
  assert.deepEqual(r.used, []);
  assert.equal(r.controller.state.phase, 'review');
});

test('use is ignored outside review', async () => {
  const r = rig();
  await toIdle(r);
  r.controller.use();
  assert.deepEqual(r.used, []);
  assert.deepEqual(r.controller.state, at('idle'));
});

test('a new recording clears the old message', async () => {
  const r = rig();
  await toUploading(r);
  r.api.sends[0].resolve('');
  await settle();
  assert.equal(r.controller.state.message, 'empty');
  const started = r.controller.start();
  assert.deepEqual(r.controller.state, at('starting'));
  r.recorder.starts[1].resolve();
  await started;
});

// leaving the page

test('destroy while recording releases the microphone and stops the timer', async () => {
  const r = rig();
  await toRecording(r);
  r.controller.destroy();
  assert.deepEqual(r.recorder.log, ['start', 'cancel']);
  assert.equal(r.clock.pending, 0);
});

test('destroying twice releases the microphone once', async () => {
  const r = rig();
  await toRecording(r);
  r.controller.destroy();
  r.controller.destroy();
  assert.deepEqual(r.recorder.log, ['start', 'cancel']);
});

test('destroy while the microphone is starting releases it, even if it opens afterwards', async () => {
  const r = rig();
  await toIdle(r);
  const started = r.controller.start();
  r.controller.destroy();
  assert.deepEqual(r.recorder.log, ['start', 'cancel']);
  const before = r.changes.length;
  r.recorder.starts[0].resolve();
  await started;
  assert.deepEqual(r.recorder.log, ['start', 'cancel', 'cancel']);
  assert.equal(r.changes.length, before);
  assert.equal(r.clock.pending, 0);
});

test('destroy while uploading aborts the request, and a late answer changes nothing', async () => {
  const r = rig();
  await toUploading(r);
  const { signal } = r.api.sends[0];
  r.controller.destroy();
  assert.equal(signal.aborted, true);
  assert.equal(r.clock.pending, 0);
  const before = r.changes.length;
  r.api.sends[0].resolve('late text');
  await settle();
  assert.equal(r.changes.length, before);
});

test('destroy before the first answer, and the answer changes nothing', async () => {
  const r = rig();
  const checked = r.controller.check();
  r.controller.destroy();
  r.api.checks[0].resolve(true);
  await checked;
  assert.equal(r.controller.state.phase, 'checking');
  assert.equal(r.changes.length, 0);
});

// the rest

test('every change is a new state object, and old ones are left alone', async () => {
  const r = rig();
  const first = r.controller.state;
  await toConsent(r);
  assert.deepEqual(first, at('checking'));
  assert.notEqual(r.controller.state, first);
  assert.equal(r.changes.at(-1), r.controller.state);
});

test('with no clock given it uses real time, and cancel stops it', async (t) => {
  const recorder = fakeRecorder();
  const api = fakeApi();
  const controller = createController({ recorder, api });
  t.after(() => controller.destroy()); // a failed assertion must not leave real timers running
  const checked = controller.check();
  api.checks[0].resolve(true);
  await checked;
  controller.agree();
  const started = controller.start();
  recorder.starts[0].resolve();
  await started;
  await new Promise((resolve) => setTimeout(resolve, 400));
  assert.ok(controller.state.elapsedMs > 0, 'the timer should have moved');
  controller.cancel();
  const frozen = controller.state;
  await new Promise((resolve) => setTimeout(resolve, 600));
  assert.equal(controller.state, frozen, 'nothing should move after cancel');
});

test('formatTime shows whole minutes and seconds, rounding down', () => {
  assert.equal(formatTime(0), '0:00');
  assert.equal(formatTime(999), '0:00');
  assert.equal(formatTime(1000), '0:01');
  assert.equal(formatTime(59_999), '0:59');
  assert.equal(formatTime(60_000), '1:00');
  assert.equal(formatTime(61_000), '1:01');
});

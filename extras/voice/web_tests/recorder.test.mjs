// The microphone, driven with a browser whose answers the test decides: a stream, a recorder and an audio context.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRecorder } from '../../../static/extras/voice/recorder.js';
import { encodeWav, mixToMono, RATE } from '../../../static/extras/voice/wav.js';
import { deferred, settle } from './helpers.mjs';

const named = (name) => Object.assign(new Error(name), { name });

// One microphone stream whose tracks count how often they were stopped (one track unless the test asks for more).
function fakeStream(count = 1) {
  const tracks = Array.from({ length: count }, () => ({ stops: 0, stop() { this.stops++; } }));
  return { track: tracks[0], tracks, getTracks: () => tracks };
}

const decoded = (channels, sampleRate = RATE) => ({
  sampleRate,
  numberOfChannels: channels.length,
  length: channels[0].length,
  getChannelData: (i) => channels[i],
});

// opens: every getUserMedia call, settled by the test. made: every recorder built. decodes: every decode, settled by the test.
// parts: what each recorder hands over when it stops, one list per recorder, in the order they are built.
function rig({ constructFails = null, startFails = null, stopFails = null, parts = [], ...replaced } = {}) {
  const opens = [];
  const made = [];
  const contexts = [];
  const decodes = [];
  const mediaDevices = {
    getUserMedia(constraints) {
      const d = deferred();
      opens.push({ constraints, ...d });
      return d.promise;
    },
  };
  class Recorder {
    constructor(stream) {
      if (constructFails) throw named(constructFails);
      this.stream = stream;
      this.state = 'inactive';
      this.parts = parts[made.length] ?? ['ab', 'cd'];
      made.push(this);
    }
    start() {
      if (startFails) throw named(startFails);
      this.state = 'recording';
    }
    stop() {
      if (stopFails) throw named(stopFails);
      if (this.state === 'inactive') throw named('InvalidStateError');
      this.end();
    }
    // Like the browser: the data and the stop event come a moment later. end() alone is a recorder that stopped by itself.
    end() {
      this.state = 'inactive';
      setImmediate(() => {
        for (const part of this.parts) this.ondataavailable?.({ data: new Blob([part]) });
        this.onstop?.();
      });
    }
  }
  class Context {
    constructor(...args) { contexts.push(args); }
    decodeAudioData(buffer) {
      const d = deferred();
      decodes.push({ buffer, ...d });
      return d.promise;
    }
  }
  const recorder = createRecorder({ mediaDevices, Recorder, Context, ...replaced });
  return { recorder, opens, made, contexts, decodes };
}

async function toRecording(r, n = 0, stream = fakeStream()) {
  const started = r.recorder.start();
  r.opens[n].resolve(stream);
  await started;
  return stream;
}

// starting

test('start asks for audio only and starts a recorder on the stream it is given', async () => {
  const r = rig();
  const started = r.recorder.start();
  assert.deepEqual(r.opens.map((open) => open.constraints), [{ audio: true }]);
  const stream = fakeStream();
  r.opens[0].resolve(stream);
  await started;
  assert.equal(r.made.length, 1);
  assert.equal(r.made[0].stream, stream);
  assert.equal(r.made[0].state, 'recording');
  assert.equal(typeof r.made[0].ondataavailable, 'function', 'it listens for the recorded data');
  assert.equal(typeof r.made[0].onstop, 'function', 'it listens for the recorder stopping');
  assert.equal(stream.track.stops, 0);
});

test('a browser without the microphone, recorder or audio-context API cannot record', async () => {
  for (const replaced of [{ mediaDevices: null }, { mediaDevices: {} }, { Recorder: null }, { Context: null }]) {
    const label = Object.keys(replaced).join();
    const r = rig(replaced);
    const started = r.recorder.start();
    assert.equal(r.opens.length, 0, `${label}: refused before the microphone is asked for`);
    await assert.rejects(started, { code: 'unsupported' }, label);
  }
});

test('a microphone that cannot be opened is reported by its reason', async () => {
  const cases = [
    ['NotAllowedError', 'mic_denied'], ['SecurityError', 'mic_denied'],
    ['NotFoundError', 'mic_missing'], ['OverconstrainedError', 'mic_missing'],
    ['NotReadableError', 'mic_failed'], ['AbortError', 'mic_failed'], ['TypeError', 'mic_failed'],
    ['constructor', 'mic_failed'], ['toString', 'mic_failed'], ['__proto__', 'mic_failed'], ['', 'mic_failed'],
  ];
  for (const [name, code] of cases) {
    const r = rig();
    const started = r.recorder.start();
    r.opens[0].reject(named(name));
    await assert.rejects(started, { code }, name);
  }
  for (const odd of [undefined, null, 'text', 42]) {
    const r = rig();
    const started = r.recorder.start();
    r.opens[0].reject(odd);
    await assert.rejects(started, { code: 'mic_failed' }, String(odd));
  }
});

test('a recorder that cannot be built or started lets go of the microphone and says why', async () => {
  for (const where of ['constructFails', 'startFails']) {
    for (const [name, code] of [['NotSupportedError', 'unsupported'], ['InvalidStateError', 'mic_failed'], ['TypeError', 'mic_failed']]) {
      const r = rig({ [where]: name });
      const stream = fakeStream();
      const started = r.recorder.start();
      r.opens[0].resolve(stream);
      await assert.rejects(started, { code }, `${where} ${name}`);
      assert.equal(stream.track.stops, 1, `${where} ${name}`);
    }
  }
});

test('starting again lets go of the earlier microphone first', async () => {
  const r = rig();
  const first = await toRecording(r, 0);
  const second = await toRecording(r, 1);
  assert.equal(first.track.stops, 1);
  assert.equal(r.made[0].state, 'inactive');
  assert.equal(r.made[1].state, 'recording');
  assert.equal(second.track.stops, 0);
});

// cancel

test('cancel while recording stops the recorder and lets go of the microphone, once', async () => {
  const r = rig();
  const stream = await toRecording(r);
  r.recorder.cancel();
  assert.equal(r.made[0].state, 'inactive');
  assert.equal(stream.track.stops, 1);
  r.recorder.cancel();
  await settle();
  assert.equal(stream.track.stops, 1);
  assert.equal(r.decodes.length, 0);
});

test('cancel lets go of every track of the stream', async () => {
  const r = rig();
  const stream = await toRecording(r, 0, fakeStream(2));
  r.recorder.cancel();
  assert.deepEqual(stream.tracks.map((track) => track.stops), [1, 1]);
});

test('cancel after the recorder stopped by itself still lets go of the microphone', async () => {
  const r = rig();
  const stream = await toRecording(r);
  r.made[0].end(); // the microphone was unplugged
  await settle();
  assert.doesNotThrow(() => r.recorder.cancel());
  assert.equal(stream.track.stops, 1);
});

test('cancel does not throw when the recorder will not stop, and the microphone is still let go', async () => {
  const r = rig({ stopFails: 'InvalidStateError' });
  const stream = await toRecording(r);
  assert.doesNotThrow(() => r.recorder.cancel());
  assert.equal(stream.track.stops, 1);
});

test('cancel with nothing recording does nothing', async () => {
  const r = rig();
  r.recorder.cancel();
  const stream = await toRecording(r);
  const stopped = r.recorder.stop();
  await settle();
  r.decodes[0].resolve(decoded([Float32Array.of(0.5)]));
  await stopped;
  r.recorder.cancel(); // after a finished recording there is nothing left to let go of
  assert.equal(stream.track.stops, 1);
});

test('cancel while the microphone is opening lets go of it as soon as it opens', async () => {
  const r = rig();
  const started = r.recorder.start();
  r.recorder.cancel();
  const stream = fakeStream();
  r.opens[0].resolve(stream);
  await started; // it ends quietly: the control has already moved on
  assert.equal(stream.track.stops, 1);
  assert.equal(r.made.length, 0);
});

test('a late stream from a cancelled start is let go and does not touch a newer recording', async () => {
  for (const order of [[0, 1], [1, 0]]) {
    const r = rig();
    const first = r.recorder.start();
    r.recorder.cancel();
    const second = r.recorder.start();
    const streams = [fakeStream(), fakeStream()];
    for (const i of order) r.opens[i].resolve(streams[i]);
    await Promise.all([first, second]);
    assert.equal(streams[0].track.stops, 1, `old stream, order ${order}`);
    assert.equal(streams[1].track.stops, 0, `new stream, order ${order}`);
    assert.equal(r.made.length, 1, `order ${order}`);
    assert.equal(r.made[0].stream, streams[1], `order ${order}`);
    assert.equal(r.made[0].state, 'recording', `order ${order}`);
  }
});

test('what a cancelled recording was still delivering does not end up in the next one', async () => {
  const r = rig({ parts: [['old'], ['new']] });
  await toRecording(r, 0);
  r.recorder.cancel();
  await toRecording(r, 1);
  const stopped = r.recorder.stop();
  await settle();
  assert.equal(Buffer.from(r.decodes[0].buffer).toString(), 'new');
  r.decodes[0].resolve(decoded([Float32Array.of(0.5)]));
  await stopped;
});

// stopping

test('stop returns what was said as a 16 kHz mono WAV, after letting go of the microphone', async () => {
  const r = rig();
  const stream = await toRecording(r);
  const stopped = r.recorder.stop();
  await settle();
  assert.equal(stream.track.stops, 1, 'let go before the decode finishes');
  assert.deepEqual(r.contexts, [[1, 1, RATE]]);
  assert.equal(r.decodes.length, 1);
  assert.equal(Buffer.from(r.decodes[0].buffer).toString(), 'abcd', 'the parts, in the order they came');
  const left = Float32Array.of(0.5, -0.5, 0.25);
  const right = Float32Array.of(0.1, 0.1, 0.25);
  r.decodes[0].resolve(decoded([left, right]));
  assert.deepEqual(await stopped, encodeWav(mixToMono([left, right])));
  assert.equal(stream.track.stops, 1);
});

test('stop with nothing recording fails as an unreadable recording, and so does a second stop', async () => {
  const r = rig();
  await assert.rejects(r.recorder.stop(), { code: 'decode_failed' });
  await toRecording(r);
  const stopped = r.recorder.stop();
  await settle();
  r.decodes[0].resolve(decoded([Float32Array.of(0.5)]));
  await stopped;
  const again = assert.rejects(r.recorder.stop(), { code: 'decode_failed' }); // the handler goes on before the wait, or the rejection is reported as unhandled
  await settle();
  assert.equal(r.decodes.length, 1, 'a second stop decodes nothing');
  await again;
});

test('a recorder that will not stop fails as an unreadable recording; the microphone is let go and nothing is decoded', async () => {
  const r = rig({ stopFails: 'InvalidStateError' });
  const stream = await toRecording(r);
  await assert.rejects(r.recorder.stop(), { code: 'decode_failed' });
  assert.equal(r.decodes.length, 0);
  assert.equal(stream.track.stops, 1);
});

test('a recorder that stopped by itself (the microphone was unplugged) still hands over what it has', async () => {
  const r = rig();
  const stream = await toRecording(r);
  r.made[0].end();
  await settle();
  const stopped = r.recorder.stop();
  await settle();
  r.decodes[0].resolve(decoded([Float32Array.of(0.5)]));
  assert.deepEqual(await stopped, encodeWav(Float32Array.of(0.5)));
  assert.equal(stream.track.stops, 1);
});

test('a recording the browser cannot decode fails as an unreadable recording, and the microphone is let go', async () => {
  const r = rig();
  const stream = await toRecording(r);
  const stopped = r.recorder.stop();
  await settle();
  r.decodes[0].reject(named('EncodingError'));
  await assert.rejects(stopped, { code: 'decode_failed' });
  assert.equal(stream.track.stops, 1);
});

test('audio that did not come out at 16 kHz, or came out empty, is refused', async () => {
  for (const buffer of [decoded([Float32Array.of(0.5)], 8000), decoded([Float32Array.of(0.5)], 44100), decoded([Float32Array.of(0.5)], 48000), decoded([new Float32Array(0)])]) {
    const r = rig();
    await toRecording(r);
    const stopped = r.recorder.stop();
    await settle();
    r.decodes[0].resolve(buffer);
    await assert.rejects(stopped, { code: 'decode_failed' }, `${buffer.sampleRate} Hz, ${buffer.length} frames`);
  }
});

test('a recorder that delivered nothing is refused without asking the browser to decode', async () => {
  for (const parts of [[], ['']]) {
    const r = rig({ parts: [parts] });
    const stream = await toRecording(r);
    const stopped = assert.rejects(r.recorder.stop(), { code: 'decode_failed' }, JSON.stringify(parts));
    await settle();
    assert.equal(r.decodes.length, 0, JSON.stringify(parts));
    await stopped;
    assert.equal(stream.track.stops, 1);
  }
});

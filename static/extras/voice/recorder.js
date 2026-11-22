// The microphone: record, then hand back a 16 kHz mono WAV. No DOM in here, and the browser's own pieces are passed in,
// so a test can supply its own. Every failure is an Error with a .code that controller.js knows how to show.
import { encodeWav, mixToMono, RATE } from './wav.js';

// Why a microphone could not be opened, by the browser's error name. A Map, so a name like "constructor" finds nothing.
const OPEN_FAILURES = new Map([
  ['NotAllowedError', 'mic_denied'], ['SecurityError', 'mic_denied'],
  ['NotFoundError', 'mic_missing'], ['OverconstrainedError', 'mic_missing'],
]);

const fail = (code) => Object.assign(new Error(code), { code });
const release = (stream) => { for (const track of stream.getTracks()) track.stop(); };

// The browser decodes the recording to the context's rate (16 kHz here); anything else is refused, never resampled by hand.
async function toWav(blob, Context) {
  if (!blob.size) throw new Error('nothing was recorded');
  const audio = await new Context(1, 1, RATE).decodeAudioData(await blob.arrayBuffer());
  if (audio.sampleRate !== RATE || !audio.length) throw new Error('not 16 kHz audio');
  const channels = Array.from({ length: audio.numberOfChannels }, (_, i) => audio.getChannelData(i));
  return encodeWav(mixToMono(channels));
}

export function createRecorder({
  mediaDevices = globalThis.navigator?.mediaDevices,
  Recorder = globalThis.MediaRecorder,
  Context = globalThis.OfflineAudioContext,
} = {}) {
  let take = null; // the recording in progress: its own stream, recorder and data, so a stale event can't reach a newer one
  let token = 0; // changes whenever a start is cancelled or replaced

  function cancel() {
    token++;
    const current = take;
    take = null;
    if (!current) return; // anything the old recorder still delivers lands in its own list, which nobody reads
    try {
      current.media.stop();
    } catch {
      // it had already stopped (the microphone was unplugged), or it will not stop: either way it is being thrown away
    }
    release(current.stream);
  }

  async function start() {
    cancel();
    const mine = token;
    if (!mediaDevices?.getUserMedia || !Recorder || !Context) throw fail('unsupported');
    let stream;
    try {
      stream = await mediaDevices.getUserMedia({ audio: true });
    } catch (error) {
      throw fail(OPEN_FAILURES.get(error?.name) ?? 'mic_failed');
    }
    if (mine !== token) { // cancelled or replaced while the microphone was opening
      release(stream);
      return;
    }
    const chunks = [];
    let ended;
    const stopped = new Promise((resolve) => { ended = resolve; });
    try {
      const media = new Recorder(stream);
      media.ondataavailable = (event) => { chunks.push(event.data); };
      media.onstop = ended;
      media.start();
      take = { stream, media, chunks, stopped };
    } catch (error) {
      release(stream);
      throw fail(error?.name === 'NotSupportedError' ? 'unsupported' : 'mic_failed');
    }
  }

  async function stop() {
    const current = take;
    take = null; // a second stop, or a cancel, now finds nothing
    if (!current) throw fail('decode_failed');
    let blob;
    try {
      if (current.media.state !== 'inactive') current.media.stop(); // already inactive: the microphone was unplugged
      await current.stopped;
      blob = new Blob(current.chunks);
    } catch {
      throw fail('decode_failed');
    } finally {
      release(current.stream); // before the decode: the microphone is off as soon as the recording is in
    }
    try {
      return await toWav(blob, Context);
    } catch {
      throw fail('decode_failed');
    }
  }

  return { start, stop, cancel };
}

// Test doubles for the voice control: a manual clock, and a recorder and api whose answers the test decides.
import { VoiceApiError } from '../../../static/extras/voice/upload.js';

// Resolves after every promise callback already queued has run.
export const settle = () => new Promise((resolve) => setImmediate(resolve));

export function deferred() {
  let resolve;
  let reject;
  const promise = new Promise((yes, no) => { resolve = yes; reject = no; });
  return { promise, resolve, reject };
}

// Time only moves when the test says so. A timer fires when its time is reached, not before.
export function fakeClock(start = 5000) {
  let time = start;
  let next = 1;
  const timers = new Map();
  return {
    now: () => time,
    setTimeout(fn, ms) {
      const id = next++;
      timers.set(id, { at: time + ms, fn });
      return id;
    },
    clearTimeout: (id) => { timers.delete(id); },
    get pending() { return timers.size; },
    async advance(ms) {
      const end = time + ms;
      for (;;) {
        let due;
        for (const [id, timer] of timers) if (timer.at <= end && (!due || timer.at < due[1].at)) due = [id, timer];
        if (!due) break;
        timers.delete(due[0]);
        time = Math.max(time, due[1].at);
        due[1].fn();
        await settle();
      }
      time = end;
      await settle();
    },
  };
}

// start() and stop() stay pending until the test resolves or rejects them with recorder.starts[n] and recorder.stops[n].
export function fakeRecorder() {
  const recorder = {
    log: [],
    starts: [],
    stops: [],
    start() { recorder.log.push('start'); const d = deferred(); recorder.starts.push(d); return d.promise; },
    stop() { recorder.log.push('stop'); const d = deferred(); recorder.stops.push(d); return d.promise; },
    cancel() { recorder.log.push('cancel'); },
  };
  return recorder;
}

// Like the real api, an aborted request fails with the network code.
// With obeysAbort false the request ignores the abort, as an answer that was already on its way would.
export function fakeApi({ obeysAbort = true } = {}) {
  const api = {
    checks: [],
    sends: [],
    enabled() { const d = deferred(); api.checks.push(d); return d.promise; },
    transcribe(wav, { lang, signal } = {}) {
      const d = deferred();
      if (obeysAbort) signal?.addEventListener('abort', () => d.reject(new VoiceApiError('network')));
      api.sends.push({ wav, lang, signal, ...d });
      return d.promise;
    },
  };
  return api;
}

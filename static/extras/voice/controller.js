// The state machine behind the voice control. No DOM in here, so a test can drive it with a manual clock.
// checking -> off | consent -> idle -> starting -> recording -> processing -> review -> idle
// A state is never changed in place: every change is a new object, handed to onChange.
import { CODES } from './upload.js';
import { MAX_SECONDS } from './wav.js';

export const MAX_MS = MAX_SECONDS * 1000;
export const MIN_MS = 500; // shorter than this is an accidental tap: not worth a request
export const SEND_TIMEOUT_MS = 45_000;
const TICK_MS = 250;

// What a failure may be called. Anything else gets the general code, so no stray text reaches the screen.
const START_CODES = new Set(['mic_denied', 'mic_missing', 'mic_failed', 'unsupported']);
const STOP_CODES = new Set(['decode_failed', 'unsupported']);
const SEND_CODES = new Set([...CODES, 'network', 'server_error']);
const codeOf = (error, allowed, fallback) => (allowed.has(error?.code) ? error.code : fallback);

const UNDER_WAY = new Set(['starting', 'recording', 'processing', 'review']);
const USES_RECORDER = new Set(['starting', 'recording', 'processing']);

const realClock = {
  now: () => performance.now(),
  setTimeout: (fn, ms) => setTimeout(fn, ms),
  clearTimeout: (id) => clearTimeout(id),
};

export function formatTime(ms) {
  const seconds = Math.floor(ms / 1000);
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
}

export function createController({ recorder, api, clock = realClock, lang = () => 'hi', onChange = () => {}, onUse = () => {} }) {
  let state = { phase: 'checking', message: null, text: '', elapsedMs: 0 };
  let asked = false;
  let destroyed = false;
  let generation = 0; // a result that belongs to an older generation is ignored
  let began = 0;
  let tick = null;
  let cap = null;
  let limit = null;
  let request = null;

  const emit = (next) => {
    if (destroyed) return;
    state = next;
    onChange(state);
  };
  const show = (phase, extra = {}) => emit({ phase, message: null, text: '', elapsedMs: 0, ...extra });

  // Stops every timer and any request in flight.
  function quiet() {
    for (const id of [tick, cap, limit]) if (id !== null) clock.clearTimeout(id);
    tick = cap = limit = null;
    request?.abort();
    request = null;
  }

  function onTick() {
    emit({ ...state, elapsedMs: clock.now() - began });
    tick = clock.setTimeout(onTick, TICK_MS);
  }

  async function check() {
    if (asked) return;
    asked = true;
    const on = await api.enabled();
    if (on) show('consent');
    else show('off', { message: 'voice_off' });
  }

  function agree() {
    if (state.phase === 'consent') show('idle');
  }

  async function start() {
    if (state.phase !== 'idle') return;
    const mine = ++generation;
    show('starting');
    try {
      await recorder.start();
    } catch (error) {
      if (mine === generation) show('idle', { message: codeOf(error, START_CODES, 'mic_failed') });
      return;
    }
    if (mine !== generation) {
      // Cancelled while the microphone was opening. Release it, unless a newer recording is using it.
      if (destroyed || !USES_RECORDER.has(state.phase)) recorder.cancel();
      return;
    }
    began = clock.now();
    show('recording');
    tick = clock.setTimeout(onTick, TICK_MS);
    cap = clock.setTimeout(stop, MAX_MS);
  }

  async function stop() {
    if (state.phase !== 'recording') return;
    const mine = generation;
    const heldMs = clock.now() - began;
    quiet();
    if (heldMs < MIN_MS) {
      recorder.cancel();
      show('idle', { message: 'too_short' });
      return;
    }
    show('processing');
    let wav;
    try {
      wav = await recorder.stop();
    } catch (error) {
      if (mine === generation) show('idle', { message: codeOf(error, STOP_CODES, 'decode_failed') });
      return;
    }
    if (mine !== generation) return;
    request = new AbortController();
    limit = clock.setTimeout(() => {
      generation++;
      quiet();
      show('idle', { message: 'timeout' });
    }, SEND_TIMEOUT_MS);
    let text;
    try {
      text = await api.transcribe(wav, { lang: lang(), signal: request.signal });
    } catch (error) {
      if (mine !== generation) return;
      quiet();
      const code = codeOf(error, SEND_CODES, 'server_error');
      show(code === 'voice_off' ? 'off' : 'idle', { message: code });
      return;
    }
    if (mine !== generation) return;
    quiet();
    if (text.trim()) show('review', { text });
    else show('idle', { message: 'empty' });
  }

  function cancel() {
    const { phase } = state;
    if (!UNDER_WAY.has(phase)) return;
    generation++;
    quiet();
    if (phase === 'starting' || phase === 'recording') recorder.cancel();
    show('idle');
  }

  function edit(text) {
    if (state.phase === 'review') emit({ ...state, text: String(text) });
  }

  function use() {
    if (state.phase !== 'review') return;
    const text = state.text.trim();
    if (!text) return;
    show('idle', { message: 'used' });
    onUse(text);
  }

  function destroy() {
    if (destroyed) return;
    generation++;
    quiet();
    if (state.phase === 'starting' || state.phase === 'recording') recorder.cancel();
    destroyed = true;
  }

  return { get state() { return state; }, check, agree, start, stop, cancel, edit, use, destroy };
}

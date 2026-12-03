// What a browser tab keeps of the reader's work until the tab is closed: their answers and their ticks, as one note under one key in the tab's own session storage, and nothing else. A tab that is
// reloaded (a phone does it after a trip to another app) finds its answers again, and a closed tab loses them. The words they typed, the quotes and notices read from them, a question, the Chat and
// a letter are never put here, and the plan is not either: it is asked for again from the answers. The page reads the note back only through its own cleaners (card.js, flow.js and cleanTicks below),
// so what is put here by hand comes back as no more than the card could hold. A browser that refuses (a blocked or a full store) just keeps nothing. Only this file may name the store (web_tests/safety.test.mjs).
export const KEY = 'claim-navigator';
const VERSION = 1;
const MAX = 40000; // characters; a note as big as that is not kept
let stopped = false; // "Start again" was pressed: the page says what it holds once more on its way out, and that must not bring the note back

const store = () => { try { return globalThis.sessionStorage ?? null; } catch { return null; } };
const drop = (s) => { try { s?.removeItem(KEY); } catch { /* nothing more can be done */ } };

// Nothing to keep (null) or too much takes the note away; so does a failed write, so an older note is never read as if it were the latest.
export function save(data) {
  if (stopped) return;
  const s = store();
  try {
    const text = data == null ? null : JSON.stringify({ v: VERSION, d: data });
    if (text === null || text.length > MAX) drop(s);
    else s?.setItem(KEY, text);
  } catch {
    drop(s);
  }
}

// The data of the note, or null. A note that is not this page's own (not JSON, another version, not an object) is taken away.
export function load() {
  const s = store();
  let text = null;
  try { text = s?.getItem(KEY) ?? null; } catch { return null; }
  if (text === null) return null;
  try {
    const note = JSON.parse(text);
    if (note?.v === VERSION && note.d && typeof note.d === 'object' && !Array.isArray(note.d)) return note.d;
  } catch { /* not ours */ }
  drop(s);
  return null;
}

// "Start again": the note goes, and nothing is written for the rest of this page's life.
export function clear() {
  stopped = true;
  drop(store());
}

// The ticks as render.js writes them, "account id/document key": only that shape, once each, the first three hundred.
const TICK = /^[\w-]{1,32}\/[\w.-]{1,64}$/;
export const cleanTicks = (raw) => (Array.isArray(raw) ? [...new Set(raw.filter((k) => typeof k === 'string' && TICK.test(k)))].slice(0, 300) : []);

// The voice control in a real browser: headless Chromium driven over the DevTools protocol, a fake microphone, real key presses.
// test_browser.py starts the demo server and runs this file with the four VOICE_* variables below. Test code; nothing here ships.
// Only the first two tests upload to the real route (its limit is 5 a minute); the others answer the voice API themselves or never reach it.
import { test, before, after, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { launch, sleep, waitFor } from './cdp.mjs';
import { DRAFT_HI, LABELS, LABELS_HI, MESSAGES, MESSAGES_HI, PHASE_TEXT, PHASE_TEXT_HI, tables } from '../../../static/extras/voice/messages.js';

const { VOICE_BROWSER, VOICE_DEMO_URL, VOICE_SAMPLE_HI, VOICE_SAMPLE_EN, VOICE_BROWSER_SLOW } = process.env;
for (const [name, value] of Object.entries({ VOICE_BROWSER, VOICE_DEMO_URL, VOICE_SAMPLE_HI, VOICE_SAMPLE_EN })) {
  assert.ok(value, `${name} is not set; run this through extras/voice/test_browser.py`);
}
const ORIGIN = new URL(VOICE_DEMO_URL).origin;
const CORRECTED_HI = 'पापा नहीं रहे। एसबीआई में खाता है।'; // invented, like the samples; only has to differ from the sample
const SAME_ORIGIN_PATH = /^\/(static\/extras\/voice\/[a-z0-9-]+\.(js|css|html)|api\/voice\/(status|transcribe)|favicon\.ico)$/;

// Runs inside the page, before the page's own scripts: readers for the test, a spy on the microphone, a note of what the control fires.
function installProbes() {
  const seen = (node) => node.getClientRects().length > 0; // laid out, so not hidden
  const nameOf = (node) => node.labels?.[0]?.textContent ?? node.textContent;
  window.__asked = 0;
  window.__tracks = [];
  window.__events = [];
  window.__view = () => {
    const root = document.querySelector('voice-input');
    const status = root?.querySelector('.vi-status');
    if (!status) return null;
    const shown = (selector) => [...root.querySelectorAll(selector)].filter(seen);
    const focused = root.contains(document.activeElement) ? document.activeElement : null;
    const ring = focused && getComputedStyle(focused);
    return {
      phase: root.dataset.phase,
      status: status.textContent,
      error: status.classList.contains('vi-error'),
      title: shown('.vi-title').map((node) => node.textContent),
      draft: shown('.vi-draft').map((node) => node.textContent),
      notice: shown('.vi-notice').map((node) => node.textContent),
      buttons: shown('button').map(nameOf),
      fields: shown('select, textarea').map(nameOf),
      timer: shown('[role=timer]').map((node) => node.textContent),
      focus: focused && nameOf(focused),
      outline: ring && [ring.outlineStyle, ring.outlineWidth],
    };
  };
  // Colour readers, shared by __contrast and __ring: a computed colour as numbers, the colour behind a node, the WCAG contrast ratio.
  const channels = (css) => css.match(/[\d.]+/g).map(Number); // 'rgb(r, g, b)' or 'rgba(r, g, b, a)'
  const linear = (value) => (value / 255 <= 0.04045 ? value / 255 / 12.92 : ((value / 255 + 0.055) / 1.055) ** 2.4);
  const luminance = ([r, g, b]) => 0.2126 * linear(r) + 0.7152 * linear(g) + 0.0722 * linear(b);
  const behind = (node) => {
    for (let at = node; at; at = at.parentElement) {
      const [r, g, b, alpha = 1] = channels(getComputedStyle(at).backgroundColor);
      if (alpha > 0 && alpha < 1) throw new Error('a translucent background cannot be measured here');
      if (alpha === 1) return [r, g, b];
    }
    return [255, 255, 255];
  };
  const ratioOf = (a, b) => (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
  const rounded = (ratio) => Math.round(ratio * 100) / 100;
  // The visible text in the control, counted, and the pieces of it whose colour against what is behind it is under 4.5:1 (WCAG AA).
  window.__contrast = () => {
    const root = document.querySelector('voice-input');
    const low = [];
    let checked = 0;
    for (const node of root.querySelectorAll('*')) {
      const writes = ['SELECT', 'TEXTAREA'].includes(node.tagName) || [...node.childNodes].some((child) => child.nodeType === Node.TEXT_NODE && child.textContent.trim());
      if (!writes || !seen(node) || node.disabled) continue; // a disabled control is exempt from the rule
      checked++;
      const ratio = ratioOf(luminance(channels(getComputedStyle(node).color)), luminance(behind(node)));
      if (ratio < 4.5) low.push({ text: (node.value ?? node.textContent).trim().slice(0, 40), ratio: rounded(ratio) });
    }
    return { checked, low };
  };
  // The focus ring of whatever has focus in the control, against what is behind it (the ring is drawn outside the element). A ring that is
  // not fully opaque, or is not drawn at all, counts as 1:1. Null when nothing in the control has focus.
  window.__ring = () => {
    const focused = document.querySelector('voice-input').contains(document.activeElement) ? document.activeElement : null;
    if (!focused) return null;
    const style = getComputedStyle(focused);
    const [r, g, b, alpha = 1] = channels(style.outlineColor);
    const drawn = alpha === 1 && style.outlineStyle !== 'none' && parseFloat(style.outlineWidth) > 0;
    return { ratio: drawn ? rounded(ratioOf(luminance([r, g, b]), luminance(behind(focused.parentElement)))) : 1 };
  };
  const media = navigator.mediaDevices;
  if (media) {
    const open = media.getUserMedia.bind(media);
    media.getUserMedia = async (constraints) => {
      window.__asked++;
      if (window.__micGate) await window.__micGate; // a test can hold the microphone back, to look at the control while it is opening
      const stream = await open(constraints);
      window.__tracks.push(...stream.getTracks());
      return stream;
    };
  }
  document.addEventListener('voice-transcript', (event) => {
    window.__events.push({ keys: Object.keys(event.detail), text: event.detail.text, bubbles: event.bubbles, composed: event.composed, target: event.target.localName });
  });
}

let page;
before(async () => {
  page = await launch(VOICE_BROWSER);
  await page.before(`(${installProbes})()`);
});
afterEach(() => page.reset());
after(() => page?.close());

// ---- helpers ----

const view = () => page.eval('__view()');
const phase = (name, ms) => page.until(`__view()?.phase === ${JSON.stringify(name)}`, `the control to reach the ${name} phase`, ms);
const field = () => page.eval("(() => { const t = document.querySelector('voice-input textarea'); return { value: t.value, lang: t.lang }; })()");
const uploads = () => page.requests().filter(({ method }) => method === 'POST');
/** What the host page does to change the control's language: write its lang attribute. */
const setLang = (value) => page.eval(`(document.querySelector('voice-input').setAttribute('lang', ${JSON.stringify(value)}), true)`);
const langAttribute = () => page.eval("document.querySelector('voice-input').getAttribute('lang')");

/** The view must agree with `expected` on the keys it names. */
async function shows(expected) {
  const now = await view();
  assert.deepEqual(Object.fromEntries(Object.keys(expected).map((key) => [key, now[key]])), expected);
}

/** The browser's own idea of the controls (role and name), in reading order. */
async function controlsAre(expected) {
  let latest;
  try {
    await waitFor(async () => {
      latest = await page.controls();
      return JSON.stringify(latest) === JSON.stringify(expected);
    }, 'the accessibility tree to list the controls', 2000);
  } catch {
    assert.deepEqual(latest, expected);
  }
}

async function load() {
  await page.goto(VOICE_DEMO_URL);
  const defined = await page.eval("Boolean(customElements.get('voice-input'))");
  assert.ok(defined, `<voice-input> was never defined; the page reported ${JSON.stringify(page.problems())}`);
}

async function open() {
  await load();
  await phase('consent');
}

/** To the Ready state with the keyboard: Tab to the agree button, Enter. `held`: the voice API requests wait for the test. */
async function toIdle({ held = false } = {}) {
  if (held) await page.intercept();
  await load();
  if (held) await (await page.held('/api/voice/status')).release();
  await phase('consent');
  await page.key('Tab');
  await page.key('Enter');
  await phase('idle');
}

async function recordAndStop() {
  await page.key('Enter'); // Record
  await phase('recording', 10000);
  await sleep(700); // the control ignores anything shorter than half a second
  await page.key('Enter'); // Stop
}

/** Through agree, record and stop to the review view; the test, not the server, answers the upload. */
async function toReview(transcript = VOICE_SAMPLE_HI) {
  await toIdle({ held: true });
  await recordAndStop();
  await (await page.held('/api/voice/transcribe')).answer(200, { transcript, seconds: 1.5, lang: 'hi' });
  await phase('review');
}

/**
 * The text on show is at least 4.5 to 1 against what is behind it (WCAG AA), and the check did look at some text. If something in the control
 * has focus, its ring is at least 3 to 1 as well (WCAG 1.4.11). Returns whether there was a ring to look at.
 */
async function readable() {
  const { checked, low } = await page.eval('__contrast()');
  assert.ok(checked >= 4, `the contrast check looked at only ${checked} pieces of text`);
  assert.deepEqual(low, []);
  const ring = await page.eval('__ring()');
  if (ring) assert.ok(ring.ratio >= 3, `the focus ring is only ${ring.ratio} to 1 against what is behind it`);
  return ring !== null;
}

const microphoneIsOff = async () => {
  const states = await page.eval('__tracks.map((track) => track.readyState)');
  assert.ok(states.length > 0 && states.every((state) => state === 'ended'), `microphone tracks: ${JSON.stringify(states)}`);
};

/** Nothing of the visit is kept in the browser. */
async function leavesNoTrace() {
  const kept = await page.eval(`(async () => ({
    local: localStorage.length,
    session: sessionStorage.length,
    cookie: document.cookie,
    databases: (await indexedDB.databases()).length,
    caches: (await caches.keys()).length,
  }))()`);
  assert.deepEqual(kept, { local: 0, session: 0, cookie: '', databases: 0, caches: 0 });
  assert.deepEqual(await page.cookies(), []);
}

/** Every request went to this server's own control files and voice routes, and the one upload carried what the server expects. */
function assertOnlyOwnRequests(lang) {
  for (const { url } of page.requests()) {
    const { origin, pathname } = new URL(url);
    assert.equal(origin, ORIGIN, `${url} is not this server`);
    assert.match(pathname, SAME_ORIGIN_PATH, `${url} is not one of the control's files or routes`);
  }
  const [post, ...others] = uploads();
  assert.deepEqual(others, [], 'more than one upload');
  assert.equal(post.url, `${ORIGIN}/api/voice/transcribe?lang=${lang}`);
  assert.equal(post.headers['x-consent'], '1');
  assert.equal(post.headers['content-type'], 'audio/wav');
  assert.ok(post.hasBody);
  assert.deepEqual(Object.keys(post.headers).filter((name) => ['authorization', 'cookie'].includes(name)), []);
}

// ---- tests ----

test('before the user agrees, the microphone is not asked for and nothing is uploaded', async () => {
  await open();
  await shows({ phase: 'consent', status: PHASE_TEXT.consent, error: false, title: [LABELS.title], notice: [LABELS.notice], buttons: [LABELS.agree], fields: [], timer: [], focus: null });
  assert.equal(await page.eval('__asked'), 0);
  assert.deepEqual(page.requests().filter(({ method }) => method !== 'GET'), []);
});

test('Hindi, by keyboard alone: agree, record, stop, correct the text, use it', async () => {
  await open();
  const statusNode = await page.eval("(window.__status = document.querySelector('voice-input .vi-status'), true)");
  assert.equal(statusNode, true);
  assert.equal(await page.eval("document.querySelector('voice-input').lang"), 'en', 'the control declares that its own text is English');
  await controlsAre([{ role: 'button', name: LABELS.agree }]);

  await page.key('Tab');
  await shows({ focus: LABELS.agree, outline: ['solid', '3px'] });
  await page.key('Enter');
  await phase('idle');
  await shows({ status: PHASE_TEXT.idle, error: false, notice: [LABELS.notice], buttons: [LABELS.record], fields: [LABELS.language], timer: [], focus: LABELS.record, outline: ['solid', '3px'] });
  await controlsAre([{ role: 'combobox', name: LABELS.language }, { role: 'button', name: LABELS.record }]);
  assert.equal(await page.eval('__asked'), 0, 'the microphone is not asked for until Record is pressed');

  await page.key('Enter');
  await phase('recording', 10000);
  await shows({ status: PHASE_TEXT.recording, notice: [LABELS.notice], buttons: [LABELS.stop, LABELS.cancel], fields: [], focus: LABELS.stop, outline: ['solid', '3px'] });
  assert.match((await view()).timer[0], /^0:0\d \/ 1:00$/);
  await controlsAre([{ role: 'button', name: LABELS.stop }, { role: 'button', name: LABELS.cancel }, { role: 'timer', name: LABELS.timer }]);
  await page.until("__view()?.timer[0]?.startsWith('0:01')", 'the timer to reach one second', 5000);

  await page.key('Enter');
  await phase('review', 15000);
  await shows({ status: PHASE_TEXT.review, notice: [LABELS.notice], buttons: [LABELS.use, LABELS.discard], fields: [LABELS.text], timer: [], focus: LABELS.text, outline: ['solid', '3px'] });
  assert.deepEqual(await field(), { value: VOICE_SAMPLE_HI, lang: 'hi' });
  await controlsAre([{ role: 'textbox', name: LABELS.text }, { role: 'button', name: LABELS.use }, { role: 'button', name: LABELS.discard }]);
  await microphoneIsOff();

  await page.eval("document.querySelector('voice-input textarea').select()");
  await page.type(CORRECTED_HI);
  assert.equal((await field()).value, CORRECTED_HI);
  await page.key('Tab');
  await shows({ focus: LABELS.use });
  await page.key('Enter');
  await phase('idle');
  await shows({ status: MESSAGES.used, error: false, buttons: [LABELS.record], focus: LABELS.record });

  assert.equal(await page.eval("document.getElementById('received').textContent"), CORRECTED_HI);
  assert.equal(await page.eval("document.getElementById('received').lang"), 'hi');
  assert.deepEqual(await page.eval('__events'), [{ keys: ['text'], text: CORRECTED_HI, bubbles: true, composed: true, target: 'voice-input' }]); // sent from the control itself, so a listener on it hears it
  assert.equal(await page.eval("document.querySelector('voice-input .vi-status') === window.__status && window.__status.isConnected"), true, 'the live region was replaced');
  assertOnlyOwnRequests('hi');
  await microphoneIsOff();
  await leavesNoTrace();
  assert.deepEqual(page.problems(), []);
});

test('English: the language is chosen with the arrow keys and the upload says so', async () => {
  await toIdle();
  await page.key('Tab', { shift: true });
  await shows({ focus: LABELS.language, outline: ['solid', '3px'] });
  await page.key('ArrowDown');
  assert.equal(await page.eval("document.querySelector('voice-input select').value"), 'en');
  await page.key('Tab');
  await shows({ focus: LABELS.record });
  await recordAndStop();
  await phase('review', 15000);
  assert.deepEqual(await field(), { value: VOICE_SAMPLE_EN, lang: 'en' });
  await page.key('Tab');
  await page.key('Enter'); // Use this text
  await phase('idle');
  assert.equal(await page.eval("document.getElementById('received').textContent"), VOICE_SAMPLE_EN);
  assert.equal(await page.eval("document.getElementById('received').lang"), 'en', 'the demo page marked English text as another language');
  assertOnlyOwnRequests('en');
  await microphoneIsOff();
  await leavesNoTrace();
  assert.deepEqual(page.problems(), []);
});

test('Cancel while recording turns the microphone off and sends nothing', async () => {
  await toIdle();
  await page.key('Enter');
  await phase('recording', 10000);
  await page.key('Tab');
  await shows({ focus: LABELS.cancel });
  await sleep(600); // two ticks of the timer, each of which draws the control again; focus must stay where the user put it
  await shows({ phase: 'recording', focus: LABELS.cancel });
  await page.key('Enter');
  await phase('idle');
  await shows({ status: PHASE_TEXT.idle, error: false, buttons: [LABELS.record], focus: LABELS.record });
  await microphoneIsOff();
  assert.deepEqual(uploads(), []);
});

test('while the microphone is opening the control offers only Cancel, and a microphone that opens late is turned off', async () => {
  await toIdle();
  await page.eval('(window.__micGate = new Promise((resolve) => { window.__openMic = resolve; }), true)');
  await page.key('Enter'); // Record
  await phase('starting');
  await shows({ status: PHASE_TEXT.starting, error: false, notice: [LABELS.notice], buttons: [LABELS.cancel], fields: [], timer: [], focus: LABELS.cancel });
  assert.equal(await page.eval('__asked'), 1);
  await page.key('Enter'); // Cancel
  await phase('idle');
  await shows({ status: PHASE_TEXT.idle, error: false, buttons: [LABELS.record], focus: LABELS.record });
  await page.eval('(window.__openMic(), true)'); // now the browser lets the microphone through, to a control that no longer wants it
  await waitFor(async () => (await page.eval('__tracks.length')) > 0, 'the late microphone to open');
  await microphoneIsOff();
  assert.deepEqual(uploads(), []);
  await shows({ phase: 'idle', status: PHASE_TEXT.idle });
});

test('taking the control off the page while recording turns the microphone off and sends nothing', async () => {
  await toIdle();
  await page.key('Enter');
  await phase('recording', 10000);
  await page.eval("document.querySelector('voice-input').remove()");
  await microphoneIsOff();
  await sleep(300);
  assert.deepEqual(uploads(), []);
});

test('voice off: the control says so, shows no controls and never touches the microphone', async () => {
  await page.intercept();
  await load();
  const status = await page.held('/api/voice/status');
  await shows({ phase: 'checking', status: PHASE_TEXT.checking, error: false, title: [LABELS.title], notice: [], buttons: [], fields: [], timer: [], focus: null });
  await status.answer(404, { detail: 'Not Found' });
  await phase('off');
  await shows({ status: PHASE_TEXT.off, notice: [], buttons: [], fields: [], timer: [], focus: null });
  await controlsAre([]);
  assert.equal(await page.eval('__asked'), 0);
});

test('a refusal is shown as the control\'s own fixed text, never as text the server sent', async () => {
  await toIdle({ held: true });
  await recordAndStop();
  const upload = await page.held('/api/voice/transcribe');
  await shows({ phase: 'processing', status: PHASE_TEXT.processing, notice: [LABELS.notice], buttons: [LABELS.cancel], fields: [], timer: [], focus: LABELS.cancel });
  await upload.answer(429, { error: { code: 'rate_limited', message: '<img src=x onerror="window.__pwned = 1">' } });
  await phase('idle');
  await shows({ status: MESSAGES.rate_limited, error: true, buttons: [LABELS.record], focus: LABELS.record });
  assert.equal(await page.eval("document.querySelector('voice-input img')"), null);
  assert.equal(await page.eval('window.__pwned'), undefined);
  await microphoneIsOff();
});

test('a voice_off answer during an upload switches the control off, and says to type', async () => {
  await toIdle({ held: true });
  await recordAndStop();
  await (await page.held('/api/voice/transcribe')).answer(503, { error: { code: 'voice_off', message: 'x' } });
  await phase('off');
  await shows({ status: MESSAGES.voice_off, notice: [], buttons: [], fields: [], timer: [], focus: null });
});

test('Cancel while the upload is under way aborts the request', async () => {
  await toIdle({ held: true });
  await recordAndStop();
  await page.held('/api/voice/transcribe'); // the upload is now in flight
  await shows({ phase: 'processing', focus: LABELS.cancel });
  await page.key('Enter');
  await phase('idle');
  await shows({ status: PHASE_TEXT.idle, error: false, focus: LABELS.record });
  const [sent] = uploads();
  await waitFor(() => page.aborted().includes(sent.id), 'the browser to report the upload as aborted');
});

test('the browser reads the control as a group with its title, and the notice together with the agree button', async () => {
  await open();
  assert.deepEqual(await page.ax(['group']), [{ role: 'group', name: LABELS.title, description: '' }]);
  assert.deepEqual(await page.ax(['button']), [{ role: 'button', name: LABELS.agree, description: LABELS.notice }]);
});

test('the status line is the one live region, announced politely and read out whole', async () => {
  await open();
  assert.deepEqual(await page.live(), [{ role: 'status', live: 'polite', atomic: true }]);
  // role=status implies both settings in the browser's own tree, so the line above cannot tell if they are written out; the brief asks for aria-live.
  assert.deepEqual(
    await page.eval("(() => { const s = document.querySelector('voice-input .vi-status'); return ['role', 'aria-live', 'aria-atomic'].map((name) => s.getAttribute(name)); })()"),
    ['status', 'polite', 'true'],
  );
});

test('while nothing changes, the status line is not written to, so a screen reader does not repeat it', async () => {
  await toIdle();
  await page.eval(`(() => {
    const status = document.querySelector('voice-input .vi-status');
    const own = Object.getOwnPropertyDescriptor(Node.prototype, 'textContent');
    window.__statusWrites = 0;
    window.__statusMutations = 0;
    Object.defineProperty(status, 'textContent', { get() { return own.get.call(this); }, set(value) { window.__statusWrites++; own.set.call(this, value); } });
    new MutationObserver((records) => { window.__statusMutations += records.length; }).observe(status, { attributes: true, childList: true, characterData: true, subtree: true });
    return true;
  })()`);
  await page.key('Enter'); // Record
  await phase('recording', 10000);
  await page.eval('(window.__statusWrites = 0, window.__statusMutations = 0, true)'); // moving into the phase may change the text
  await sleep(1200); // about four ticks of the timer, each of which draws the control again
  assert.match((await view()).timer[0], /^0:0[1-9]/, 'the timer did not run, so the control was not drawn again');
  assert.deepEqual(await page.eval('[__statusWrites, __statusMutations]'), [0, 0]);
  await page.key('Tab'); // Cancel
  await page.key('Enter');
  await phase('idle');
  await microphoneIsOff();
});

test('when the phase changes while the user is elsewhere on the page, focus is left where it is', async () => {
  await toIdle({ held: true });
  await recordAndStop();
  const upload = await page.held('/api/voice/transcribe');
  await page.eval(`(() => {
    const other = Object.assign(document.createElement('button'), { id: 'elsewhere', type: 'button', textContent: 'Elsewhere' });
    document.body.append(other);
    other.focus();
    return true;
  })()`);
  await upload.answer(200, { transcript: VOICE_SAMPLE_HI, seconds: 1.5, lang: 'hi' });
  await phase('review');
  assert.equal(await page.eval('document.activeElement.id'), 'elsewhere');
  await shows({ focus: null });
});

test('typing in the middle of the transcript keeps the caret where the typing is', async () => {
  await toReview();
  const at = await page.eval(`(() => {
    const text = document.querySelector('voice-input textarea');
    const at = text.value.indexOf(' ') + 1;
    text.setSelectionRange(at, at);
    return at;
  })()`);
  await page.type('X');
  await page.type('Y');
  const { value, caret } = await page.eval("(() => { const t = document.querySelector('voice-input textarea'); return { value: t.value, caret: t.selectionStart }; })()");
  assert.equal(value, `${VOICE_SAMPLE_HI.slice(0, at)}XY${VOICE_SAMPLE_HI.slice(at)}`);
  assert.equal(caret, at + 2);
});

test('with an empty transcript "Use this text" is out of reach and sends nothing, and typing brings it back', async () => {
  const useIsDisabled = () => page.eval(`[...document.querySelectorAll('voice-input button')].find((b) => b.textContent === ${JSON.stringify(LABELS.use)}).disabled`);
  await toReview();
  await page.eval("document.querySelector('voice-input textarea').select()");
  await page.key('Backspace');
  assert.equal((await field()).value, '');
  assert.equal(await useIsDisabled(), true);
  await page.key('Tab');
  await shows({ focus: LABELS.discard }); // the keyboard skips a disabled button
  await page.key('Tab', { shift: true });
  await shows({ focus: LABELS.text });
  await page.type('  '); // spaces alone are not text either
  assert.equal((await field()).value, '  ');
  assert.equal(await useIsDisabled(), true);
  await page.type('abc');
  assert.equal(await useIsDisabled(), false);
  await page.key('Tab');
  await shows({ focus: LABELS.use });
  await page.key('Enter');
  await phase('idle');
  assert.deepEqual(await page.eval('__events'), [{ keys: ['text'], text: 'abc', bubbles: true, composed: true, target: 'voice-input' }]);
});

test('loading the control\'s script a second time does not break the page', async () => {
  await open();
  // A host that loads the script twice (or a second copy of it) must not hit "already defined"; page.eval throws if the import fails.
  assert.equal(await page.eval("import('./voice-input.js?again=1').then(() => true)"), true);
  assert.deepEqual(page.problems(), []);
  await shows({ phase: 'consent', buttons: [LABELS.agree] });
});

test('the control takes up room on the page, and "hidden" takes it away', async () => {
  await open();
  const rects = () => page.eval("document.querySelector('voice-input').getClientRects().length");
  assert.ok((await rects()) > 0, 'the control has no box');
  await page.eval("(document.querySelector('voice-input').hidden = true)");
  assert.equal(await rects(), 0, 'a hidden control still has a box');
  await page.eval("(document.querySelector('voice-input').hidden = false)");
  assert.ok((await rects()) > 0, 'the control did not come back');
});

test('inside a form, none of the control\'s buttons submits the form', async () => {
  await page.intercept();
  await load();
  await (await page.held('/api/voice/status')).release();
  await phase('consent');
  await page.eval(`(() => {
    const root = document.querySelector('voice-input');
    const form = document.createElement('form');
    window.__submits = 0;
    form.addEventListener('submit', (event) => { event.preventDefault(); window.__submits++; });
    root.before(form);
    form.append(root); // moving the element builds the control again, which asks the server for its status again
    return true;
  })()`);
  await (await page.held('/api/voice/status')).release();
  await phase('consent');
  await page.key('Tab');
  await page.key('Enter'); // Agree
  await phase('idle');
  const answer = async () => (await page.held('/api/voice/transcribe')).answer(200, { transcript: VOICE_SAMPLE_HI, seconds: 1.5, lang: 'hi' });

  await recordAndStop(); // Record, Stop
  await answer();
  await phase('review');
  await page.key('Tab');
  await page.key('Enter'); // Use this text
  await phase('idle');

  await page.key('Enter'); // Record
  await phase('recording', 10000);
  await page.key('Tab');
  await page.key('Enter'); // Cancel
  await phase('idle');

  await recordAndStop();
  await answer();
  await phase('review');
  await page.key('Tab');
  await page.key('Tab');
  await page.key('Enter'); // Discard
  await phase('idle');
  await shows({ status: PHASE_TEXT.idle, error: false, buttons: [LABELS.record], focus: LABELS.record });
  assert.deepEqual(await page.eval('__events.map((event) => event.text)'), [VOICE_SAMPLE_HI], 'Discard handed text to the page; only the first "Use this text" should have');

  assert.equal(await page.eval('__submits'), 0, 'a button of the control submitted the form');
  assert.equal(await page.eval('location.href'), VOICE_DEMO_URL);
  assert.deepEqual(page.problems(), []);
});

test('two controls on one page share no ids, and what each one\'s labels point at is inside that same control', async () => {
  await open();
  await page.eval("document.querySelector('main').append(document.createElement('voice-input'))");
  await page.until("document.querySelectorAll('voice-input').length === 2 && [...document.querySelectorAll('voice-input')].every((c) => c.dataset.phase === 'consent')", 'both controls to be ready');
  const report = await page.eval(`(() => {
    const ids = [...document.querySelectorAll('[id]')].map((node) => node.id);
    const stray = [];
    for (const control of document.querySelectorAll('voice-input')) {
      for (const node of [control, ...control.querySelectorAll('*')]) {
        for (const name of ['for', 'aria-labelledby', 'aria-describedby']) {
          for (const id of (node.getAttribute(name) ?? '').split(/\\s+/).filter(Boolean)) {
            const target = document.getElementById(id);
            if (!target || !control.contains(target)) stray.push(name + '=' + id);
          }
        }
      }
    }
    return { duplicates: ids.filter((id, at) => ids.indexOf(id) !== at), stray, pointers: document.querySelectorAll('[for], [aria-labelledby], [aria-describedby]').length };
  })()`);
  assert.ok(report.pointers >= 6, `only ${report.pointers} labels were looked at`);
  assert.deepEqual({ duplicates: report.duplicates, stray: report.stray }, { duplicates: [], stray: [] });
});

async function readableInEveryView(lang) {
  await page.intercept();
  await load();
  await page.eval("(document.body.style.background = '#111111', document.body.style.color = '#eeeeee', true)"); // a host with a dark theme
  await (await page.held('/api/voice/status')).release();
  await phase('consent');
  if (lang === 'hi') {
    await setLang('hi');
    await shows({ title: [LABELS_HI.title], draft: [DRAFT_HI] }); // the draft notice is text too, and has to be readable
  }
  let rings = 0;
  const check = async () => { if (await readable()) rings++; };
  await check(); // nothing has focus yet
  await page.key('Tab');
  await check();
  await page.key('Enter');
  await phase('idle');
  await check();
  await page.key('Enter'); // Record
  await phase('recording', 10000);
  await check();
  await sleep(700);
  await page.key('Enter'); // Stop
  await (await page.held('/api/voice/transcribe')).answer(200, { transcript: VOICE_SAMPLE_HI, seconds: 1.5, lang: 'hi' });
  await phase('review');
  await check();
  await page.key('Tab');
  await page.key('Tab');
  await page.key('Enter'); // Discard
  await phase('idle');
  await recordAndStop();
  await (await page.held('/api/voice/transcribe')).answer(429, { error: { code: 'rate_limited', message: 'x' } });
  await phase('idle');
  await shows({ error: true, status: tables(lang).MESSAGES.rate_limited });
  await check();
  assert.ok(rings >= 5, `the focus ring was looked at in only ${rings} views`);
}

test('the text and the focus ring are readable in every view, on a dark page too: the control paints its own colours', () => readableInEveryView('en'));
test('the same in Hindi, where the draft notice is shown as well', () => readableInEveryView('hi'));

// ---- the control in Hindi: the host writes lang="hi" on <voice-input>, before or after it is on the page ----

const optionTexts = () => page.eval("[...document.querySelectorAll('voice-input option')].map((option) => [option.value, option.textContent])");
const spoken = () => page.eval("document.querySelector('voice-input select').value");

test('a control that is Hindi from the start: the consent notice, the buttons and their names are all in Hindi, with the draft notice', async () => {
  await open();
  await page.eval("(() => { const born = document.createElement('voice-input'); born.setAttribute('lang', 'hi'); document.querySelector('voice-input').replaceWith(born); return true; })()");
  await phase('consent');
  await shows({ status: PHASE_TEXT_HI.consent, error: false, title: [LABELS_HI.title], draft: [DRAFT_HI], notice: [LABELS_HI.notice], buttons: [LABELS_HI.agree], fields: [], timer: [], focus: null });
  assert.equal(await langAttribute(), 'hi', 'the control declares the language of its text');
  assert.deepEqual(await page.ax(['group']), [{ role: 'group', name: LABELS_HI.title, description: '' }]);
  assert.deepEqual(await page.ax(['button']), [{ role: 'button', name: LABELS_HI.agree, description: LABELS_HI.notice }]);
  assert.deepEqual(page.problems(), []);
});

test('Hindi, by keyboard alone: every view is in Hindi, the upload still says which language was spoken, and nothing else changes', async () => {
  await page.intercept();
  await load();
  await (await page.held('/api/voice/status')).release();
  await phase('consent');
  await setLang('hi');
  await shows({ status: PHASE_TEXT_HI.consent, title: [LABELS_HI.title], draft: [DRAFT_HI], notice: [LABELS_HI.notice], buttons: [LABELS_HI.agree], focus: null });
  await page.key('Tab');
  await shows({ focus: LABELS_HI.agree, outline: ['solid', '3px'] });
  await page.key('Enter');
  await phase('idle');
  await shows({ status: PHASE_TEXT_HI.idle, error: false, draft: [DRAFT_HI], notice: [LABELS_HI.notice], buttons: [LABELS_HI.record], fields: [LABELS_HI.language], timer: [], focus: LABELS_HI.record });
  assert.deepEqual(await optionTexts(), [['hi', LABELS_HI.hindi], ['en', LABELS_HI.english]]);
  await controlsAre([{ role: 'combobox', name: LABELS_HI.language }, { role: 'button', name: LABELS_HI.record }]);

  await page.key('Enter');
  await phase('recording', 10000);
  await shows({ status: PHASE_TEXT_HI.recording, buttons: [LABELS_HI.stop, LABELS_HI.cancel], fields: [], focus: LABELS_HI.stop });
  assert.match((await view()).timer[0], /^0:0\d \/ 1:00$/);
  await controlsAre([{ role: 'button', name: LABELS_HI.stop }, { role: 'button', name: LABELS_HI.cancel }, { role: 'timer', name: LABELS_HI.timer }]);
  await sleep(700);
  await page.key('Enter');
  const upload = await page.held('/api/voice/transcribe');
  await shows({ phase: 'processing', status: PHASE_TEXT_HI.processing, buttons: [LABELS_HI.cancel], focus: LABELS_HI.cancel });
  await upload.answer(200, { transcript: VOICE_SAMPLE_HI, seconds: 1.5, lang: 'hi' });
  await phase('review');
  await shows({ status: PHASE_TEXT_HI.review, buttons: [LABELS_HI.use, LABELS_HI.discard], fields: [LABELS_HI.text], focus: LABELS_HI.text });
  assert.deepEqual(await field(), { value: VOICE_SAMPLE_HI, lang: 'hi' });
  await controlsAre([{ role: 'textbox', name: LABELS_HI.text }, { role: 'button', name: LABELS_HI.use }, { role: 'button', name: LABELS_HI.discard }]);

  await page.key('Tab');
  await page.key('Enter'); // इस टेक्स्ट का इस्तेमाल करें
  await phase('idle');
  await shows({ status: MESSAGES_HI.used, error: false, buttons: [LABELS_HI.record], focus: LABELS_HI.record });
  assert.deepEqual(await page.eval('__events.map((event) => event.text)'), [VOICE_SAMPLE_HI]);
  assert.equal(uploads().length, 1);
  assert.equal(uploads()[0].url, `${ORIGIN}/api/voice/transcribe?lang=hi`);
  await microphoneIsOff();
  assert.deepEqual(page.problems(), []);
});

test('a refusal, shown in Hindi, is still the control\'s own fixed text and never the server\'s', async () => {
  await toIdle({ held: true });
  await setLang('hi');
  await recordAndStop();
  await (await page.held('/api/voice/transcribe')).answer(429, { error: { code: 'rate_limited', message: '<img src=x onerror="window.__pwned = 1">' } });
  await phase('idle');
  await shows({ status: MESSAGES_HI.rate_limited, error: true, buttons: [LABELS_HI.record], focus: LABELS_HI.record });
  assert.equal(await page.eval("document.querySelector('voice-input img')"), null);
  assert.equal(await page.eval('window.__pwned'), undefined);
});

test('switching the control\'s language in the middle of a review keeps the view, the focus, the typed text and the caret', async () => {
  await toReview();
  await page.eval(`(() => {
    const text = document.querySelector('voice-input textarea');
    const at = text.value.indexOf(' ') + 1;
    text.setSelectionRange(at, at);
    return true;
  })()`);
  await page.type('X');
  const edited = await field();
  const caret = () => page.eval("document.querySelector('voice-input textarea').selectionStart");
  const at = await caret();
  assert.ok(edited.value.includes('X') && at > 1, 'the test did not get the caret into the middle of the text');

  await setLang('hi');
  await shows({ phase: 'review', status: PHASE_TEXT_HI.review, draft: [DRAFT_HI], buttons: [LABELS_HI.use, LABELS_HI.discard], fields: [LABELS_HI.text], focus: LABELS_HI.text });
  assert.deepEqual(await field(), edited);
  assert.equal(await caret(), at);
  await page.type('Y'); // typing carries on where it was
  assert.equal((await field()).value, `${edited.value.slice(0, at)}Y${edited.value.slice(at)}`);

  await setLang('en');
  await shows({ phase: 'review', status: PHASE_TEXT.review, draft: [], buttons: [LABELS.use, LABELS.discard], fields: [LABELS.text], focus: LABELS.text });
  assert.equal(await caret(), at + 1);
});

test('switching the control\'s language keeps the spoken language the user chose, and focus stays on it', async () => {
  await toIdle();
  await page.key('Tab', { shift: true });
  await page.key('ArrowDown');
  assert.equal(await spoken(), 'en');
  await setLang('hi');
  await shows({ phase: 'idle', status: PHASE_TEXT_HI.idle, fields: [LABELS_HI.language], focus: LABELS_HI.language });
  assert.equal(await spoken(), 'en', 'the choice of spoken language was reset');
  assert.deepEqual(await optionTexts(), [['hi', LABELS_HI.hindi], ['en', LABELS_HI.english]]);
});

test('voice off, in Hindi: the control says so in Hindi, tells the user to type, and shows no controls', async () => {
  await page.intercept();
  await load();
  const status = await page.held('/api/voice/status');
  await setLang('hi'); // while the control is still asking the server
  await shows({ phase: 'checking', status: PHASE_TEXT_HI.checking, title: [LABELS_HI.title], draft: [DRAFT_HI], notice: [], buttons: [] });
  await status.answer(404, { detail: 'Not Found' });
  await phase('off');
  await shows({ status: PHASE_TEXT_HI.off, draft: [DRAFT_HI], notice: [], buttons: [], fields: [], timer: [], focus: null });
  await controlsAre([]);
  assert.equal(await page.eval('__asked'), 0);
});

test('without a lang, or with one the control has no words for, the control is English and says so; Hindi is recognised however it is written', async () => {
  await open();
  assert.equal(await langAttribute(), 'en');
  await shows({ title: [LABELS.title], draft: [] });
  for (const [written, hindi] of [['hi', true], ['fr', false], ['hi-IN', true], ['', false], ['HI', true], ['en-GB', false]]) {
    await setLang(written);
    await shows(hindi ? { title: [LABELS_HI.title], draft: [DRAFT_HI] } : { title: [LABELS.title], draft: [] });
    assert.equal(await langAttribute(), hindi ? written : 'en', `lang=${JSON.stringify(written)}`);
  }
  await page.eval("(document.querySelector('voice-input').removeAttribute('lang'), true)");
  await shows({ title: [LABELS.title], draft: [] });
  assert.equal(await langAttribute(), 'en', 'a control without a lang still declares that its text is English');
  assert.deepEqual(page.problems(), []);
});

test('left running, the control stops by itself at 60 seconds and the server accepts the clip', {
  skip: VOICE_BROWSER_SLOW !== '1' && 'set VOICE_BROWSER_SLOW=1 to run this 65-second check',
  timeout: 150000,
}, async () => {
  await toIdle();
  await page.key('Enter');
  await phase('recording', 10000);
  const began = Date.now();
  await phase('review', 90000); // nobody presses Stop
  const seconds = (Date.now() - began) / 1000; // 60 s of recording, then the upload and the answer
  assert.ok(seconds >= 58 && seconds <= 75, `the control stopped itself after ${seconds} s, not at 60`);
  await shows({ status: PHASE_TEXT.review, error: false });
  assert.deepEqual(await field(), { value: VOICE_SAMPLE_HI, lang: 'hi' });
});

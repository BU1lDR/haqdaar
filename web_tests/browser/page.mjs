// The page, driven in a real headless browser (see cdp.mjs) against the real app with fake model clients.
// app/test_browser.py serves the app and runs this file, with PAGE_URL (intake, Q&A and reading letters on), BARE_URL (no model at all), BROWSER, READ_TEXTS
// (as JSON: the texts the fake intake model has a reading for, by name), ASK_TEXTS (the questions the fake Q&A model has passages for, by name)
// and ASK_ANSWERS (what the app answers to each of those it can answer, as its API sends it). EXTRAS_URL is the app with every extra switched on
// (a fake voice transcriber and a scripted copilot that always asks the rules about a dispute, then says COPILOT_SENTENCE); NO_MODEL_URL is the
// same with no model for reading words or for questions, and no copilot. MINUTE_CAP_URL and DAY_CAP_URL are PAGE_URL's app with an allowance of one call
// to the model for each address, for a minute and for a day (LETTER_MINUTE_CAP_URL and LETTER_DAY_CAP_URL the same, for the letter's). LETTER_TEXTS (as JSON) are the letters the fake letter reader has a reading for, by name, and LETTER_ANSWERS what the app answers to each of those, as its API sends it. UPDATE_URL is PAGE_URL's app serving a copy of the page's files (the folder UPDATE_DIR), which one scene changes.
// NAVIGATOR_SHOTS=<folder> saves a full-page screenshot of every scene, for looking at.
// Not named *.test.mjs on purpose: it needs a server and a browser, so a plain `node --test` leaves it alone.
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { launch, waitFor } from './cdp.mjs';
import { MAX_TEXT, SAMPLE, blankValues, buildDraft, draftToValues, valuesFromFormData } from '../../static/card.js';
import { answer, screens } from '../../static/flow.js';
import { answerFrom } from '../flow-walk.mjs';
import { keysFor, planLines } from '../../static/listen.js';
import { HINDI_REVIEWED, LANGS, LANG_NAMES, t } from '../../static/strings.js';
import '../../static/privacy-strings.js'; // the privacy page's own sentences join the table when this is imported
import { fmtDate, resultView } from '../../static/view.js';
import { gatherList, shareText } from '../../static/extras/gather/gather.js';
import { TEXT as GATHER_TEXT } from '../../static/extras/gather/strings.js';
import { TEXT as COPILOT_TEXT, fill as fillCopilot, say as sayCopilot } from '../../static/extras/copilot/strings.js';
import { drawingFor } from '../../static/icons.js';
import { MAX_LETTER } from '../../static/letter.js';
import { say as sayCheck } from '../../static/sources.js';

const { PAGE_URL, BARE_URL, FRESH_URL, CHECKED_URL, EXTRAS_URL, NO_MODEL_URL, MINUTE_CAP_URL, DAY_CAP_URL, LETTER_MINUTE_CAP_URL, LETTER_DAY_CAP_URL, UPDATE_URL, UPDATE_DIR, COPILOT_SENTENCE, BROWSER, NAVIGATOR_SHOTS, READ_TEXTS, ASK_TEXTS, ASK_ANSWERS, LETTER_TEXTS, LETTER_ANSWERS } = process.env;
const TEXTS = JSON.parse(READ_TEXTS);
const ASK = JSON.parse(ASK_TEXTS);
const ANSWERS = JSON.parse(ASK_ANSWERS);

let browser;
before(async () => { browser = await launch(BROWSER); });
after(async () => { await browser?.close(); });

// A value that was meant to leave a gap, written out on the page as a word: "false" or "null" from a missing part (replaceChildren writes them out), or
// "[object HTMLElement]" from a list handed to it. Found as a text that says nothing else.
const strays = (page) => page.eval(() => {
  const found = [];
  for (const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT); walker.nextNode();) {
    const said = walker.currentNode.textContent.trim();
    if (/^(false|true|null|undefined|NaN)$/.test(said) || said.includes('[object ')) found.push(said);
  }
  return found;
});

// What a reader who cannot see the page, has no mouse, or sees poorly meets on it (WCAG 2.x AA). These helpers are put into the page as window.a11y, so what runs
// there can use them: colours and their contrast, what is behind a text, and where Tab should stop.
const HELPERS = () => {
  const shown = (el) => el.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true });
  const label = (el) => `${el.tagName.toLowerCase()}${el.id ? `#${el.id}` : ''}${typeof el.className === 'string' && el.className.trim() ? `.${el.className.trim().split(/\s+/)[0]}` : ''} "${(el.textContent ?? '').replace(/\s+/g, ' ').trim().slice(0, 30)}"`;
  const rgb = (s) => {
    const m = /^rgba?\(([^)]+)\)$/.exec(s);
    if (m === null) return null;
    const [r, g, b, a = 1] = m[1].split(/[\s,/]+/).filter(Boolean).map(Number);
    return { r, g, b, a };
  };
  const over = (top, under) => ({ r: top.r * top.a + under.r * (1 - top.a), g: top.g * top.a + under.g * (1 - top.a), b: top.b * top.a + under.b * (1 - top.a), a: 1 });
  const light = ({ r, g, b }) => {
    const f = (c) => (c / 255 <= 0.03928 ? c / 255 / 12.92 : ((c / 255 + 0.055) / 1.055) ** 2.4);
    return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b);
  };
  const ratio = (a, b) => {
    const [hi, lo] = [light(a), light(b)].sort((x, y) => y - x);
    return (hi + 0.05) / (lo + 0.05);
  };
  // What is behind an element: its own background and those of what holds it, nearest first until one that is solid, laid over white; null where it cannot be
  // worked out (an image behind it).
  const behind = (el) => {
    const layers = [];
    for (let e = el; e; e = e.parentElement) {
      const style = getComputedStyle(e);
      const c = rgb(style.backgroundColor);
      if (style.backgroundImage !== 'none' || c === null) return null;
      if (c.a > 0) layers.push(c);
      if (c.a === 1) break;
    }
    return layers.reduceRight((under, c) => over(c, under), { r: 255, g: 255, b: 255, a: 1 });
  };
  const opacity = (el) => { let o = 1; for (let e = el; e; e = e.parentElement) o *= Number(getComputedStyle(e).opacity); return o; };
  // Where Tab should stop, in the order it should: what can be focused and is on the page, with one stop for a group of radio buttons (the one chosen, else the first).
  const tabStops = () => [...document.querySelectorAll('a[href], button, input, select, textarea, summary, [tabindex]')].filter((el) => {
    if (el.tabIndex < 0 || el.disabled || el.type === 'hidden' || !shown(el)) return false;
    if (el.type !== 'radio' || !el.name) return true;
    const group = [...document.querySelectorAll('input[type=radio]')].filter((r) => r.name === el.name && r.form === el.form && !r.disabled && shown(r));
    return el === (group.find((r) => r.checked) ?? group[0]);
  });
  return { shown, label, rgb, over, ratio, behind, opacity, tabStops };
};
// What is still moving on a finite course (the next question sliding in, a tick's pop) is let finish before a page is judged: contrast and places are the page's at rest, not in the middle of an entrance
// (the text of a question that is sliding in is, for a moment, nearly clear). Not waited for: what never ends (the ring on a button that waits) and what moves on a pseudo-element (the band's fade at the top, which
// every page has for its first second: it is no text and nothing the audits judge, and waiting for it made each scene about 0.8 s slower); and nothing waits over 2 s.
const atRest = (page) => page.eval(() => Promise.race([
  Promise.all(document.getAnimations().filter((a) => !a.effect?.pseudoElement && a.effect?.getComputedTiming().iterations !== Infinity).map((a) => a.finished.catch(() => {}))),
  new Promise((done) => setTimeout(done, 2000)),
]).then(() => true));
const useHelpers = async (page) => {
  await atRest(page);
  await page.eval(`window.a11y = (${HELPERS})()`);
};

const NAMED = new Set(['button', 'link', 'textbox', 'combobox', 'checkbox', 'radio', 'searchbox', 'spinbutton', 'switch', 'slider', 'menuitem', 'tab', 'listbox']);

// Each way the page, as it stands, lets a reader down, as a line saying what and where; none is what is wanted.
async function faults(page) {
  await useHelpers(page);
  const unnamed = (await page.ax()).filter((n) => NAMED.has(n.role) && n.name.trim() === '').map((n) => `a ${n.role} has no name`);
  const found = await page.eval(() => {
    const { shown, label, rgb, over, ratio, behind, opacity } = window.a11y;
    const found = [];

    // What points at an id finds it, and no id is twice on the page.
    const ids = [...document.querySelectorAll('[id]')].map((e) => e.id);
    for (const id of new Set(ids.filter((id, i) => ids.indexOf(id) !== i))) found.push(`more than one element has the id ${id}`);
    for (const el of document.querySelectorAll('[aria-labelledby], [aria-describedby], [aria-controls], [aria-owns], label[for]')) {
      for (const attr of ['aria-labelledby', 'aria-describedby', 'aria-controls', 'aria-owns', 'for']) {
        for (const id of (el.getAttribute(attr) ?? '').split(/\s+/).filter(Boolean)) if (document.getElementById(id) === null) found.push(`${label(el)} points at ${id} (${attr}), and nothing has that id`);
      }
    }

    // A group of answers has a name, and the headings go down one level at a time from the one h1.
    for (const f of document.querySelectorAll('fieldset')) if (shown(f) && (f.querySelector(':scope > legend')?.textContent ?? '').trim() === '') found.push(`${label(f)} is a group with no legend`);
    for (const r of document.querySelectorAll('input[type=radio]')) if (shown(r) && r.closest('fieldset, [role=radiogroup]') === null) found.push(`${label(r)} is a radio button in no group`);
    const levels = [...document.querySelectorAll('h1, h2, h3, h4, h5, h6')].filter(shown).map((e) => Number(e.tagName[1]));
    if (levels.filter((n) => n === 1).length !== 1 || levels[0] !== 1) found.push(`the headings are ${levels.join(', ')}: one h1, first`);
    levels.forEach((n, i) => { if (i > 0 && n > levels[i - 1] + 1) found.push(`a heading goes from h${levels[i - 1]} down to h${n}`); });
    for (const el of document.querySelectorAll('[tabindex]')) if (Number(el.getAttribute('tabindex')) > 0) found.push(`${label(el)} has a tabindex above 0, which puts it out of order`);
    for (const el of document.querySelectorAll('a[href], button, input:not([type=hidden]), select, textarea, summary')) if (shown(el) && !el.disabled && el.tabIndex < 0) found.push(`${label(el)} cannot be reached with Tab`);
    for (const a of document.querySelectorAll('a[href^="#"]')) {
      const id = decodeURIComponent(a.getAttribute('href').slice(1));
      if (id !== '' && document.getElementById(id) === null) found.push(`${label(a)} points at #${id}, and nothing has that id`);
    }

    // Words in another language are marked as it: Hindi where it is Hindi, and a run of English words is not under lang=hi.
    const holders = new Set();
    for (const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT); walker.nextNode();) {
      const el = walker.currentNode.parentElement;
      const said = walker.currentNode.textContent;
      if (said.trim() === '' || !shown(el) || el.closest('option, script, style, noscript')) continue;
      holders.add(el);
      const lang = el.closest('[lang]')?.getAttribute('lang') ?? '';
      if (/[\u0900-\u097F]/.test(said) && !lang.startsWith('hi')) found.push(`${label(el)} has Hindi text that is not marked lang=hi`);
      // (a quote on the card is the person's own words, in whatever language they wrote; the names of a service and of a bank, and the passbook's own phrase, are proper names, which WCAG 3.1.2 leaves unmarked)
      const bare = said.replace(/Amazon Web Services|Amazon Bedrock|Amazon|Either or Survivor|State Bank of India/g, '');
      if (lang.startsWith('hi') && !el.closest('q') && /[A-Za-z]{2,}(?:[ ,.;:'()-]+[A-Za-z]{2,}){3,}/.test(bare)) found.push(`${label(el)} has a run of English words under lang=hi`);
    }

    // Contrast: text 4.5:1 (3:1 when large), and the edge of a field or a button against what is around it 3:1.
    const fields = 'textarea, select, input:not([type=hidden], [type=radio], [type=checkbox])';
    for (const el of document.querySelectorAll(fields)) if (shown(el)) holders.add(el);
    for (const el of holders) {
      if (el.closest(':disabled, [aria-disabled="true"]')) continue; // WCAG 1.4.3: an inactive component has no contrast requirement
      const style = getComputedStyle(el);
      const back = behind(el);
      const ink = rgb(style.color);
      if (back === null || ink === null) { found.push(`${label(el)}: its colours cannot be worked out`); continue; }
      const size = parseFloat(style.fontSize);
      const min = size >= 24 || (size >= 18.66 && Number(style.fontWeight) >= 700) ? 3 : 4.5;
      const got = ratio(over({ ...ink, a: ink.a * opacity(el) }, back), back);
      if (got < min) found.push(`${label(el)}: text is ${got.toFixed(2)}:1 against what is behind it, needs ${min}:1`);
    }
    const clear = (colours, around) => colours.some((c) => c !== null && c.a > 0 && around !== null && ratio(over(c, around), around) >= 3);
    for (const el of document.querySelectorAll(`${fields}, button`)) {
      if (!shown(el) || el.matches(':disabled, [aria-disabled="true"]')) continue;
      // A target larger than what is drawn (a step in the bar: a circle of 28 px, and its word under it, in a box of 44) has its edge drawn by the circle inside it, which is what the reader sees.
      const style = getComputedStyle(el.matches('#steps button') && el.querySelector(':scope > .dot') ? el.querySelector(':scope > .dot') : el);
      const edge = parseFloat(style.borderTopWidth) >= 1 ? rgb(style.borderTopColor) : null;
      if (!clear(el.matches('button') ? [edge, rgb(style.backgroundColor)] : [edge], behind(el.parentElement))) found.push(`${label(el)}: its edge is not 3:1 against what is around it`);
    }

    // Size of what is pressed: controls 44 px each way (a radio button or a box counts with its label), a link of its own 24 px; a link in a line of text is left out.
    for (const el of document.querySelectorAll('button, select, textarea, input:not([type=hidden]), summary, [role=button], a[href]')) {
      if (!shown(el) || el.matches('.skip') || (el.matches('a[href]') && getComputedStyle(el).display === 'inline')) continue;
      const min = el.matches('a[href], summary') ? 24 : 44;
      const r = (el.matches('input[type=radio], input[type=checkbox]') ? el.labels?.[0] ?? el : el).getBoundingClientRect();
      if (r.width < min - 0.5 || r.height < min - 0.5) found.push(`${label(el)} is ${Math.round(r.width)} by ${Math.round(r.height)} px, under ${min}`);
    }
    return found;
  });
  return [...unnamed, ...found];
}

// The page at 320 px wide (a 1280 px window at 400% zoom) goes down, not sideways; and with the spacing a reader may ask for (WCAG 1.4.12) nothing is cut off.
async function reflow(page) {
  await useHelpers(page);
  const [width, height] = await page.eval(() => [innerWidth, innerHeight]);
  await page.setViewport(320, 640);
  try {
    const looks = () => page.eval(() => {
      const root = document.documentElement;
      const found = [];
      if (root.scrollWidth > root.clientWidth) {
        const inScroller = (e) => { for (let p = e.parentElement; p; p = p.parentElement) if (/auto|scroll|hidden|clip/.test(getComputedStyle(p).overflowX)) return true; return false; };
        const out = [...document.body.querySelectorAll('*')].filter((e) => e.checkVisibility() && e.getBoundingClientRect().right > root.clientWidth + 1 && !inScroller(e));
        found.push(`the page goes sideways (${root.scrollWidth} px in 320): ${out.slice(0, 3).map(window.a11y.label).join('; ')}`);
      }
      for (const e of document.body.querySelectorAll('*')) {
        const s = getComputedStyle(e);
        if (e.checkVisibility() && /hidden|clip/.test(s.overflowX + s.overflowY) && (e.scrollWidth > e.clientWidth + 1 || e.scrollHeight > e.clientHeight + 1)) found.push(`${window.a11y.label(e)} is cut off`);
      }
      return found;
    });
    const spaced = (on) => page.eval((on) => {
      for (const e of document.body.querySelectorAll('*')) {
        for (const [name, value] of [['line-height', '1.5'], ['letter-spacing', '.12em'], ['word-spacing', '.16em'], ...(e.tagName === 'P' ? [['margin-bottom', '2em']] : [])]) {
          if (on) e.style.setProperty(name, value, 'important'); else e.style.removeProperty(name);
        }
      }
    }, on);
    const found = (await looks()).map((s) => `at 320 px: ${s}`);
    await spaced(true);
    found.push(...(await looks()).map((s) => `at 320 px with the spacing asked for: ${s}`));
    await spaced(false);
    return found;
  } finally {
    await page.setViewport(width, height);
  }
}

// The keyboard path (WCAG 2.1.1, 2.1.2, 2.4.3, 2.4.7, 2.4.11): with the real Tab key from the top of the page, focus lands on each thing that can be focused,
// in the order they stand on the page, and does not stay on one (a trap). Each stop is in the window and not covered, and is marked by a ring 2 px or more wide
// that is 3:1 against what is around it. Each way it fails is a line saying what and where.
async function keyboard(page) {
  await useHelpers(page);
  await page.eval(() => { document.body.tabIndex = -1; document.body.focus(); document.body.removeAttribute('tabindex'); scrollTo(0, 0); }); // Tab starts from the top
  const stops = await page.eval(() => window.a11y.tabStops().map(window.a11y.label));
  const walked = [];
  for (let i = 0; i <= stops.length; i++) { // one Tab more than there are stops: it must get out
    await page.key('Tab');
    walked.push(await page.eval(() => {
      const { label, rgb, over, ratio, behind } = window.a11y;
      const el = document.activeElement;
      if (el === document.body || el === document.documentElement) return { label: '(nothing)' };
      const style = getComputedStyle(el);
      const r = el.getBoundingClientRect();
      const top = document.elementFromPoint(Math.min(Math.max(r.left + r.width / 2, 0), innerWidth - 1), Math.min(Math.max(r.top + r.height / 2, 0), innerHeight - 1));
      const ring = rgb(style.outlineColor);
      const around = behind(el.parentElement);
      return {
        label: label(el), at: r.top + scrollY, left: r.left,
        inWindow: r.bottom > 0 && r.top < innerHeight && r.right > 0 && r.left < innerWidth,
        covered: !(el === top || el.contains(top)),
        width: style.outlineStyle === 'none' ? 0 : parseFloat(style.outlineWidth),
        contrast: ring !== null && around !== null ? ratio(over(ring, around), around) : 0,
      };
    }));
  }
  const found = stops.length === 0 ? ['nothing on the page can be reached with Tab'] : [];
  const wrong = stops.findIndex((label, i) => walked[i].label !== label);
  if (wrong >= 0) found.push(`Tab ${wrong + 1} goes to ${walked[wrong].label}, where ${stops[wrong]} stands next on the page`);
  if (stops.length > 0 && walked[stops.length].label === walked[stops.length - 1].label) found.push(`Tab cannot get out of ${walked[stops.length].label}`);
  walked.slice(0, stops.length).forEach((w, i) => {
    if (w.label === '(nothing)') return;
    if (!w.inWindow) found.push(`${w.label} is out of the window when Tab reaches it`);
    else if (w.covered) found.push(`${w.label} is covered by something else when Tab reaches it`);
    if (w.width < 2) found.push(`${w.label} shows no focus ring of 2 px or more`);
    else if (w.contrast < 3) found.push(`${w.label}: its focus ring is ${w.contrast.toFixed(2)}:1 against what is around it, needs 3:1`);
    const before = walked[i - 1];
    if (i > 0 && w.at < before.at - 4) found.push(`focus goes up the page, from ${before.label} to ${w.label}`);
    else if (i > 0 && Math.abs(w.at - before.at) <= 4 && w.left < before.left - 4) found.push(`focus goes back along the line, from ${before.label} to ${w.label}`);
  });
  return found;
}

// The browser's own speech (speechSynthesis), as a scene has it: a stand-in, put in the page before the page's own scripts run (page.before), so that no scene depends on the voices of the
// machine it runs on and none talks out of its speakers. It lists the voices the scene gives it (none, unless the scene says; null is a browser with no speech at all) and reads nothing:
// it keeps what it was asked to read, in window.speech.said (the words, and the language and voice asked for), and the scene says how each ends, with finish(n) or fail(). It is made
// like Chrome's: the voice of an utterance must be one of the voices listed; cancel() ends every utterance still waiting with an "error" ("canceled"; or with an "end" when
// speech.cancelWith is 'end', as another browser may), and holding those back (speech.hold = true, then speech.release()) is how a scene has them arrive late, after a new reading has begun.
function fakeSpeech(voices) {
  if (voices === null) {
    Object.defineProperty(window, 'speechSynthesis', { value: undefined, configurable: true });
    window.SpeechSynthesisUtterance = undefined;
    return;
  }
  const listeners = [];
  const waiting = [];
  const late = [];
  const speech = { voices, said: [], cancels: 0, hold: false, cancelWith: 'error' };
  const synth = {
    getVoices: () => speech.voices,
    speak(u) {
      if (u.voice !== null && !speech.voices.includes(u.voice)) throw new TypeError('the voice is not one the browser listed');
      speech.said.push({ text: u.text, lang: u.lang, voice: u.voice?.name ?? null });
      waiting.push(u);
    },
    cancel() {
      speech.cancels += 1;
      for (const u of waiting.splice(0)) {
        const ends = () => (speech.cancelWith === 'end' ? u.onend?.({}) : u.onerror?.({ error: 'canceled' }));
        if (speech.hold) late.push(ends);
        else ends();
      }
    },
    addEventListener(type, fn) { if (type === 'voiceschanged') listeners.push(fn); },
  };
  Object.assign(speech, {
    waiting: () => waiting.length,
    finish(n = 1) { for (let i = 0; i < n; i++) waiting.shift()?.onend?.({}); },
    fail() { waiting.shift()?.onerror?.({ error: 'synthesis-failed' }); },
    release() { for (const run of late.splice(0)) run(); },
    arrive(list) { speech.voices = list; for (const fn of listeners) fn({}); },
  });
  Object.defineProperty(window, 'speechSynthesis', { value: synth, configurable: true });
  window.SpeechSynthesisUtterance = class { constructor(text) { Object.assign(this, { text, lang: '', voice: null, onend: null, onerror: null }); } };
  window.speech = speech;
}

/** A browser with no service workers, as an old one is (and a page that is not served over HTTPS): `'serviceWorker' in navigator` is false there. */
function noWorkers() {
  delete Navigator.prototype.serviceWorker;
}

/** One scene: a fresh page in a fresh browser context, opened at `url` and given time to ask the server what it can do;
 *  whatever the browser complained about fails it, except what `allow` names (the browser logs a refusal from the server as a failed load).
 *  `speech` is the list of voices the browser has (none unless the scene says: see fakeSpeech).
 *  `worker` lets the page keep its copy of its own files (static/floor.js asks, app/sw.js keeps it). In every other scene the browser has no workers, so each visit is the
 *  server's answer, which is what the weight scenes measure. `before` is a function run in the page ahead of its own scripts (its arguments, if any, must be JSON).
 *  Wherever the scene ends, no stray word is written on the page, and it holds up for a reader who cannot see it, has no mouse or sees poorly. */
function scene(name, fn, { url = PAGE_URL, allow = [], speech = [], worker = false, before: ahead = null } = {}) {
  test(name, async () => {
    const page = await browser.newPage();
    try {
      await page.before(fakeSpeech, speech);
      if (!worker) await page.before(noWorkers);
      if (ahead) await page.before(ahead);
      await page.goto(url);
      await page.until('the page to be ready', () => { const m = document.querySelector('main'); return m !== null && !m.hasAttribute('aria-busy'); });
      await page.until('the voice control to have its answer', () => [...document.querySelectorAll('voice-input')].every((v) => v.dataset.phase !== 'checking'));   // it asks the server once the page is drawn; a scene that began before the answer would see the page change under it (a control that comes in mid-walk puts Tab out of order)
      await fn(page);
      assert.deepEqual(page.problems({ allow }), [], 'the browser complained');
      assert.deepEqual(await strays(page), [], 'a value meant to leave a gap is written on the page as a word');
      assert.deepEqual(await faults(page), [], 'a reader with no mouse, no sight or poor sight is let down (WCAG 2.x AA)');
      assert.deepEqual(await reflow(page), [], 'the page does not hold at 320 px wide, or with the text spacing a reader may ask for');
    } finally {
      if (NAVIGATOR_SHOTS) await page.shot(join(NAVIGATOR_SHOTS, `${name.replace(/[^a-z0-9]+/gi, '-')}.png`)).catch(() => {});
      await page.close();
    }
  });
}

const squash = (s) => s.replace(/\s+/g, ' ').trim();
const en = (key, vars) => t(key, 'en', vars);

// What the old lines said and the page no longer says (the user, 4 Dec 2026): what it does not cover, and that its Hindi is unreviewed, in both languages. The README's Known limits and the video state the project's limits instead.
const LIMITS_SAID = [/does not cover/i, /not been reviewed/i, /शामिल नहीं/, /जाँचा नहीं/];

scene('the page opens with its language choice, its purpose, its legal notice and two ways to start', async (page) => {
  assert.equal(await page.eval(() => document.title), en('app.title'));
  assert.equal(await page.eval(() => document.documentElement.lang), 'en');

  const tree = await page.ax();
  const named = (role, name) => tree.some((n) => n.role === role && n.name === name);
  assert.deepEqual(tree.filter((n) => n.role === 'heading' && n.props.level === 1).map((n) => n.name), [en('app.title')], 'one top heading');

  const said = squash(await page.eval(() => document.body.innerText));
  for (const key of ['start.line', 'app.notice.guide', 'app.notice.affiliation']) assert.ok(said.includes(squash(en(key))), `the page does not say ${key}`);
  // What the first screen leaves out is one tap away: how it works is folded, and what not to type is said where the words are typed.
  for (const key of ['app.how', 'app.nosave', 'app.notice.privacy']) assert.equal(said.includes(squash(en(key))), false, `${key} is not on the first screen`);

  for (const key of ['flow.start', 'start.words']) assert.ok(named('button', en(key)), `the button ${key}`);
  for (const code of LANGS) assert.ok(named('button', LANG_NAMES[code]), `the tile for ${code}`);
  assert.equal(named('textbox', en('intake.label')), false, 'the box for the words is on a screen of its own');
  assert.equal(await page.eval(() => document.getElementById('more').open), false, 'what this covers and how it works is folded');
  assert.equal(await page.eval(() => document.querySelector('#more > summary').textContent), en('start.more'));
  assert.ok(named('combobox', en('lang.label')), 'the small language choice in the band');
  assert.ok(named('link', en('nav.skip')), 'the skip link');

  const origin = new URL(PAGE_URL).origin;
  assert.deepEqual(page.requests().filter((r) => new URL(r.url).origin !== origin), [], 'everything comes from the page\'s own server');
  assert.deepEqual(await page.cookies(), [], 'no cookies');
  assert.equal(await page.eval(() => localStorage.length + sessionStorage.length), 0, 'nothing kept in the browser');
});

// The first screen holds two doors in (the questions, the words) and a folded "How it works", which holds the example; the box for the words is a screen of its
// own. These open what a scene needs.
const openMore = (page) => page.eval(() => { document.getElementById('more').open = true; });
async function example(page) {
  await openMore(page);
  await page.click('button#sample');
}
const typingOpen = (page) => page.eval(() => document.getElementById('situation') !== null);
async function typing(page) {
  if (!(await typingOpen(page))) await page.click('#words');
}
async function words(page, text) {
  await typing(page);
  await page.fill('#situation', text);
}
// The phone's Back button is the browser's Back: a step for each screen the reader has been on (a question, the box for the words, the card). The letter box is no screen: opening it, writing in it and closing it make no step. The page
// does its part a moment after the press, as it does for a link, so a scene waits for the screen it should show.
const phoneBack = (page) => page.eval(() => history.back());
const phoneForward = (page) => page.eval(() => history.forward());
const steps = (page) => page.eval(() => history.length);
const firstScreenAgain = (page) => page.until('the first screen', () => document.getElementById('pictures') !== null);
async function backToStart(page) {
  await page.click('#typing-back');
  await firstScreenAgain(page);
}

scene('the two language tiles say which language the page is in, switch it, and keep the address in step', async (page) => {
  const tiles = () => page.eval(() => [...document.querySelectorAll('#tiles button')].map((b) => [b.textContent, b.lang, b.getAttribute('aria-pressed')]));
  assert.deepEqual(await tiles(), [['English', 'en', 'true'], ['हिंदी', 'hi', 'false']], 'each tile in its own language and script, the page\'s own one pressed');
  assert.equal(await page.eval(() => document.getElementById('tiles').getAttribute('aria-label')), en('lang.label'), 'the pair has a name');

  await page.click('#lang-hi');
  assert.equal(await page.eval(() => document.documentElement.lang), 'hi');
  assert.equal(await page.eval(() => location.search), '?lang=hi', 'the address says the language');
  assert.deepEqual(await tiles(), [['English', 'en', 'false'], ['हिंदी', 'hi', 'true']]);
  assert.equal(await page.eval(() => document.getElementById('lang').value), 'hi', 'the choice in the band follows');
  assert.equal(await focused(page), 'lang-hi', 'the reader stays on the tile they pressed');
  assert.ok(squash(await page.eval(() => document.body.innerText)).includes(squash(hi('start.line'))), 'and the page is in Hindi');

  await page.choose('#lang', 'en');
  assert.equal(await page.eval(() => location.search), '?lang=en', 'the choice in the band changes the address too');
  assert.deepEqual((await tiles()).map((tile) => tile[2]), ['true', 'false']);
});

// The first thing a reader needs, the button that starts the questions, is on the first screen of a cheap phone without scrolling, in either language.
for (const [what, url] of [['English', PAGE_URL], ['Hindi', new URL('/?lang=hi', PAGE_URL).href]]) {
  scene(`on a 360 by 740 phone, in ${what}, the button that starts the questions is on the first screen`, async (page) => {
    await page.setViewport(360, 740, true);
    const at = await page.eval(() => { const r = document.getElementById('pictures').getBoundingClientRect(); return { scrolled: scrollY, bottom: Math.ceil(r.bottom), height: innerHeight }; });
    assert.equal(at.scrolled, 0, 'nothing has been scrolled');
    assert.ok(at.bottom <= at.height, `the button ends ${at.bottom} px down a screen ${at.height} px high`);
  }, { url });
}

scene('"How it works" holds how the plan is made and the example, says nothing of what the page does not cover, and opens with a tap', async (page) => {
  const seen = (selector) => page.eval((s) => document.querySelector(s).checkVisibility(), selector);
  assert.equal(await seen('#sample'), false, 'the example is out of sight while it is folded');
  await page.click('#more > summary');
  assert.equal(await page.eval(() => document.getElementById('more').open), true);
  const said = squash(await page.eval(() => document.getElementById('more').innerText));
  assert.ok(said.includes(squash(en('app.how'))), 'app.how is inside');
  assert.deepEqual(LIMITS_SAID.filter((p) => p.test(said)).map(String), [], 'and no line of what the page does not cover');
  assert.equal(await seen('#sample'), true, 'and so is the example');
});

scene('the first screen, folded and open, in English and in Hindi, states no limit of the project', async (page) => {
  const said = async () => squash(await page.eval(() => document.body.innerText));
  const sayings = [await said()];
  await page.click('#more > summary');
  sayings.push(await said());
  await page.choose('#lang', 'hi');
  sayings.push(await said());
  if (!(await page.eval(() => document.getElementById('more').open))) await page.click('#more > summary');
  sayings.push(await said());
  assert.ok(sayings[2].includes(squash(hi('start.line'))) && sayings[3].includes(squash(hi('app.how'))), 'the Hindi page is there, with its fold open');
  for (const text of sayings) assert.deepEqual(LIMITS_SAID.filter((p) => p.test(text)).map(String), [], 'a limit of the project is stated');
});

scene('"Tell us in your own words" opens the box on a screen of its own, with what not to type, and Back returns to the start with the words kept', async (page) => {
  assert.equal(await page.eval(() => document.getElementById('situation')), null, 'no box on the first screen');
  await page.click('#words');
  assert.equal(await focused(page), 'intake-h', 'the reader is at the heading of the new screen');
  const said = squash(await page.eval(() => document.body.innerText));
  for (const key of ['app.notice.privacy', 'app.nosave', 'intake.ai']) assert.ok(said.includes(squash(en(key))), `${key} is said where the words are typed`);
  const tree = await page.ax();
  assert.ok(has(tree, 'textbox', en('intake.label')), 'the box, named by its label');
  for (const key of ['intake.read', 'flow.back']) assert.ok(has(tree, 'button', en(key)), `the button ${key}`);
  for (const id of ['pictures', 'words', 'more']) assert.equal(await page.eval((i) => document.getElementById(i), id), null, `${id} is not on this screen`);

  await page.fill('#situation', 'my father died');
  await backToStart(page);
  assert.equal(await focused(page), 'words', 'the reader is back on the button that opened the box');
  assert.equal(await page.eval(() => document.getElementById('situation')), null, 'the first screen again');
  await page.click('#words');
  assert.equal(await page.eval(() => document.getElementById('situation').value), 'my father died', 'what was written is still there');
});

scene('with no model on the server the first screen has the questions and no way in by words', async (page) => {
  const tree = await page.ax();
  assert.ok(has(tree, 'button', en('flow.start')), 'the questions');
  assert.equal(has(tree, 'button', en('start.words')), false, 'nothing reads words, so there is no button for them');
  assert.equal(await page.eval(() => document.getElementById('words')), null);
}, { url: BARE_URL });

const has = (tree, role, name) => tree.some((n) => n.role === role && n.name === name);
// The bar's own button, in the order the bar is read (Listen, when the browser has a voice, comes after it, and then the three steps). "Start again" is not in the bar: it is at the end of the page and in Help.
const BAR = ['bar-help'];

scene('an example fills in the details card, says it is invented, and moves you to it', async (page) => {
  assert.equal(await page.eval(() => document.querySelector('form#card')), null, 'no details card before one of the three ways is used');
  await example(page);
  await page.until('the details card', () => document.querySelector('form#card') !== null);

  for (const id of ['pictures', 'words', 'more', 'situation']) assert.equal(await page.eval((i) => document.getElementById(i), id), null, `with a card on the page, ${id} is not`);
  const said = squash(await page.eval(() => document.body.innerText));
  assert.ok(said.includes(squash(en('sample.note'))), 'says the example is invented');
  assert.ok(said.includes(squash(en('card.hint'))), 'says how to correct the answers');

  const tree = await page.ax();
  assert.ok(tree.some((n) => n.role === 'heading' && n.name === en('card.heading') && n.props.level === 2), 'the card has its own heading');
  assert.equal(await page.eval(() => document.activeElement.id), 'card-h', 'focus moves to the card heading');
  for (const n of [1, 2]) assert.ok(has(tree, 'group', en('card.account', { n })), `the group for account ${n}`);
  assert.equal(tree.filter((n) => n.role === 'combobox' && n.name === en('q.bank')).length, 2, 'a bank choice for each account');
  assert.ok(has(tree, 'button', en('card.submit')), 'the button that shows the plan');

  const fd = new FormData();
  for (const [name, value] of await page.eval(() => [...new FormData(document.querySelector('form#card'))])) fd.append(name, value);
  assert.deepEqual(valuesFromFormData(fd), draftToValues(SAMPLE.draft), 'every answer on the card is the example\'s');
});

// A control's id is its JSON pointer, which holds slashes, so a plain #id selector can't name it.
const byId = (id) => `[id="${id}"]`;

scene('a question that only matters after an earlier answer shows up when that answer is given', async (page) => {
  await example(page);
  await page.until('the details card', () => document.querySelector('form#card') !== null);
  const shown = (id) => page.eval((i) => document.getElementById(i).checkVisibility(), id);

  for (const id of ['/accounts/0/survivorship', '/accounts/0/other_holder_alive', '/accounts/1/survivorship', '/accounts/1/other_holder_alive', '/will_probated']) {
    assert.equal(await shown(id), false, `${id} is out of the way while the answer before it makes it moot`);
  }
  await page.click(byId('/accounts/0/holders/joint'));
  assert.equal(await shown('/accounts/0/survivorship'), true, 'a joint account asks about survivorship');
  assert.equal(await shown('/accounts/0/other_holder_alive'), true, 'a joint account asks whether the other holder is alive');
  assert.equal(await shown('/accounts/1/survivorship'), false, 'the other account is not affected');
  await page.click(byId('/will/yes'));
  assert.equal(await shown('/will_probated'), true, 'a will asks about probate');
  await page.click(byId('/will/no'));
  assert.equal(await shown('/will_probated'), false, 'and stops asking when there is no will');
});

scene('the card asks about a will and a dispute only while an account could use them, and always asks who is claiming and about a court order', async (page) => {
  await example(page);
  await page.until('the details card', () => document.querySelector('form#card') !== null);
  const shown = (id) => page.eval((i) => document.getElementById(i).checkVisibility(), id);
  const asked = async () => [await shown('/will'), await shown('/dispute')];

  assert.deepEqual(await asked(), [true, true], 'two accounts in one name with no nominee: both are asked');
  await page.click(byId('/accounts/0/holders/joint'));
  assert.deepEqual(await asked(), [true, true], 'one joint account is not enough to leave them out');
  await page.click(byId('/accounts/1/holders/joint'));
  assert.deepEqual(await asked(), [false, false], 'only joint accounts: a will and a dispute change nothing, so they are not asked');
  assert.equal(await shown('/will_probated'), false, 'and nor is probate, even after a yes');
  assert.deepEqual([await shown('/claimant_role'), await shown('/restraining_order')], [true, true], 'who is claiming and a court order are asked whatever the accounts');
  await page.click(byId('/accounts/1/holders/single'));
  assert.deepEqual(await asked(), [true, true], 'the moment one account could use them, they are back');
  await page.click(byId('/accounts/1/nominee/yes'));
  assert.deepEqual(await asked(), [false, false], 'a nominee who is paid takes the will out of it too');
  await page.click(byId('/accounts/1/nominee/unknown'));
  assert.deepEqual(await asked(), [true, true], 'but not knowing whether there is a nominee keeps them');
});

scene('an answer you change loses the words you wrote behind it, and the others keep theirs', async (page) => {
  await example(page);
  await page.until('the details card', () => document.querySelector('form#card') !== null);
  const quoted = (pointer) => page.eval((p) => document.querySelector(`[data-pointer="${p}"]`).checkVisibility(), pointer);
  const pointers = Object.keys(SAMPLE.draft.evidence);

  for (const p of pointers) assert.equal(await quoted(p), true, `${p} shows the words written behind it`);
  await page.choose(byId('/accounts/0/bank'), 'icici');
  assert.equal(await quoted('/accounts/0/bank'), false, 'a changed choice no longer shows the words behind the old one');
  for (const p of pointers.filter((q) => q !== '/accounts/0/bank')) assert.equal(await quoted(p), true, `${p} is not touched by it`);
  await page.click(byId('/will/yes'));
  assert.equal(await quoted('/will'), false, 'nor does a changed yes or no');
  assert.equal(await quoted('/dispute'), true, 'the answer next to it keeps its words');
  await page.choose(byId('/accounts/0/bank'), 'sbi');
  await page.click(byId('/will/no'));
  for (const p of pointers) assert.equal(await quoted(p), true, `${p} is back once the answer is what was written`);
});

// What the engine says for the example (engine/test_engine.py holds it to this file), read as the page should show it.
const FIXTURE = JSON.parse(readFileSync(new URL('../../contract/fixtures/two_banks_no_nominee.result.json', import.meta.url), 'utf8'));
const titleOf = (plan, i) => en('plan.title', { n: i + 1, bank: en(`opt.${plan.bank}`), kind: en(`kind.${plan.kind}`) });

/** The example, filled in and submitted: the card goes to the engine and the plan comes back below it. */
async function planFor(page) {
  await example(page);
  await page.until('the details card', () => document.querySelector('form#card') !== null);
  await page.click('#submit');
  await page.until('the plan', () => document.querySelector('#result') !== null);
}

scene('the example, submitted, shows a plan for each account, dated, with the standing notice, and moves you to it', async (page) => {
  await planFor(page);
  assert.equal(await page.eval(() => document.activeElement.id), 'result-h', 'focus moves to the plan heading');
  assert.notEqual(await page.eval(() => document.querySelector('form#card')), null, 'the details stay above, to be changed and asked again');

  const tree = await page.ax();
  assert.ok(tree.some((n) => n.role === 'heading' && n.name === en('result.heading') && n.props.level === 2), 'the plan has its own heading');
  assert.ok(has(tree, 'region', en('result.heading')), 'the plan is a region named by its heading');
  const said = squash(await page.eval(() => document.querySelector('#result').innerText));
  assert.ok(said.includes(squash(en('result.retrieved', { date: fmtDate(FIXTURE.corpus_retrieved, 'en') }))), 'says when the documents were retrieved');
  assert.ok(said.includes(squash(FIXTURE.notes.find((n) => n.kind === 'bank_policy_governs').text.en)), 'carries the standing notice');
  FIXTURE.plans.forEach((plan, i) => {
    assert.ok(tree.some((n) => n.role === 'heading' && n.name === titleOf(plan, i) && n.props.level === 3), `a plan titled "${titleOf(plan, i)}"`);
    assert.ok(has(tree, 'region', titleOf(plan, i)), `a plan is a region named "${titleOf(plan, i)}"`);
  });
});

const planShown = (page) => page.eval(() => document.querySelector('#result') !== null);

// The details card under a plan is folded to one line (4 Dec 2026). What the page shows of it: whether the fold is open, the words of the line that opens it (null when the line is not on the screen)
// and whether the form is on the screen. The reader opens the fold by its line, as a finger does.
const answersNow = (page) => page.eval(() => {
  const fold = document.getElementById('answers');
  const line = fold?.querySelector(':scope > summary');
  const form = document.getElementById('card');
  return { open: fold?.open, line: line?.checkVisibility() ? line.textContent.trim() : null, form: form !== null && form.checkVisibility() };
});
const openAnswers = (page) => page.click('#answers > summary');

scene('with a plan on the page the details card is folded to one line, and the plan starts at the top', async (page) => {
  await example(page);
  await theCard(page);
  assert.deepEqual(await answersNow(page), { open: true, line: null, form: true }, 'before a plan the card is open, and has no line to open it by');
  await page.click('#submit');
  await page.until('the plan', () => document.querySelector('#result') !== null);
  assert.deepEqual(await answersNow(page), { open: false, line: en('card.answers'), form: false }, 'with a plan the card is folded to its line, and the form is out of the way');
  const tall = await page.eval(() => document.querySelector('#answers > summary').getBoundingClientRect().height);
  assert.ok(tall >= 44, `the line is a target of 44 px or more (${tall} px)`);
  assert.equal(await focused(page), 'result-h', 'the reader is on the plan');
  const gap = await page.eval(() => document.getElementById('result-h').getBoundingClientRect().top - document.getElementById('bar').getBoundingClientRect().bottom);
  assert.ok(gap >= 0 && gap <= 48, `the plan starts at the top of the window, just under the bar (${gap} px below it)`);
});

scene('the folded card opens by its line, and an answer changed there takes the plan away and leaves the card open', async (page) => {
  await planFor(page);
  await openAnswers(page);
  assert.deepEqual(await answersNow(page), { open: true, line: en('card.answers'), form: true }, 'the line opens the card, and stays there to fold it again');
  assert.equal(await planShown(page), true, 'opening the card changes nothing: the plan stays');
  await page.click(byId('/will/yes'));
  assert.equal(await planShown(page), false, 'an answer changed takes the plan away');
  assert.deepEqual(await answersNow(page), { open: true, line: null, form: true }, 'the card is open and its line is gone: the reader is back at the card');
});

scene('pressed again with the card opened, the plan is drawn again and the card is folded again', async (page) => {
  await planFor(page);
  await openAnswers(page);
  await page.click('#submit');
  await page.until('the card to be folded again', () => document.getElementById('answers').open === false);
  assert.equal(await planShown(page), true, 'the plan is there');
  assert.equal(await focused(page), 'result-h', 'and the reader is on it');
});

scene('a switch of language keeps the card folded and says its line in the new language', async (page) => {
  await planFor(page);
  await page.choose('#lang', 'hi');
  assert.deepEqual(await answersNow(page), { open: false, line: hi('card.answers'), form: false });
  assert.equal(await planShown(page), true, 'and the plan stays');
});

scene('a plan goes away as soon as an answer it was worked out from is changed', async (page) => {
  await planFor(page);
  await openAnswers(page);
  await page.click(byId('/will/yes'));
  assert.equal(await planShown(page), false, 'a plan for the old answers is not left standing under the new ones');
});

// What one block of the plan says, as a reader would read it: the block whose heading is #<id> (plan-<i>, or plan-<i>-b<j> for a route).
const blockSaid = async (page, id) => squash(await page.eval((n) => document.getElementById(n).parentElement.innerText, id));
// The items, as text, of the lists named `label` (by the heading they hang under) in that block. Only each list's own items count,
// and a list that sits inside another named list of the block (the sets of documents hold lists of their own) is left to that item.
const itemsUnder = (page, id, label) => page.eval((r, l) => {
  const scope = document.getElementById(r).parentElement;
  const named = (el) => document.getElementById(el.getAttribute('aria-labelledby'))?.textContent;
  const inner = (el) => { const up = el.parentElement.closest('ul[aria-labelledby], ol[aria-labelledby]'); return up !== null && scope.contains(up); };
  return [...scope.querySelectorAll('ul[aria-labelledby], ol[aria-labelledby]')].filter((el) => named(el) === l && !inner(el))
    .flatMap((el) => [...el.children].filter((c) => c.tagName === 'LI').map((li) => li.innerText.replace(/\s+/g, ' ').trim()));
}, id, label);
// The item that is about `text`.
const itemAbout = (items, text) => items.find((x) => x.includes(squash(text)));
// The group each kind of note is listed under; a kind not named here is under "check". view.js decides it; it is written out here so that a change there has to be noticed.
const NOTE_GROUP = { nominee_trustee: 'know', nominee_any_amount: 'know' };
const groupOf = (kind) => NOTE_GROUP[kind] ?? 'check';
// The headings of the groups a list of notes falls into, in the fixed order: what a block has to show, and nothing for a group with no notes in it.
const expectedGroups = (notes) => ['check', 'know', 'policy'].filter((g) => notes.some((n) => groupOf(n.kind) === g)).map((g) => en(`group.${g}`));
// The group headings a block shows, in the order they stand. A plan's own notes sit under level-4 headings and its routes' notes under level-5 ones.
const groupHeadings = (page, id, level) => page.eval((r, l, names) => [...document.getElementById(r).parentElement.querySelectorAll(`h${l}`)]
  .map((x) => x.textContent).filter((x) => names.includes(x)), id, level, ['check', 'know', 'policy'].map((g) => en(`group.${g}`)));
// The notes of an account that can change which route applies stand next to the routes, ahead of them; its other notes come after its documents (view.js ROUTE_NOTES; written out here so that
// a change there has to be noticed). So an account's own headings are those of the first set, then those of the second: "check" may stand twice.
const DECIDING = ['threshold_boundary', 'threshold_not_stated', 'aggregation_unstated'];
const decidingOf = (notes) => notes.filter((n) => DECIDING.includes(n.kind));
const restOf = (notes) => notes.filter((n) => !DECIDING.includes(n.kind));
const planHeadings = (notes) => [...expectedGroups(decidingOf(notes)), ...expectedGroups(restOf(notes))];
// What an account shows, in the order it stands: its section's own children, each as its tag (and class) and, for a heading, a list of notes or a paragraph, its words. The button of Listen is left
// out: hidden without a voice, it sits under the title whatever else is there.
const outline = (page, id) => page.eval((r) => [...document.getElementById(r).parentElement.children].filter((el) => !el.matches('[data-listen]')).map((el) => {
  const words = (x) => x.textContent.replace(/\s+/g, ' ').trim();
  if (el.matches('h3, h4, p')) return `${el.tagName} ${words(el)}`;
  if (el.matches('ul')) return `UL ${[...el.children].map(words).join(' | ')}`;
  return `${el.tagName}${el.className ? `.${el.className}` : ''}`;
}), id);
// A source mark is a space and a bracketed number; what a line says without them is its own words.
const unmarked = (s) => s?.replace(/ \[\d+\]/g, '');
// Each condition is one line: its own words, then how sure it is, and not the other word.
function checkConditions(where, found, expected) {
  for (const c of expected) {
    const now = en(`status.${c.status}`);
    assert.equal(unmarked(itemAbout(found, c.text.en)), squash(`${c.text.en} ${now}`), `${where}: "${c.text.en}" says "${now}"`);
  }
}

// The limit as a route says it: the sentence right under the route's name (p.limit), and the paragraph, if any, between it and the route's sources (the page has none: it does not say
// the engine's own statement of the limit). null when the route says nothing of a limit.
const limitIn = (page, id) => page.eval((r) => {
  const first = document.getElementById(r).nextElementSibling;
  if (!first?.matches('p.limit')) return null;
  const then = first.nextElementSibling;
  const text = (el) => el.innerText.replace(/\s+/g, ' ').trim();
  return { says: text(first), size: getComputedStyle(first).fontSize, body: getComputedStyle(document.body).fontSize,
    statement: then && !then.matches('p.route-sources') ? text(then) : null };
}, id);
// The two routes that depend on the limit, each on its side of it; and the sentence the page owes such a route while the engine does not have the balance yet (the example
// leaves it open): the limit.<side>.open line, with the limit.of.<basis> line, which says whose figure it is, in it. The example's limit is 15 lakh.
const SIDE = { legal_heir_up_to_limit: 'up', legal_heir_above_limit: 'above' };
const limitSaid = (side, basis) => squash(en(`limit.${side}.open`, { limit: en(`limit.of.${basis}`, { amount: '₹15 lakh' }) }));

scene("the limit is said in one sentence under the name of each route that depends on it, with whose figure it is, and is not a card of its own", async (page) => {
  await planFor(page);
  assert.equal(await page.eval(() => document.querySelectorAll('#result .limit-amount, #result .limit-label, #result .limit-basis, #result div.limit').length), 0, 'no card for the limit, and no figure set large');
  for (const [i, plan] of FIXTURE.plans.entries()) {
    const where = `plan ${i + 1}`;
    const th = plan.threshold;
    const other = th.basis === 'bank_stated' ? 'rbi_floor' : 'bank_stated';
    assert.ok(!(await blockSaid(page, `plan-${i}`)).includes(squash(en(`limit.of.${other}`, { amount: '₹15 lakh' }))), `${where} does not claim the figure is ${other}`);
    const on = plan.branches.map((b, j) => [b, j]).filter(([b]) => SIDE[b.route]);
    assert.equal(on.length, 2, `${where}: the example has two routes that depend on the limit, or the checks below prove little`);
    for (const [b, j] of on) {
      const limit = await limitIn(page, branchId(i, j));
      assert.notEqual(limit, null, `${where}, route ${j + 1}: the limit is said right under the route's name`);
      assert.equal(unmarked(limit.says), limitSaid(SIDE[b.route], th.basis), `${where}, route ${j + 1}: one sentence, for its side of the limit, saying whose figure it is`);
      assert.ok(parseFloat(limit.size) <= parseFloat(limit.body), `${where}, route ${j + 1}: said in words no bigger than the page's own`);
      assert.equal(limit.statement, null, `${where}, route ${j + 1}: nothing stands between the sentence and the route's sources, so the engine's own statement of the limit is not said`);
      assert.ok(!(await blockSaid(page, branchId(i, j))).includes(squash(th.text.en)), `${where}, route ${j + 1}: and its words are nowhere in the route`);
    }
    const check = await itemsUnder(page, `plan-${i}`, en('group.check'));
    for (const n of plan.notes) assert.ok(itemAbout(check, n.text.en), `plan ${i + 1}: "${n.kind}" is listed as something to check with the bank`);
    assert.deepEqual(await groupHeadings(page, `plan-${i}`, 4), planHeadings(plan.notes), `plan ${i + 1}: a heading for each group of notes it has, and none for a group it has none in`);
  }
});

const branchId = (i, j) => `plan-${i}-b${j}`;
const ROUTES = FIXTURE.plans.flatMap((p) => p.branches.map((b) => en(`route.${b.route}`)));

scene('each plan shows every route it could take, what each depends on, and which of that is still open', async (page) => {
  await planFor(page);
  const shown = (await page.ax()).filter((n) => n.role === 'heading' && n.props.level === 4 && ROUTES.includes(n.name)).map((n) => n.name);
  assert.deepEqual(shown, ROUTES, 'every route of every plan, in order');
  assert.deepEqual(shown.slice(0, 2), ['Claim by a legal heir, amount within the limit', 'Claim by a legal heir, amount above the limit']);
  const said = squash(await page.eval(() => document.querySelector('#result').innerText));
  assert.ok(said.includes(squash(en('result.several'))), 'says why there is more than one route');

  for (const [i, plan] of FIXTURE.plans.entries()) for (const [j, b] of plan.branches.entries()) {
    const where = `plan ${i + 1}, route ${j + 1}`;
    const conditions = await itemsUnder(page, branchId(i, j), en('branch.conditions'));
    checkConditions(where, conditions, b.conditions);
    assert.equal(conditions.filter((x) => x.includes(en('status.unknown'))).length, 1, `${where}: only the balance is still open`);
    assert.equal(await page.eval((n) => document.getElementById(`plan-${n}-open`) === null, i), true, `${where}: the balance is not an answer the page asks about, the limit sentence says it is open`);
    const check = await itemsUnder(page, branchId(i, j), en('group.check'));
    for (const n of b.notes) assert.ok(itemAbout(check, n.text.en), `${where}: "${n.kind}" is listed as something to check with the bank`);
    assert.deepEqual(await groupHeadings(page, branchId(i, j), 5), expectedGroups(b.notes), `${where}: a heading for each group of notes it has, and none for a group it has none in`);
  }
});

// An account that waits on an answer ("Not sure") says so before its routes: which answer, whom to ask when only the bank can tell, and which routes each way of it leads to (view.js openAnswer).
// What the lead-in says, as a reader reads it, and where it stands: after the account's title, before its first route, with its list named by its heading. null when the account has none.
const openIn = (page, i) => page.eval((n) => {
  const head = document.getElementById(`plan-${n}-open`);
  if (!head) return null;
  const box = head.parentElement;
  const before = (a, b) => !!(a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING);
  return {
    says: box.innerText.replace(/\s+/g, ' ').trim(), box: box.className, level: head.tagName,
    afterTitle: before(document.getElementById(`plan-${n}`), box), beforeRoutes: before(box, document.getElementById(`plan-${n}-b0`)),
    named: box.querySelector('ul').getAttribute('aria-labelledby') === head.id,
  };
}, i);
// The card is the example with the first account's nominee "Not sure". A claimant who is the nominee needs a nominee on every account (the engine refuses the case otherwise), so then the second says yes.
async function unsureNominee(page, draft) {
  const result = await engineSays(draft);
  await example(page);
  await page.until('the details card', () => document.querySelector('form#card') !== null);
  await page.click(byId('/accounts/0/nominee/unknown'));
  if (draft.accounts[1].nominee === 'yes') await page.click(byId('/accounts/1/nominee/yes'));
  if (draft.claimant_role === 'nominee') await page.click(byId('/claimant_role/nominee'));
  await page.click('#submit');
  await page.until('the plan', () => document.querySelector('#result') !== null);
  return result;
}
const conditionSaid = (b, key, lang) => b.conditions.find((c) => c.key === key).text[lang];
const HEIRS = ['legal_heir_up_to_limit', 'legal_heir_above_limit'];

scene('"Not sure" about the nominee, the claimant being the nominee: the account says first that it waits on that answer and to ask the bank branch, then what each answer leads to', async (page) => {
  const draft = structuredClone(SAMPLE.draft);
  Object.assign(draft, { claimant_role: 'nominee' });
  Object.assign(draft.accounts[0], { nominee: 'unknown' });
  Object.assign(draft.accounts[1], { nominee: 'yes' });
  const result = await unsureNominee(page, draft);
  assert.deepEqual(result.plans.map((p) => p.branches.map((b) => b.route)), [['nominee_or_survivor', ...HEIRS], ['nominee_or_survivor']], 'the engine gives the first account the nominee\'s route and both heir routes, the second the nominee\'s alone');

  const [sbi] = result.plans;
  const open = await openIn(page, 0);
  assert.notEqual(open, null, 'the first account has a lead-in');
  assert.equal(open.says, squash([en('open.title'), en('q.nominee'), en('open.ask'),
    `${conditionSaid(sbi.branches[0], 'nominee_registered', 'en')}:`, en('route.nominee_or_survivor'),
    `${conditionSaid(sbi.branches[1], 'no_nomination', 'en')}:`, ...HEIRS.map((r) => en(`route.${r}`))].join(' ')), 'the answer, who can tell, and the routes of each wording of it, in the engine\'s order');
  assert.equal(open.box, 'notice open-answer', 'set apart like the page\'s other notices');
  assert.equal(open.level, 'H4', 'under the account\'s title, like its routes');
  assert.deepEqual([open.afterTitle, open.beforeRoutes, open.named], [true, true, true], 'after the title, before the first route, and its list is named by its heading');
  assert.equal(await openIn(page, 1), null, 'the second account waits on nothing that changes its route, so it has no lead-in');
  assert.equal(await page.eval(() => document.querySelectorAll('#result .open-answer').length), 1, 'and nothing else on the page is one');
});

scene('"Not sure" about the nominee, the claimant a legal heir: the lead-in names the answer and the only way the engine has a route for, and invents no other', async (page) => {
  const draft = structuredClone(SAMPLE.draft);
  Object.assign(draft.accounts[0], { nominee: 'unknown' });
  const result = await unsureNominee(page, draft);
  assert.deepEqual(result.plans.map((p) => p.branches.map((b) => b.route)), [HEIRS, HEIRS], 'the engine gives both accounts the two heir routes');

  const open = await openIn(page, 0);
  assert.notEqual(open, null, 'the first account has a lead-in');
  assert.equal(open.says, squash([en('open.title'), en('q.nominee'), en('open.ask'), `${conditionSaid(result.plans[0].branches[0], 'no_nomination', 'en')}:`, ...HEIRS.map((r) => en(`route.${r}`))].join(' ')));
  assert.equal(await openIn(page, 1), null, 'the second account\'s nominee is known');
});

scene('"Not sure" about the nominee, in Hindi: the lead-in is in Hindi, the engine\'s own Hindi words stand in it, and the page\'s Hindi checks pass', async (page) => {
  const draft = structuredClone(SAMPLE.draft);
  Object.assign(draft.accounts[0], { nominee: 'unknown' });
  const result = await unsureNominee(page, draft);
  const open = await openIn(page, 0);
  assert.notEqual(open, null, 'the first account has a lead-in');
  assert.equal(open.says, squash([hi('open.title'), hi('q.nominee'), hi('open.ask'), `${conditionSaid(result.plans[0].branches[0], 'no_nomination', 'hi')}:`, ...HEIRS.map((r) => hi(`route.${r}`))].join(' ')));
}, { url: new URL('/?lang=hi', PAGE_URL).href });

const DOC_INFO = JSON.parse(readFileSync(new URL('../../contract/doc_info.json', import.meta.url), 'utf8'));
const NEEDS = ['required', 'if_applicable', 'bank_may_ask'];
// What the page calls a document: our plain name for it (the bank's own name and form come after it).
const labelOf = (d) => DOC_INFO[d.key].label.en;
// The headings of a route's document groups, in the order they stand.
const needHeadings = (page, id) => page.eval((r, names) => [...document.getElementById(r).parentElement.querySelectorAll('h5')]
  .map((x) => x.textContent).filter((x) => names.includes(x)), id, NEEDS.map((n) => en(`need.${n}`)));

// The lines under each kind-of-need heading, in the block whose heading is #<id>.
const listsIn = async (page, id) => {
  const lists = {};
  for (const n of NEEDS) lists[n] = await itemsUnder(page, id, en(`need.${n}`));
  return lists;
};

// What a list of checklist items has to come out as: one line for each, under the heading for its kind of need and no other, saying what we
// call the document, the bank's own name for it and its form when it has one, and "any one of these" only where there is a choice.
function checkLines(where, lists, items) {
  for (const n of NEEDS) assert.equal(lists[n].length, items.filter((x) => x.need === n).length, `${where}: ${n} has one line for each item`);
  for (const item of items) {
    const first = labelOf(item.docs[0]);
    const own = itemAbout(lists[item.need], first);
    assert.ok(own, `${where}: "${first}" is listed under ${item.need}`);
    for (const n of NEEDS.filter((m) => m !== item.need)) assert.ok(!itemAbout(lists[n], first), `${where}: and not under ${n}`);
    for (const d of item.docs) {
      for (const part of [labelOf(d), `${en('doc.name')} ${d.name}`, ...(d.form ? [`${en('doc.form')} ${d.form}`] : [])]) assert.ok(own.includes(squash(part)), `${where}: "${first}" says: ${part}`);
    }
    assert.equal(own.split(en('doc.form')).length - 1, item.docs.filter((d) => d.form).length, `${where}: "${first}" names a form only for a document that has one`);
    assert.equal(own.includes(en('checklist.any_one')), item.docs.length > 1, `${where}: "${first}" says "any one of these" only where there is a choice`);
  }
}

scene('each route lists its documents by how sure the need is, with the bank\'s own name and form for each', async (page) => {
  await planFor(page);
  for (const [i, plan] of FIXTURE.plans.entries()) for (const [j, b] of plan.branches.entries()) {
    const where = `plan ${i + 1}, route ${j + 1}`;
    const present = NEEDS.filter((n) => b.checklist.some((x) => x.need === n));
    assert.deepEqual(await needHeadings(page, branchId(i, j)), present.map((n) => en(`need.${n}`)), `${where}: a group for each kind of need that is there, in the fixed order`);
    checkLines(where, await listsIn(page, branchId(i, j)), b.checklist);
  }
});

// The sets of documents of which one is added to a route's own list, and the headings of a route in the order they stand.
const routeHeadings = (page, id) => page.eval((r) => [...document.getElementById(r).parentElement.querySelectorAll('h5')].map((x) => x.textContent), id);

scene('a route that needs one of several sets of documents lists the sets after its own documents, each with its own list', async (page) => {
  await planFor(page);
  const sets = en('branch.packages');
  for (const [i, plan] of FIXTURE.plans.entries()) for (const [j, b] of plan.branches.entries()) {
    const where = `plan ${i + 1}, route ${j + 1}`;
    const headings = await routeHeadings(page, branchId(i, j));
    assert.equal(headings.filter((x) => x === sets).length, b.alternatives.length > 0 ? 1 : 0, `${where}: "${sets}" is said once when there are sets, and not at all when there are none`);
    if (b.alternatives.length === 0) continue;
    const at = headings.indexOf(sets);
    for (const n of NEEDS) assert.ok(headings.indexOf(en(`need.${n}`)) < at, `${where}: the sets come after the "${en(`need.${n}`)}" documents`);
    for (const g of ['check', 'know', 'policy']) assert.ok(headings.indexOf(en(`group.${g}`)) === -1 || headings.indexOf(en(`group.${g}`)) > at, `${where}: and before the notes ("${en(`group.${g}`)}")`);
    const entries = await itemsUnder(page, branchId(i, j), sets);
    assert.equal(entries.length, b.alternatives.length, `${where}: one entry for each set`);
    for (const [k, alt] of b.alternatives.entries()) {
      const here = `${where}, set ${k + 1}`;
      assert.ok(entries[k].startsWith(en('branch.package', { n: k + 1 })), `${here}: is called "${en('branch.package', { n: k + 1 })}", in order`);
      checkLines(here, await listsIn(page, `${branchId(i, j)}-set${k}`), alt);
    }
  }
});

// What the engine says for a draft, asked of the server the way the page asks it: the answers become a case, and the case is routed.
async function engineSays(draft) {
  const ask = async (path, body) => (await fetch(new URL(path, PAGE_URL), { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })).json();
  return ask('/api/route', await ask('/api/case', buildDraft(draftToValues(draft)).draft));
}
scene('a plan with one route and no limit shows that route alone: what is still open, its documents, and what is good to know', async (page) => {
  const nominee = structuredClone(SAMPLE.draft);
  Object.assign(nominee, { claimant_role: 'nominee', restraining_order: 'unknown' });
  for (const a of nominee.accounts) Object.assign(a, { bank: 'icici', nominee: 'yes' });
  const result = await engineSays(nominee);
  assert.ok(result.plans?.length === 2 && result.plans.every((p) => p.threshold === null && p.branches.length === 1), 'the engine gives each account one route and no limit for this case');
  assert.ok(result.plans.every((p) => p.branches[0].conditions.some((c) => c.status === 'unknown') && p.branches[0].notes.length > 0), 'and something is still open and something is worth knowing');

  await example(page);
  await page.until('the details card', () => document.querySelector('form#card') !== null);
  for (const n of [0, 1]) {
    await page.choose(byId(`/accounts/${n}/bank`), 'icici');
    await page.click(byId(`/accounts/${n}/nominee/yes`));
  }
  await page.click(byId('/claimant_role/nominee'));
  await page.click(byId('/restraining_order/unknown'));
  await page.click('#submit');
  await page.until('the plan', () => document.querySelector('#result') !== null);

  const tree = await page.ax();
  const route = en('route.nominee_or_survivor');
  assert.equal(tree.filter((n) => n.role === 'heading' && n.props.level === 4 && n.name === route).length, 2, 'one route under each account, and no other');
  const said = squash(await page.eval(() => document.querySelector('#result').innerText));
  for (const key of ['result.several', 'branch.packages']) assert.ok(!said.includes(squash(en(key))), `says nothing of "${en(key)}": there is no choice of route and no set of documents`);
  assert.equal(await page.eval(() => document.querySelectorAll('#result .limit').length), 0, 'and nothing of a limit: no route here depends on one');

  for (const [i, plan] of result.plans.entries()) {
    const where = `plan ${i + 1}`;
    const b = plan.branches[0];
    assert.ok(tree.some((n) => n.role === 'heading' && n.name === titleOf(plan, i) && n.props.level === 3), `${where}: titled "${titleOf(plan, i)}"`);
    checkConditions(where, await itemsUnder(page, branchId(i, 0), en('branch.conditions')), b.conditions);
    assert.deepEqual(await groupHeadings(page, branchId(i, 0), 5), expectedGroups(b.notes), `${where}: a heading for each group of notes it has, and none for a group it has none in`);
    const present = NEEDS.filter((n) => b.checklist.some((x) => x.need === n));
    assert.deepEqual(await needHeadings(page, branchId(i, 0)), present.map((n) => en(`need.${n}`)), `${where}: a group for each kind of need that is there`);
    checkLines(where, await listsIn(page, branchId(i, 0)), b.checklist);
    for (const g of ['check', 'know', 'policy']) {
      const listed = await itemsUnder(page, branchId(i, 0), en(`group.${g}`));
      const these = b.notes.filter((n) => NOTE_GROUP[n.kind] === g);
      assert.equal(listed.length, these.length, `${where}: "${en(`group.${g}`)}" lists just the notes that belong to it`);
      for (const n of these) assert.ok(itemAbout(listed, n.text.en), `${where}: "${n.kind}" is listed under "${en(`group.${g}`)}"`);
    }
    for (const n of b.notes) assert.ok(NOTE_GROUP[n.kind], `${where}: this test knows which group "${n.kind}" belongs to`);
  }
});

scene('one account with two routes beside one with none: the page says there is a choice, and that nothing could be worked out for the other', async (page) => {
  const mixed = structuredClone(SAMPLE.draft);
  Object.assign(mixed.accounts[1], { bank: 'icici', nominee: 'yes' });
  const result = await engineSays(mixed);
  assert.deepEqual(result.plans?.map((p) => p.branches.length), [2, 0], 'the engine gives the first account two routes and the second none');
  assert.deepEqual(result.plans[1].notes.map((n) => n.kind), ['not_stated'], 'and says of the second only that the sources give nothing for it');

  await example(page);
  await page.until('the details card', () => document.querySelector('form#card') !== null);
  await page.choose(byId('/accounts/1/bank'), 'icici');
  await page.click(byId('/accounts/1/nominee/yes'));
  await page.click('#submit');
  await page.until('the plan', () => document.querySelector('#result') !== null);

  const said = squash(await page.eval(() => document.querySelector('#result').innerText));
  assert.ok(said.includes(squash(en('result.several'))), 'says there is more than one route: one account has two');
  const tree = await page.ax();
  result.plans.forEach((plan, i) => assert.ok(tree.some((n) => n.role === 'heading' && n.name === titleOf(plan, i) && n.props.level === 3), `a plan titled "${titleOf(plan, i)}"`));
  const routeIds = await page.eval(() => [...document.querySelectorAll('#result h4')].map((x) => x.id).filter((id) => /^plan-\d+-b\d+$/.test(id)));
  assert.deepEqual(routeIds, ['plan-0-b0', 'plan-0-b1'], 'two routes under the first account and none under the second');
  const limits = (id) => page.eval((r) => document.getElementById(r).parentElement.querySelectorAll('p.limit').length, id);
  assert.equal(await limits('plan-0'), 2, 'the first account says its limit under each of its two routes');
  assert.equal(await limits('plan-1'), 0, 'the second has no limit to say');
  assert.ok(itemAbout(await itemsUnder(page, 'plan-1', en('group.check')), result.plans[1].notes[0].text.en), 'what could not be worked out is listed as something to check with the bank');
  assert.deepEqual(await groupHeadings(page, 'plan-1', 4), [en('group.check')], 'under the one heading it needs');
  assert.deepEqual(await page.eval(() => [...document.querySelectorAll('#result [id$="-sources"]')].map((x) => x.id)), ['result-sources', 'plan-0-sources'],
    'a list of sources for the note every result carries, one for the account that has routes, and none for the one that rests on none');
});

scene('a product the person also had, which this page does not cover, is named in the plan, above the accounts', async (page) => {
  const withLocker = structuredClone(SAMPLE.draft);
  withLocker.out_of_scope = ['locker'];
  const note = (await engineSays(withLocker)).notes.find((n) => n.kind === 'out_of_scope');
  assert.ok(note, 'the engine says what the guidance does not cover');

  await example(page);
  await page.until('the details card', () => document.querySelector('form#card') !== null);
  await page.click(byId('/out_of_scope/locker'));
  await page.click('#submit');
  await page.until('the plan', () => document.querySelector('#result') !== null);

  const said = squash(await page.eval(() => document.querySelector('#result').innerText));
  const at = said.indexOf(squash(note.text.en));
  assert.ok(at >= 0, 'says what the guidance does not cover');
  assert.ok(at < said.indexOf(squash(titleOf(FIXTURE.plans[0], 0))), 'and says it before the first account, since it is about the whole case');
  assert.ok(said.includes(squash(FIXTURE.notes.find((n) => n.kind === 'bank_policy_governs').text.en)), 'the standing notice is still there');
});

// Sources. A mark is a space and "[n]" after the words it is for, and a link to the line for source n in its plan's list (the list under "Sources").
const marked = (refs) => refs.map((n) => `[${n}]`).join(' ');
// The line a plan's list gives for a source: what it is, where in it, and the date it is as of or was retrieved.
const noted = (s) => squash(`${s.source_title}, ${s.locator} (${en(`dated.${s.dated}`, { date: s.date })})`);
const hi = (key, vars) => t(key, 'hi', vars);

// What a plan has to put marks on, in the order they stand (view.js numbers in this order): the notes that can change the route, then for each route the limit
// it depends on (its sentence), the route as a whole, its conditions, its documents (its own, then
// the sets) and its notes, and last the account's other notes. Words with no source have no mark.
function claimsOf(plan) {
  const docs = (groups) => groups.flatMap((g) => g.items.flatMap((it) => it.docs));
  const said = (d) => `${d.label.text} ${en('doc.name')} ${d.name}`;
  const sayLimit = (l) => en(`limit.${l.side}.${l.open ? 'open' : 'met'}`, { limit: en(`limit.of.${l.basis}`, { amount: l.amount }) });
  return [
    ...plan.deciding.map((n) => ({ says: n.text.text, refs: n.refs })),
    ...plan.branches.flatMap((b) => [
      b.limit && { says: sayLimit(b.limit), refs: b.limit.refs },
      { says: `${en('sources.heading')}:`, refs: b.refs },
      ...b.conditions.map((c) => ({ says: c.text.text, refs: c.refs })),
      ...[...docs(b.needs), ...b.packages.flatMap(docs)].map((d) => ({ says: said(d), refs: d.refs })),
      ...b.notes.map((n) => ({ says: n.text.text, refs: n.refs })),
    ]),
    ...plan.notes.map((n) => ({ says: n.text.text, refs: n.refs })),
  ].filter((c) => c && c.refs.length > 0).map((c) => ({ says: squash(c.says), refs: c.refs }));
}

// Every mark in the block whose heading is #<id>, grouped by the element it sits in (one claim each), in the order they stand: what that element says, and
// for each mark its text, where it points, the name a screen reader gives it, and what is at the other end.
const marksIn = (page, id) => page.eval((r) => {
  const scope = document.getElementById(r).parentElement;
  const holders = new Map();
  for (const a of scope.querySelectorAll('a.ref')) holders.set(a.parentElement, [...(holders.get(a.parentElement) ?? []), a]);
  return [...holders].map(([holder, links]) => ({
    says: holder.textContent.replace(/\s+/g, ' ').trim(),
    marks: links.map((a) => {
      const href = a.getAttribute('href') ?? '';
      const to = document.getElementById(href.slice(1));
      return { text: a.textContent, href, name: a.getAttribute('aria-label'),
        leads: to && { tag: to.tagName, at: [...to.parentElement.children].indexOf(to) + 1,
          list: document.getElementById(to.parentElement.getAttribute('aria-labelledby'))?.textContent, inBlock: scope.contains(to) } };
    }),
  }));
}, id);

scene('every claim says which sources it rests on, and each plan lists its own, numbered in the order they first come up', async (page) => {
  await planFor(page);
  const view = resultView(FIXTURE, 'en', DOC_INFO);
  const numberOf = (m) => Number(m.text.slice(1, -1));
  for (const [i, plan] of view.plans.entries()) {
    const where = `plan ${i + 1}`;
    const listed = await itemsUnder(page, `plan-${i}`, en('sources.heading'));
    assert.deepEqual(listed, plan.sources.map(noted), `${where}: lists each source once, in the order they come up`);
    const [first] = [...decidingOf(FIXTURE.plans[i].notes).flatMap((n) => n.citations), ...FIXTURE.plans[i].threshold.citations]; // the notes that can change the route first, then the limit, said under its first route
    assert.ok(listed[0].startsWith(squash(`${first.source_title}, ${first.locator}`)), `${where}: and the first is what the first thing said rests on`);

    const found = await marksIn(page, `plan-${i}`);
    const claims = claimsOf(plan);
    assert.equal(found.length, claims.length, `${where}: a mark for each of the ${claims.length} things said that rest on a source, and for no other`);
    claims.forEach((c, k) => {
      assert.ok(found[k].says.includes(c.says), `${where}: mark ${k + 1} is on "${c.says}", not on "${found[k].says}"`);
      assert.equal(found[k].marks.map((m) => m.text).join(' '), marked(c.refs), `${where}: "${c.says}" shows the sources it rests on, lowest number first`);
    });
    for (const m of found.flatMap((f) => f.marks)) {
      const n = numberOf(m);
      assert.equal(m.href, `#plan-${i}-src-${n}`, `${where}: ${m.text} points at its own plan's line ${n}`);
      assert.equal(m.name, en('ref.label', { n }), `${where}: ${m.text} is named for a screen reader`);
      assert.deepEqual(m.leads, { tag: 'LI', at: n, list: en('sources.heading'), inBlock: true }, `${where}: ${m.text} points at line ${n} of the list under "${en('sources.heading')}"`);
    }
    assert.deepEqual([...new Set(found.flatMap((f) => f.marks.map(numberOf)))], plan.sources.map((s) => s.n), `${where}: numbered 1, 2, 3 ... in the order they first come up on the page`);

    for (const [j, b] of plan.branches.entries()) {
      const own = await page.eval((r) => {
        for (let p = document.getElementById(r).nextElementSibling; p; p = p.nextElementSibling) if (p.matches('p.route-sources')) return p.textContent.replace(/\s+/g, ' ').trim();
        return null;
      }, branchId(i, j)); // after the limit the route depends on, when it has one
      assert.equal(own, `${en('sources.heading')}: ${marked(b.refs)}`, `${where}, route ${j + 1}: says under its heading which sources the whole route rests on`);
    }
    const langs = await page.eval((r) => [...document.getElementById(r).parentElement.querySelectorAll('.src-title, .src-locator')].map((x) => x.lang), `plan-${i}`);
    assert.deepEqual(langs, plan.sources.flatMap(() => ['en', 'en']), `${where}: a source's title and place in it are marked as English`);
  }

  const names = new Set(view.plans.flatMap((p) => p.sources.map((s) => en('ref.label', { n: s.n }))));
  const onNotices = view.notices.reduce((sum, n) => sum + n.refs.length, 0); // the note every result carries rests on a source, so it has a mark
  const shown = onNotices + view.plans.reduce((sum, p) => sum + claimsOf(p).reduce((k, c) => k + c.refs.length, 0), 0);
  assert.equal((await page.ax()).filter((n) => n.role === 'link' && names.has(n.name)).length, shown, 'every mark is a link with a name');
  assert.equal(onNotices, 1, 'the one note about the whole case is marked with its one source');
  assert.equal(await page.eval(() => document.getElementById('result-sources') !== null), true, 'and has its list, above the accounts');
  assert.equal(await page.eval(() => document.querySelector('#result a.ref').getAttribute('href')), '#result-src-1', 'the first mark on the page is that note\'s');
  await page.click('#result a.ref[href^="#plan-0-src-"]');
  assert.equal(await page.eval(() => location.hash), '#plan-0-src-1', 'a mark leads to its source');
  assert.equal(await page.eval(() => document.querySelector(':target')?.id), 'plan-0-src-1', 'and that is the line the page now points at');
});

// The page's own render, put into the page by hand: for what the engine does not give today (a note about the whole case that cites sources) and for Hindi.
const renderedIn = (page, result, lang, docs = DOC_INFO) => page.eval(async (r, l, d) => {
  const { renderResult } = await import(`${location.origin}/static/render.js`);
  const view = renderResult(r, l, d);
  view.setAttribute('lang', l); // the page sets its language on the whole document; this page is English, so what is put into it brings its own
  document.body.append(view);
}, result, lang, docs);

scene('a route the engine already has the balance for says the limit is met, and the route on the other side of it still says only if', async (page) => {
  const result = structuredClone(FIXTURE);
  result.plans[0].branches[0].conditions.find((c) => c.key === 'balance_up_to_threshold').status = 'met';
  await renderedIn(page, result, 'en');
  const said = async (j) => unmarked((await limitIn(page, branchId(0, j))).says);
  assert.equal(await said(0), squash(en('limit.up.met', { limit: en('limit.of.bank_stated', { amount: '₹15 lakh' }) })));
  assert.equal(await said(1), limitSaid('above', 'bank_stated'));
});

scene("on a Hindi page the sentence about the limit is in Hindi, with the amount in Hindi, and nothing follows it", async (page) => {
  await renderedIn(page, FIXTURE, 'hi');
  const [first, second] = [await limitIn(page, branchId(0, 0)), await limitIn(page, branchId(0, 1))];
  assert.equal(unmarked(first.says), squash(hi('limit.up.open', { limit: hi('limit.of.bank_stated', { amount: '₹15 लाख' }) })));
  assert.equal(unmarked(second.says), squash(hi('limit.above.open', { limit: hi('limit.of.bank_stated', { amount: '₹15 लाख' }) })));
  assert.equal(first.statement, null);
  assert.equal(second.statement, null);
});

scene('a limit that no route depends on is not said: nothing of it after the plan title, no sentence in the routes, and its words nowhere in the account', async (page) => {
  const result = structuredClone(FIXTURE);
  result.plans[0].branches.forEach((b) => { b.route = 'nominee_or_survivor'; }); // the engine does not give this today: a limit with no route that depends on it
  await renderedIn(page, result, 'en');
  assert.deepEqual((await afterTitle(page, 0)).slice(0, 2), ['DIV', 'route'], 'the account goes straight from its title to its first route');
  assert.equal(await page.eval(() => document.getElementById('plan-0').parentElement.querySelectorAll('p.limit').length), 0, 'the routes have no sentence of the limit: none depends on it');
  assert.ok(!(await blockSaid(page, 'plan-0')).includes(squash(FIXTURE.plans[0].threshold.text.en)), 'and the engine\'s statement of the limit is not in the account');
});

// The order an account stands in: its title, the notes that can change which route applies, the routes with their documents (what the person came for), the account's other notes, then the sources
// they rest on. A limit that no route depends on is not said.
for (const alone of [false, true]) {
  scene(`an account${alone ? ' whose limit no route depends on' : ''} stands as: the notes that can change the route, the routes with their documents, the other notes, then the sources`, async (page) => {
    const result = structuredClone(FIXTURE);
    const [cited] = result.plans[0].threshold.citations;
    const note = (kind, text, passage) => ({ kind, text: { en: text }, citations: [{ ...cited, passage_id: passage, locator: passage }] });
    // the engine lists the other note first: the page puts the one that can change the route ahead of the routes, and the other after them
    result.plans[0].notes.push(note('claim_on_hold', 'The claim can be put on hold.', 'test-b'), note('threshold_boundary', 'The balance may sit on the limit.', 'test-a'));
    if (alone) result.plans[0].branches.forEach((b) => { b.route = 'nominee_or_survivor'; }); // the engine does not give this today: a limit with no route that depends on it
    await renderedIn(page, result, 'en');
    const check = `H4 ${en('group.check')}`;
    assert.deepEqual((await outline(page, 'plan-0')).map(unmarked), [
      `H3 ${titleOf(result.plans[0], 0)}`, check, 'UL The balance may sit on the limit.',
      'DIV.route', 'DIV.route',
      check, 'UL The claim can be put on hold.',
      `H4 ${en('sources.heading')}`, 'OL',
    ]);
    const view = resultView(result, 'en', DOC_INFO).plans[0];
    const comesUp = (await marksIn(page, 'plan-0')).flatMap((f) => f.marks.map((m) => Number(m.text.slice(1, -1))));
    assert.deepEqual([...new Set(comesUp)], view.sources.map((s) => s.n), 'the marks come up in the order they are numbered, 1, 2, 3 ... down the account');
    assert.equal(view.sources.at(-1).passage_id, 'test-b', 'and the last source is the one the other note rests on');
  });
}

scene('a note about the whole case that rests on sources has them listed and numbered, above the accounts', async (page) => {
  const said = 'The two sources give different figures.';
  const result = structuredClone(FIXTURE);
  result.notes.push({ kind: 'sources_differ', text: { en: said }, citations: FIXTURE.plans[0].threshold.citations });
  const view = resultView(result, 'en', DOC_INFO);
  assert.equal(view.noticeSources.length, 3, 'the note rests on two sources, and the note every result carries on a third');
  assert.equal(view.noticeSources[2].passage_id, 'rbi.317', 'numbered after them: notes are numbered in the order they are shown, and "Good to know" comes after "To check"');
  await renderedIn(page, result, 'en');

  const listed = await page.eval(() => [...document.querySelectorAll('ol[aria-labelledby="result-sources"] > li')].map((li) => li.innerText.replace(/\s+/g, ' ').trim()));
  assert.deepEqual(listed, view.noticeSources.map(noted), 'lists the three sources, once each');
  const note = await page.eval(() => {
    const li = document.querySelector('ul[aria-labelledby="result-check"] > li');
    return { says: li.innerText.replace(/\s+/g, ' ').trim(), to: [...li.querySelectorAll('a.ref')].map((a) => a.getAttribute('href')) };
  });
  assert.deepEqual(note, { says: `${said} ${marked([1, 2])}`, to: ['#result-src-1', '#result-src-2'] }, 'the note is marked with them, and each mark leads to its line');
  assert.deepEqual(await page.eval(() => ['result-src-1', 'result-src-2'].map((id) => document.getElementById(id)?.parentElement.getAttribute('aria-labelledby'))),
    ['result-sources', 'result-sources'], 'and the lines are in that list');
  assert.ok(await page.eval(() => {
    const [a, b, c] = ['result-check', 'result-sources', 'plan-0'].map((id) => document.getElementById(id));
    return Boolean(a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING) && Boolean(b.compareDocumentPosition(c) & Node.DOCUMENT_POSITION_FOLLOWING);
  }), 'the note, then its sources, then the first account');
});

scene('on a Hindi page the sources keep their own English words, and the words around them are Hindi', async (page) => {
  const first = resultView(FIXTURE, 'hi', DOC_INFO).plans[0].sources[0];
  await renderedIn(page, FIXTURE, 'hi');
  const got = await page.eval(() => {
    const plan = document.getElementById('plan-0').parentElement;
    const li = plan.querySelector('ol[aria-labelledby="plan-0-sources"] > li');
    return {
      heading: document.getElementById('plan-0-sources')?.textContent,
      mark: plan.querySelector('a.ref')?.getAttribute('aria-label'),
      line: li?.innerText.replace(/\s+/g, ' ').trim(),
      english: li ? [...li.querySelectorAll('span')].map((s) => [s.lang, s.textContent]) : [],
    };
  });
  assert.deepEqual(got, {
    heading: hi('sources.heading'),
    mark: hi('ref.label', { n: 1 }),
    line: squash(`${first.source_title}, ${first.locator} (${hi(`dated.${first.dated}`, { date: first.date })})`),
    english: [['en', first.source_title], ['en', first.locator]],
  });
});

// The message the page puts where the plan would be, and what is in it.
const problemShown = (page) => page.eval(() => document.getElementById('problem') !== null);
const problemSays = (page) => page.eval(() => document.getElementById('problem').innerText.replace(/\s+/g, ' ').trim());
const problemLinks = (page) => page.eval(() => [...document.querySelectorAll('#problem a')].map((a) => [a.textContent.replace(/\s+/g, ' ').trim(), a.getAttribute('href')]));
const problemLangs = (page) => page.eval(() => [...document.querySelectorAll('#problem [lang]')].map((s) => [s.lang, s.textContent]));
// What has the focus, and which paths the page has sent something to.
const focused = (page) => page.eval(() => document.activeElement?.id);
const posted = (page) => page.requests().filter((r) => r.method === 'POST').map((r) => new URL(r.url).pathname);
// The example filled in and its details card in front of the reader; then the same with an answer the engine does not cover, submitted:
// the claimant said to be the nominee of accounts the example says have none (a will used to be this answer; wills are routed now).
async function exampleCard(page) {
  await example(page);
  await page.until('the details card', () => document.querySelector('form#card') !== null);
}
async function submitUncovered(page) {
  await exampleCard(page);
  await page.click(byId('/claimant_role/nominee'));
  await page.click('#submit');
  await page.until('the message', () => document.getElementById('problem') !== null);
}
// The page's own render of a message, put into the page by hand: for Hindi, and for wording the server is not made to produce.
const problemIn = (page, problem, lang) => page.eval(async (p, l) => {
  const { renderProblem } = await import(`${location.origin}/static/problem.js`);
  const view = renderProblem(p, l);
  view.setAttribute('lang', l); // as in renderedIn
  document.body.append(view);
}, problem, lang);
// Chrome logs every refusal from the server (a 4xx) as a failed load, whatever the page does with it. A scene that gets one on purpose says so;
// the paths it asked are checked by the scene itself (posted).
const REFUSED = { allow: ['status of 422 (Unprocessable Entity)'] };

scene('a card with the bank not chosen says which answer is missing, and the message leads to it', async (page) => {
  await exampleCard(page);
  await page.choose(byId('/accounts/0/bank'), '');
  await page.click('#submit');
  await page.until('the message', () => document.getElementById('problem') !== null);
  const item = `${en('card.account', { n: 1 })}, ${en('q.bank')}: ${en('card.missing')}`;
  assert.equal(await focused(page), 'problem-h', 'the reader is taken to the message');
  const tree = await page.ax();
  assert.ok(tree.some((n) => n.role === 'heading' && n.name === en('error.heading') && n.props.level === 2), 'it has a level-2 heading');
  assert.ok(has(tree, 'region', en('error.heading')), 'and is a region named by it');
  assert.equal(await problemSays(page), `${en('error.heading')} ${en('error.incomplete')} ${item}`, 'it says what is wrong and lists the answer that is missing');
  assert.deepEqual(await problemLinks(page), [[item, '#/accounts/0/bank']], 'the item leads to the answer');
  assert.equal(await planShown(page), false, 'there is no plan');
  assert.deepEqual(posted(page), ['/api/case'], 'only the first step was asked of the server');
  await page.click('#problem a');
  assert.equal(await focused(page), '/accounts/0/bank', 'following the item puts the reader on the answer');
}, REFUSED);

scene('letters in an amount are refused on the page, naming the amount, without asking the server', async (page) => {
  await exampleCard(page);
  await page.fill(byId('/accounts/0/balance/low'), 'abc');
  await page.click('#submit');
  await page.until('the message', () => document.getElementById('problem') !== null);
  const item = `${en('card.account', { n: 1 })}, ${en('card.balance')}, ${en('card.balance.from')}: ${en('amount.number')}`;
  assert.equal(await focused(page), 'problem-h', 'the reader is taken to the message');
  assert.equal(await problemSays(page), `${en('error.heading')} ${en('error.amounts')} ${item}`, 'it says which amount is not valid, and why');
  assert.deepEqual(await problemLinks(page), [[item, '#/accounts/0/balance/low']], 'the item leads to the box');
  assert.deepEqual(posted(page), [], 'nothing was sent to the server');
  assert.equal(await planShown(page), false, 'there is no plan');
  await page.click('#problem a');
  assert.equal(await focused(page), '/accounts/0/balance/low', 'following the item puts the reader in the box');
});

scene('a case the engine does not cover says so, with the reason as the engine worded it', async (page) => {
  const asked = structuredClone(SAMPLE.draft);
  asked.claimant_role = 'nominee';
  const refusal = await engineSays(asked);
  assert.equal(refusal.error, 'not_covered', 'the engine does not cover a nominee claimant on accounts that have no nominee');
  await submitUncovered(page);
  assert.equal(await focused(page), 'problem-h', 'the reader is taken to the message');
  const tree = await page.ax();
  assert.ok(tree.some((n) => n.role === 'heading' && n.name === en('error.not_covered') && n.props.level === 2), 'it has a level-2 heading');
  assert.ok(has(tree, 'region', en('error.not_covered')), 'and is a region named by it');
  assert.equal(await problemSays(page), `${en('error.not_covered')} ${en('error.reason')} ${refusal.message}`, 'it says the case is not covered and gives the engine reason');
  assert.deepEqual(await problemLangs(page), [['en', refusal.message]], 'the reason is marked as English');
  assert.equal(await planShown(page), false, 'there is no plan');
  assert.deepEqual(posted(page), ['/api/case', '/api/route'], 'both steps were asked of the server');
}, REFUSED);

scene('changing an answer takes the message away', async (page) => {
  await submitUncovered(page);
  await page.click(byId('/claimant_role/legal_heir'));
  assert.equal(await problemShown(page), false, 'the message was about the old answers');
}, REFUSED);

scene('when the site cannot be reached the page says so and keeps the card; the next try that works shows the plan in its place', async (page) => {
  await exampleCard(page);
  await page.eval(() => {
    const real = window.fetch;
    window.fetch = () => Promise.reject(new TypeError('Failed to fetch'));
    window.restoreFetch = () => { window.fetch = real; };
  });
  await page.click('#submit');
  await page.until('the message', () => document.getElementById('problem') !== null);
  const tree = await page.ax();
  assert.ok(tree.some((n) => n.role === 'heading' && n.name === en('error.network') && n.props.level === 2), 'it has a level-2 heading');
  assert.ok(has(tree, 'region', en('error.network')), 'and is a region named by it');
  assert.equal(await focused(page), 'problem-h', 'the reader is taken to the message');
  assert.equal(await problemSays(page), en('error.network'), 'it says the site could not be reached, and nothing more');
  assert.ok(await page.eval(() => document.querySelector('form#card') !== null), 'the card is still there');
  await page.eval(() => window.restoreFetch());
  await page.click('#submit');
  await page.until('the plan', () => document.querySelector('#result') !== null);
  assert.equal(await problemShown(page), false, 'the message is gone');
  assert.equal(await focused(page), 'result-h', 'the reader is taken to the plan');
});

scene('on a Hindi page the reason for a case that is not covered stays in English, and the words around it are Hindi', async (page) => {
  const message = 'sbi-savings: this case needs a route that is not built yet';
  await problemIn(page, { ok: false, status: 422, slug: 'not_covered', message }, 'hi');
  assert.equal(await problemSays(page), `${hi('error.not_covered')} ${hi('error.reason')} ${message}`);
  assert.deepEqual(await problemLangs(page), [['en', message]], 'only the reason is marked as English');
});

scene('on a Hindi page the missing answers are listed in Hindi, and the ones on the card lead to it', async (page) => {
  await exampleCard(page); // the card the message leads to
  await problemIn(page, { ok: false, status: 422, slug: 'incomplete', pointers: ['/accounts/1/kind', '/accounts'] }, 'hi');
  const item = `${hi('card.account', { n: 2 })}, ${hi('q.kind')}: ${hi('card.missing')}`;
  assert.equal(await problemSays(page), `${hi('error.heading')} ${hi('error.incomplete')} ${item} ${hi('card.missing.accounts')}`);
  assert.deepEqual(await problemLinks(page), [[item, '#/accounts/1/kind']], 'an item for a question on the card leads to it; one with nothing to lead to does not');
});

scene('on a Hindi page the amounts that are not valid are listed in Hindi, each leading to its box', async (page) => {
  await exampleCard(page); // the card the message leads to
  await problemIn(page, { slug: 'amounts', amounts: [{ pointer: '/accounts/0/balance/low', slug: 'number' }, { pointer: '/accounts/1/balance/high', slug: 'order' }] }, 'hi');
  const items = [
    [`${hi('card.account', { n: 1 })}, ${hi('card.balance')}, ${hi('card.balance.from')}: ${hi('amount.number')}`, '#/accounts/0/balance/low'],
    [`${hi('card.account', { n: 2 })}, ${hi('card.balance')}, ${hi('card.balance.to')}: ${hi('amount.order')}`, '#/accounts/1/balance/high'],
  ];
  assert.equal(await problemSays(page), [hi('error.heading'), hi('error.amounts'), ...items.map(([text]) => text)].join(' '));
  assert.deepEqual(await problemLinks(page), items);
});

// Every request the page makes waits until a scene lets it go, so that what the page does in the meantime can be looked at.
// letGo(i) lets go of the i-th one waiting (the oldest by default); the page carries on from there as it would have.
async function holdRequests(page) {
  await page.eval(() => {
    const real = window.fetch.bind(window);
    window.held = [];
    window.fetch = (...args) => new Promise((resolve, reject) => { window.held.push(() => real(...args).then(resolve, reject)); });
    window.letGo = (i) => window.held.splice(i, 1)[0]();
  });
}
const heldNow = (page) => page.eval(() => window.held.length);
const letGo = (page, i = 0) => page.eval((n) => window.letGo(n), i);
const settle = (ms = 400) => new Promise((resolve) => setTimeout(resolve, ms)); // for a "nothing happened" check: it can only miss a late change, never fail on its own
// The words in the place the page keeps for telling you it is working: null if the page has no such place, '' if it has and it is empty.
const working = (page) => page.eval(() => { const el = document.getElementById('working'); return el === null ? null : el.innerText.trim(); });
const buttonBusy = (page) => page.eval(() => document.getElementById('submit').getAttribute('aria-disabled') === 'true');

scene('while the plan is being worked out the page says so and keeps the button where it is, and pressing it again asks for nothing more', async (page) => {
  await exampleCard(page);
  assert.equal(await working(page), '', 'the place for the message is on the page before it is needed, so a screen reader will say what is put in it');
  await holdRequests(page);
  await page.click('#submit');
  await page.until('the first step to be asked', () => window.held.length === 1);
  assert.equal(await working(page), en('card.working'), 'it says it is working');
  assert.equal(await buttonBusy(page), true, 'the button is marked as not available');
  assert.equal(await focused(page), 'submit', 'and the reader is not moved off it');

  await page.click('#submit');
  await settle(150);
  assert.equal(await heldNow(page), 1, 'a second press asks for nothing more');

  await letGo(page);
  await page.until('the second step to be asked', () => window.held.length === 1);
  assert.equal(await working(page), en('card.working'), 'it is still working between the steps');
  await letGo(page);
  await page.until('the plan', () => document.querySelector('#result') !== null);
  assert.equal(await working(page), '', 'the message goes when the plan comes');
  assert.equal(await buttonBusy(page), false, 'and the button is available again');
  assert.equal(await focused(page), 'result-h', 'the reader is taken to the plan');
});

scene('a plan that comes back after an answer was changed is not shown, and nothing more is asked for it', async (page) => {
  await exampleCard(page);
  await holdRequests(page);
  await page.click('#submit');
  await page.until('the first step to be asked', () => window.held.length === 1);
  await page.click(byId('/will/yes'));
  assert.equal(await working(page), '', 'the message about working is gone with the old answers');
  assert.equal(await buttonBusy(page), false, 'and the button is ready for the new ones');

  await letGo(page);
  await settle();
  assert.equal(await heldNow(page), 0, 'nothing more was asked for answers that have changed');
  assert.equal(await planShown(page), false, 'no plan for the old answers');
  assert.equal(await problemShown(page), false, 'and no message about them');
  assert.equal(await focused(page), '/will/yes', 'the reader was not taken away from the answer they were changing');
});

scene('of two plans asked for in a row, the one for the answers as they now stand is shown, whichever comes back last', async (page) => {
  await exampleCard(page);
  await holdRequests(page);
  await page.click('#submit'); // the example as it is
  await page.until('the first step to be asked', () => window.held.length === 1);
  await page.click(byId('/claimant_role/nominee')); // an answer the engine does not cover
  await page.click('#submit');
  await page.until('the second ask', () => window.held.length === 2);
  await letGo(page, 1); // the newer asks first
  await page.until('its second step', () => window.held.length === 2);
  await letGo(page, 1);
  await page.until('the message', () => document.getElementById('problem') !== null);

  await letGo(page, 0); // the older one comes back last
  await settle();
  assert.equal(await heldNow(page), 0, 'nothing more was asked for the old answers');
  assert.equal(await planShown(page), false, 'the plan for the old answers did not take the message\'s place');
  assert.equal(await problemShown(page), true, 'the message about the new answers is still there');
  assert.equal(await focused(page), 'problem-h', 'and the reader was left where it took them');
}, REFUSED);

// Switching the language: the page is drawn again in the other one. What was typed, every answer on the card, the words behind the answers that
// were not changed, and a plan or a message already shown all stay; a plan being asked for is not let go of, since no answer has changed.
const page_says = async (page) => squash(await page.eval(() => document.body.innerText));

// The Hindi page says nothing of its own review, whatever HINDI_REVIEWED in static/strings.js says (the user, 4 Dec 2026): the flag gates "Listen" (the copilot and the voice control have flags of their own for their draft notices), not a line of the page.
scene('choosing Hindi puts the page in Hindi, with no notice about its review; choosing English puts the English back', async (page) => {
  await page.choose('#lang', 'hi');
  assert.deepEqual(await page.eval(() => ({ html: document.documentElement.lang, title: document.title, chosen: document.getElementById('lang').value })),
    { html: 'hi', title: hi('app.title'), chosen: 'hi' }, 'the page says it is Hindi, in its title too, and the choice shows what was chosen');
  assert.ok((await page.ax()).some((n) => n.role === 'heading' && n.name === hi('app.title') && n.props.level === 1), 'the main heading is Hindi');
  const said = await page_says(page);
  const at = (s) => said.indexOf(squash(s));
  assert.deepEqual(LIMITS_SAID.filter((p) => p.test(said)).map(String), [], 'the Hindi page states no limit of the project, and no notice about its review');
  assert.ok(at(hi('start.line')) >= 0, 'the Hindi words of the page are there');
  assert.equal(at(en('start.line')), -1, 'no English is left in the words of the page');
  assert.equal(await focused(page), 'lang', 'the reader is left on the control they used');

  await page.choose('#lang', 'en');
  assert.deepEqual(await page.eval(() => ({ html: document.documentElement.lang, title: document.title, chosen: document.getElementById('lang').value })),
    { html: 'en', title: en('app.title'), chosen: 'en' }, 'and back to English');
  const back = await page_says(page);
  assert.ok(back.includes(squash(en('start.line'))), 'the English words are back');
  assert.deepEqual(LIMITS_SAID.filter((p) => p.test(back)).map(String), [], 'still with no notice about the Hindi');
  assert.equal(await focused(page), 'lang', 'the reader is still on the control they used');
});

scene('switching the language keeps every answer on the card, and the words behind the answers that were not changed', async (page) => {
  await exampleCard(page);
  await page.choose(byId('/accounts/0/bank'), 'icici');
  const answers = () => page.eval(() => [...new FormData(document.querySelector('form#card'))]);
  const quoted = (pointer) => page.eval((p) => document.querySelector(`[data-pointer="${p}"]`)?.checkVisibility() ?? false, pointer);
  const others = Object.keys(SAMPLE.draft.evidence).filter((p) => p !== '/accounts/0/bank');
  const before = await answers();
  assert.equal(await quoted('/accounts/0/bank'), false, 'to start with, the changed answer shows no words behind it');

  for (const lang of ['hi', 'en']) {
    await page.choose('#lang', lang);
    assert.equal(await page.eval(() => document.getElementById('card-h').textContent), t('card.heading', lang), `${lang}: the card is in the language chosen`);
    assert.deepEqual(await answers(), before, `${lang}: every answer on the card is as it was, the changed one too`);
    assert.equal(await quoted('/accounts/0/bank'), false, `${lang}: the changed answer does not get the words behind the old one back`);
    for (const p of others) assert.equal(await quoted(p), true, `${lang}: ${p} keeps the words written behind it`);
    assert.equal(await focused(page), 'lang', `${lang}: the reader is left on the control they used`);
  }
});

scene('switching the language on the screen for the words keeps the words, and the screen', async (page) => {
  await words(page, 'my own words');
  for (const lang of ['hi', 'en']) {
    await page.choose('#lang', lang);
    assert.equal(await page.eval(() => document.getElementById('intake-h').textContent), t('intake.heading', lang), `${lang}: the screen is in the language chosen`);
    assert.equal(await page.eval(() => document.getElementById('situation').value), 'my own words', `${lang}: what was typed is kept`);
    assert.equal(await focused(page), 'lang', `${lang}: the reader is left on the control they used`);
  }
});

scene('switching the language shows the plan again in the other language, without asking for it again', async (page) => {
  await planFor(page);
  const first = FIXTURE.plans[0];
  for (const lang of ['hi', 'en']) {
    await page.choose('#lang', lang);
    const title = t('plan.title', lang, { n: 1, bank: t(`opt.${first.bank}`, lang), kind: t(`kind.${first.kind}`, lang) });
    assert.equal(await page.eval(() => document.getElementById('result-h')?.textContent), t('result.heading', lang), `${lang}: the plan has its heading in the language chosen`);
    assert.ok(squash(await page.eval(() => document.getElementById('result').innerText)).includes(squash(title)), `${lang}: and the first account's title`);
    assert.deepEqual(posted(page), ['/api/case', '/api/route'], `${lang}: nothing more was asked of the server`);
    assert.equal(await focused(page), 'lang', `${lang}: the reader is left on the control they used`);
  }
});

scene('switching the language shows a message about the case again in the other language, with the engine\'s reason still in English', async (page) => {
  await submitUncovered(page);
  const [[, reason]] = await problemLangs(page);
  await page.choose('#lang', 'hi');
  assert.equal(await problemSays(page), `${hi('error.not_covered')} ${hi('error.reason')} ${reason}`, 'the words around the reason are Hindi');
  assert.deepEqual(await problemLangs(page), [['en', reason]], 'the reason is still marked as English');
  assert.equal(await focused(page), 'lang', 'the reader is left on the control they used');
  await page.choose('#lang', 'en');
  assert.equal(await problemSays(page), `${en('error.not_covered')} ${en('error.reason')} ${reason}`, 'and back in English');
}, REFUSED);

scene('a plan being worked out when the language is switched still arrives, in the new language', async (page) => {
  await exampleCard(page);
  await holdRequests(page);
  await page.click('#submit');
  await page.until('the first step to be asked', () => window.held.length === 1);
  await page.choose('#lang', 'hi');
  assert.equal(await working(page), hi('card.working'), 'the page still says it is working, now in the new language');
  assert.equal(await buttonBusy(page), true, 'and the button is still marked as not available');

  await letGo(page);
  await page.until('the second step to be asked', () => window.held.length === 1);
  await letGo(page);
  await page.until('the plan', () => document.querySelector('#result') !== null);
  assert.equal(await page.eval(() => document.getElementById('result-h').textContent), hi('result.heading'), 'the plan comes in the new language');
  assert.equal(await working(page), '', 'the message goes when the plan comes');
  assert.equal(await buttonBusy(page), false, 'and the button is available again');
  assert.equal(await focused(page), 'result-h', 'the reader is taken to the plan');
  assert.deepEqual(posted(page), ['/api/case', '/api/route'], 'and the server was asked for it once');
});

// A text with no Hindi is shown in English: the page marks it as English (so a screen reader reads it as English) and says, above the plan, that
// some of the text is only in English. A text that has Hindi, and the English page, say nothing of the kind.
// The texts that fell back are the ones view.js flags; the page must mark exactly those.
const fellBack = (view) => (view && typeof view === 'object' ? (view.fallback === true ? [view.text] : Object.values(view).flatMap(fellBack)) : []);
// The plan's own marks: every element with a language of its own, but the sources' titles and places in them (always the document's own English,
// and marked already) and the bank's own names for its documents (the next scene).
const markedTexts = (page) => page.eval(() => [...document.querySelectorAll('#result [lang]')]
  .filter((x) => !x.matches('.src-title, .src-locator') && !x.closest('.doc-name, .doc-form')).map((x) => [x.lang, x.textContent]));
const noticesIn = (page) => page.eval(() => [...document.querySelectorAll('#result p.notice')].map((p) => p.textContent));

// One text of each kind the plan shows without Hindi: the note about the bank's policy, a limit, a note on an account, a condition, a note on a route,
// and (through the labels) a document.
const lacking = () => {
  const result = structuredClone(FIXTURE);
  const [first, second] = result.plans;
  for (const text of [result.notes[0].text, first.threshold.text, second.notes[0].text, first.branches[0].conditions[0].text, first.branches[0].notes[0].text]) text.hi = null;
  const docs = structuredClone(DOC_INFO);
  docs.claim_form.label.hi = null;
  return { result, docs };
};

scene('on a Hindi page every text that has no Hindi is shown in English, marked as English, under a notice above the plan that says so', async (page) => {
  const { result, docs } = lacking();
  const view = resultView(result, 'hi', docs);
  assert.ok(view.fallbackCount >= 6, 'the plan has a text of each kind without Hindi');
  await renderedIn(page, result, 'hi', docs);

  const marked = await markedTexts(page);
  assert.deepEqual(marked.map(([lang]) => lang), marked.map(() => 'en'), 'each is marked as English');
  assert.deepEqual(marked.map(([, text]) => text).sort(), fellBack(view).sort(), 'and they are the texts that fell back, no more and no fewer');
  assert.equal(marked.length, view.fallbackCount, 'as many as the view counted');

  assert.deepEqual((await noticesIn(page)).filter((s) => s === hi('hindi.fallback')), [hi('hindi.fallback')], 'the notice is there, once');
  assert.ok(await page.eval((said) => {
    const notice = [...document.querySelectorAll('#result p.notice')].find((p) => p.textContent === said);
    return [...document.querySelectorAll('#result [lang]')].filter((x) => !x.matches('.src-title, .src-locator') && !x.closest('.doc-name, .doc-form'))
      .every((x) => Boolean(notice.compareDocumentPosition(x) & Node.DOCUMENT_POSITION_FOLLOWING));
  }, hi('hindi.fallback')), 'and it comes before every text it is about');
});

scene('with every text in Hindi, or on the English page, no text is marked as English and there is no notice about English', async (page) => {
  await renderedIn(page, FIXTURE, 'hi');
  assert.deepEqual(await markedTexts(page), [], 'a plan whose every text has Hindi marks none of its words');
  assert.deepEqual((await noticesIn(page)).filter((s) => s === hi('hindi.fallback')), [], 'and has no notice about English');

  await page.eval(() => document.getElementById('result').remove());
  const { result, docs } = lacking();
  await renderedIn(page, result, 'en', docs);
  assert.deepEqual(await markedTexts(page), [], 'on the English page a text with no Hindi is just English');
  assert.deepEqual((await noticesIn(page)).filter((s) => s === en('hindi.fallback')), [], 'and no notice');
});

scene('on a Hindi page the bank\'s own name for a document and its form are marked as English; on the English page they are just words', async (page) => {
  const view = resultView(FIXTURE, 'hi', DOC_INFO);
  const docsOf = (groups) => groups.flatMap((g) => g.items.flatMap((i) => i.docs));
  const names = view.plans.flatMap((p) => p.branches.flatMap((b) => [...docsOf(b.needs), ...b.packages.flatMap(docsOf)]))
    .flatMap((d) => [['en', d.name], ...(d.form ? [['en', d.form]] : [])]);
  assert.ok(names.length > 10, 'the plan names many documents');
  const marks = () => page.eval(() => [...document.querySelectorAll('#result .doc-name [lang], #result .doc-form [lang]')].map((x) => [x.lang, x.textContent]));

  await renderedIn(page, FIXTURE, 'hi');
  assert.deepEqual(await marks(), names, 'each name, and each form number, is marked');
  assert.equal(await page.eval(() => document.querySelector('#result .doc-name').textContent), `${hi('doc.name')} ${names[0][1]}`, 'with the words around it still Hindi, and nothing added to what is read');

  await page.eval(() => document.getElementById('result').remove());
  await renderedIn(page, FIXTURE, 'en');
  assert.deepEqual(await marks(), [], 'on the English page nothing needs marking');
});

// The answers on the card as the form would send them, and the values they make.
const answersOn = (page) => page.eval(() => [...new FormData(document.querySelector('form#card'))]);
const valuesOf = (entries) => { const fd = new FormData(); for (const [name, value] of entries) fd.append(name, value); return valuesFromFormData(fd); };

// "Read my situation": the words in the box go to the server's reader, and what comes back fills the details card, with the person's own words
// behind each answer and a note for whatever could not be read. Nothing is sent until the button is pressed, and the person sees the card before any plan.
// `reading` is the place the page keeps for saying it is reading (null: no such place, '': it is there and empty); `notices` is the list of notes under the card.
const reading = (page) => page.eval(() => { const el = document.getElementById('reading'); return el === null ? null : el.innerText.trim(); });
const readBusy = (page) => page.eval(() => document.getElementById('read').getAttribute('aria-disabled') === 'true');
const notices = (page) => page.eval(() => {
  const el = document.getElementById('notices');
  return el === null ? null : [...el.querySelectorAll('li')].map((li) => li.innerText.replace(/\s+/g, ' ').trim());
});
const quotesShown = (page) => page.eval(() => Object.fromEntries([...document.querySelectorAll('form#card .quote')]
  .filter((q) => q.checkVisibility()).map((q) => [q.dataset.pointer, q.querySelector('q').textContent])));
// The box under the notice that what is written goes to an AI service (static/consent.js) is not ticked at any load of the page, so a scene that sends something ticks it first. One tick is a tick on
// every form of the page (the section "the tick-box" below is what says so), so a scene that has ticked one has ticked them all.
async function agree(page, where) {
  if (!(await page.eval((w) => document.getElementById(`consent-${w}-box`).checked, where))) await page.click(`#consent-${where}-box`);
}
async function readThe(page, text) {
  await typing(page);
  await agree(page, 'situation');
  await page.fill('#situation', text);
  await page.click('#read');
}
const theCard = (page) => page.until('the details card', () => document.querySelector('form#card') !== null);
const theMessage = (page) => page.until('the message', () => document.getElementById('problem') !== null);

scene('reading the words fills the card with what was said, shows the words behind each answer, and takes the reader to the card', async (page) => {
  await readThe(page, TEXTS.found);
  await theCard(page);
  const expected = blankValues();
  expected.claimant_role = 'legal_heir';
  Object.assign(expected.accounts[0], { bank: 'sbi', kind: 'savings', nominee: 'no' });
  assert.deepEqual(valuesOf(await answersOn(page)), expected, 'what was said is answered, and what was not said is not');
  assert.deepEqual(await quotesShown(page), {
    '/accounts/0/bank': 'SBI', '/accounts/0/kind': 'savings account', '/accounts/0/nominee': 'nominee nahi hai', '/claimant_role': 'Main unka beta hoon',
  }, 'the words behind each answer are shown');
  assert.equal(await focused(page), 'card-h', 'the reader is taken to the card');
  assert.equal(await page.eval(() => document.getElementById('situation')), null, 'the screen for the words gave way to the card');
  assert.equal((await page_says(page)).includes(squash(en('sample.note'))), false, 'it is not said to be the example');
  assert.equal(await notices(page), null, 'nothing was left unread, so there is nothing to check');
  assert.equal(await reading(page), null, 'and what the screen said while it read went with it');
  assert.deepEqual(posted(page), ['/api/intake'], 'the server was asked to read the words, and nothing else');
});

scene('words that could not be matched leave the card unanswered, and the reader is told to check', async (page) => {
  await readThe(page, TEXTS.unmatched);
  await theCard(page);
  assert.deepEqual(valuesOf(await answersOn(page)), blankValues(), 'nothing is answered');
  assert.deepEqual(await quotesShown(page), {}, 'and no words are shown behind an answer');
  assert.deepEqual(await notices(page), [en('notice.quote_not_found')], 'the reader is asked to check');
  assert.equal(await focused(page), 'card-h', 'the reader is taken to the card');
});

scene('a bank the page does not cover is left out, and the reader is told so', async (page) => {
  await readThe(page, TEXTS.other_bank);
  await theCard(page);
  assert.deepEqual(valuesOf(await answersOn(page)), blankValues(), 'that account is not on the card');
  assert.deepEqual(await notices(page), [en('notice.bank_not_covered')]);
});

scene('when the words cannot be read the reader is told so, keeps what they wrote, and the questions are still the way on; going back takes the message away', async (page) => {
  await readThe(page, TEXTS.unusable);
  await theMessage(page);
  assert.equal(await problemSays(page), squash(en('error.intake_failed')));
  assert.equal(await focused(page), 'problem-h', 'the reader is taken to the message');
  assert.equal(await page.eval(() => document.querySelector('form#card')), null, 'there is no card');
  assert.equal(await page.eval(() => document.getElementById('situation').value), TEXTS.unusable, 'their words are still in the box');
  assert.equal(await reading(page), '', 'it no longer says it is reading');
  assert.equal(await readBusy(page), false, 'and the button is available again');
  assert.deepEqual(posted(page), ['/api/intake']);
  await backToStart(page);
  assert.equal(await problemShown(page), false, 'going back to the first screen takes the message about the words away');
  await startPictures(page);
  assert.equal(await flowAt(page), '/accounts/0/bank', 'the questions are still the way on');
}, { allow: ['status of 502 (Bad Gateway)'] });

for (const [what, text, key, vars] of [
  ['nothing written', '', 'reject.empty', {}],
  ['a long number', 'papa guzar gaye. account 123456789012 hai.', 'reject.long_number', {}],
  ['more than the reader takes', 'a'.repeat(MAX_TEXT + 1), 'reject.too_long', { max: MAX_TEXT }],
]) {
  scene(`a text the server will not read (${what}) is turned back with the reason, and there is no card`, async (page) => {
    await readThe(page, text);
    await theMessage(page);
    assert.equal(await problemSays(page), squash(`${en('error.rejected')} ${en(key, vars)}`));
    assert.equal(await focused(page), 'problem-h', 'the reader is taken to the message');
    assert.equal(await page.eval(() => document.querySelector('form#card')), null, 'there is no card');
    assert.equal(await reading(page), '', 'it no longer says it is reading');
    assert.deepEqual(posted(page), ['/api/intake']);
  }, REFUSED);
}

scene('while the words are being read the page says so and keeps the button where it is, and pressing it again sends nothing more', async (page) => {
  await typing(page);
  assert.equal(await reading(page), '', 'the place for the message is on the page before it is needed, so a screen reader will say what is put in it');
  await holdRequests(page);
  await readThe(page, TEXTS.found);
  await page.until('the words to be sent', () => window.held.length === 1);
  assert.equal(await reading(page), en('intake.working'), 'it says it is reading');
  assert.equal(await readBusy(page), true, 'the button is marked as not available');
  assert.equal(await focused(page), 'read', 'and the reader is not moved off it');

  await page.click('#read');
  await settle(150);
  assert.equal(await heldNow(page), 1, 'a second press sends nothing more');

  await letGo(page);
  await theCard(page);
  assert.equal(await reading(page), null, 'the screen for the words goes when the card comes, and the message with it');
});

scene('a reading that comes back after the reader has gone back from the words and on to the example is not shown', async (page) => {
  await holdRequests(page);
  await readThe(page, TEXTS.found);
  await page.until('the words to be sent', () => window.held.length === 1);
  await backToStart(page);
  await example(page);
  await theCard(page);
  assert.equal(await reading(page), null, 'the screen for the words is gone');
  const before = await answersOn(page);
  await letGo(page);
  await settle();
  assert.deepEqual(await answersOn(page), before, 'the late reading changes nothing');
  assert.equal(await notices(page), null);
  assert.equal(await reading(page), null);
});

// What the reader wrote or answered is theirs: the button that would clear it ("Start again") asks first, in a dialog (the browser holds the page still behind it,
// keeps Tab inside it and lets Escape close it). Until the reader answers nothing is cleared. The answer that loses nothing comes first, has the
// focus and is what Escape means; either answer puts the reader back on the button they pressed. The browser closes a dialog a moment after the answer, so a scene waits
// for the question to go before it looks at what the answer did.
const asked = (page) => page.eval(() => {
  const box = document.getElementById('confirm');
  return box === null ? null : {
    said: box.innerText.replace(/\s+/g, ' ').trim(),
    buttons: [...box.querySelectorAll('button')].map((b) => b.id),
    modal: box.tagName === 'DIALOG' && box.open && box.matches(':modal'),
    named: document.getElementById(box.getAttribute('aria-labelledby'))?.textContent === box.querySelector('p').textContent,
  };
});
const askedIn = (say, question, yes) => ({ said: squash(`${say(question)} ${say('confirm.keep')} ${say(yes)}`), buttons: ['confirm-keep', 'confirm-yes'], modal: true, named: true });
const answered = (page) => page.until('the question to be answered', () => document.getElementById('confirm') === null);

scene('the question is asked in the page\'s language, Tab goes to the other answer, and Escape is the answer that loses nothing', async (page) => {
  await page.choose('#lang', 'hi');
  await exampleCard(page);
  await page.click(byId('/will/yes'));
  const mine = await answersOn(page);
  await page.click('#clear');
  assert.deepEqual(await asked(page), askedIn(hi, 'confirm.clear', 'card.reset'), 'asked in Hindi');
  assert.deepEqual(await faults(page), [], 'a reader with no mouse, no sight or poor sight is not let down by the question');
  await page.key('Tab');
  assert.equal(await focused(page), 'confirm-yes', 'Tab goes to the other answer');
  await page.key('Escape');
  await answered(page);
  assert.equal(await focused(page), 'clear', 'the reader is back on the button they pressed');
  assert.deepEqual(await answersOn(page), mine, 'and nothing was cleared');
});

scene('a browser without dialogs asks with its own question box, and the answer means the same', async (page) => {
  await page.eval(() => { delete HTMLDialogElement.prototype.showModal; window.agree = false; window.confirm = (said) => { window.said = said; return window.agree; }; });
  await exampleCard(page);
  await page.click(byId('/will/yes'));
  const mine = await answersOn(page);
  await page.click('#clear');
  assert.equal(await page.eval(() => window.said), en('confirm.clear'), 'it asks, in the page\'s language');
  assert.equal(await asked(page), null, 'but not in a dialog of the page\'s own');
  assert.deepEqual(await answersOn(page), mine, 'and "no" clears nothing');
  await page.eval(() => { window.agree = true; });
  await page.click('#clear');
  await page.until('the page to start again', () => document.getElementById('pictures') !== null && document.querySelector('form#card') === null && !document.querySelector('main').hasAttribute('aria-busy'));
});

scene('"Clear everything and start again" asks first; keeping changes nothing, and clearing gives the page as new, in the language it was in', async (page) => {
  assert.equal(await page.eval(() => document.getElementById('clear')), null, 'there is nothing to clear before a card is on the page');
  await page.choose('#lang', 'hi');
  await exampleCard(page);
  const mine = await answersOn(page);

  await page.click('#clear');
  assert.deepEqual(await asked(page), askedIn(hi, 'confirm.clear', 'card.reset'), 'it asks first, in Hindi, even for a card nobody changed; the answer that clears says what it does');
  assert.equal(await focused(page), 'confirm-keep', 'with the reader on the answer that loses nothing');
  await page.click('#confirm-keep');
  await answered(page);
  assert.equal(await focused(page), 'clear', 'the reader is back on the button they pressed');
  assert.deepEqual(await answersOn(page), mine, 'nothing was cleared');

  await page.click('#clear');
  await page.click('#confirm-yes');
  await page.until('the page to start again', () => document.getElementById('pictures') !== null && document.querySelector('form#card') === null && !document.querySelector('main').hasAttribute('aria-busy'));
  await typing(page);
  assert.equal(await page.eval(() => document.getElementById('situation').value), '', 'what was written is gone');
  assert.equal(await page.eval(() => document.documentElement.lang), 'hi', 'the page is in the language it was in');
  assert.equal(await page.eval(() => location.search), '?lang=hi', 'and its address says so, as the privacy link does');
});

scene('what a reader taps is big: each button, list, box and choice is at least 52 px high and wide (the three step circles 44), and a choice that is made looks made', async (page) => {
  await exampleCard(page);
  await page.click(byId('/will/yes'));
  // The one exception is the step circles in the bar: three of them have to fit beside Listen at 320 px (style.css), so they are 44 px, the size WCAG 2.5.5 asks for.
  const under = (floor, within) => page.eval((floor, within) => [...document.querySelectorAll(within)].filter((el) => el.checkVisibility())
    .map((el) => [el, el.getBoundingClientRect()]).filter(([, r]) => r.width < floor || r.height < floor)
    .map(([el, r]) => `${el.tagName.toLowerCase()}${el.id ? `#${el.id}` : ''} is ${Math.round(r.width)} by ${Math.round(r.height)} px`), floor, within);
  const small = await under(52, 'button:not(#steps button), select, input[type=text], label.opt');
  assert.deepEqual(small, [], 'too small to tap with a thumb');
  assert.deepEqual(await under(44, '#steps button'), [], 'the step circles are at least 44 px');
  assert.ok(await page.eval(() => document.querySelectorAll('#steps button').length) >= 1, 'and there is a step circle to measure (the card: a step whose heading is not on the page is not a button, and the question box is no step)');
  const look = (answer) => page.eval((a) => { const s = getComputedStyle(document.getElementById(`/will/${a}`).closest('label')); return [s.borderTopWidth, s.backgroundColor]; }, answer);
  const [chosen, other] = [await look('yes'), await look('no')];
  assert.deepEqual([chosen[0], other[0]], ['2px', '2px'], 'every choice has a border all round, as a button has');
  assert.notEqual(chosen[1], other[1], 'the answer that is chosen looks chosen');
});

scene('changing the language while the words are being read keeps the message and the busy button, in the new language', async (page) => {
  await holdRequests(page);
  await readThe(page, TEXTS.found);
  await page.until('the words to be sent', () => window.held.length === 1);
  await page.choose('#lang', 'hi');
  assert.equal(await reading(page), hi('intake.working'));
  assert.equal(await readBusy(page), true);
  await letGo(page);
  await theCard(page);
  assert.equal(await reading(page), null);
  assert.equal(await focused(page), 'card-h');
});

// "Ask about the documents": a question goes to the server, and what comes back is shown as the documents' own words with where each comes from, or as
// the plain statement that the documents do not say, or as what went wrong. Nothing is sent until the button is pressed, and the answer is for the
// question as it was sent. `asking` is the place the page keeps for saying it is looking (null: no such place, '': it is there and empty).
const asking = (page) => page.eval(() => { const el = document.getElementById('asking'); return el === null ? null : el.innerText.trim(); });
const askBusy = (page) => page.eval(() => document.getElementById('ask-send').getAttribute('aria-disabled') === 'true');
const questionIn = (page) => page.eval(() => document.getElementById('question').value);
async function askThe(page, question) {
  await agree(page, 'question');
  await page.fill('#question', question);
  await page.click('#ask-send');
}
const theAnswer = (page) => page.until('the answer', () => document.getElementById('answer') !== null);
const answerShown = (page) => page.eval(() => document.getElementById('answer') !== null);
const answerSays = (page) => page.eval(() => document.getElementById('answer').innerText.replace(/\s+/g, ' ').trim());
const answerHeading = (page) => page.eval(() => document.getElementById('answer-h').innerText.trim());
// `within` is where to look: the answer under the question on the page, or one request of a reading in the letter box.
const passagesShown = (page, within = '#answer') => page.eval((root) => [...document.querySelectorAll(`${root} figure`)].map((f) => ({
  text: f.querySelector('blockquote').innerText.replace(/\s+/g, ' ').trim(),
  lang: f.querySelector('blockquote').lang,
  source: f.querySelector('figcaption').innerText.replace(/\s+/g, ' ').trim(),
  sourceLang: f.querySelector('figcaption [lang]')?.lang,
})), within);
// A passage as the page should show it: the document's words, marked English, and under them where they come from (a date only where there is one).
const passageView = ({ citation: c, text }, lang) => ({
  text: squash(text),
  lang: 'en',
  source: squash(`${t('ask.source', lang)} ${c.source_title}, ${c.locator}${c.as_of ? ` (${t('dated.as_of', lang, { date: fmtDate(c.as_of, lang) })})` : ''}`),
  sourceLang: 'en',
});

scene('the question box has its label, what the answer will be, and the notice that the question goes to an AI service', async (page) => {
  const tree = await page.ax();
  assert.ok(tree.some((n) => n.role === 'heading' && n.name === en('ask.heading') && n.props.level === 2), 'the section has its heading');
  assert.ok(has(tree, 'textbox', en('ask.label')), 'the box for the question, named by its label');
  assert.ok(has(tree, 'button', en('ask.send')), 'the button that asks');
  assert.deepEqual(await page.eval(() => document.getElementById('question').getAttribute('aria-describedby').split(' ').map((id) => document.getElementById(id).innerText.trim())),
    [en('ask.hint'), en('ask.ai')], 'what the answer will be and where the question goes are tied to the box');
  assert.equal(await asking(page), '', 'the place for the message is on the page before it is needed, so a screen reader will say what is put in it');
  assert.equal(await answerShown(page), false, 'no answer before a question is asked');
  assert.deepEqual(posted(page), [], 'nothing is sent until the button is pressed');
});

scene('a question is answered with the documents\' own words and where each comes from, and the reader is taken to the answer', async (page) => {
  const shown = ANSWERS.several.passages;
  assert.ok(shown.length === 3 && shown.some((p) => p.citation.as_of) && shown.some((p) => !p.citation.as_of), 'the test question has dated and undated sources');
  await askThe(page, ASK.several);
  await theAnswer(page);
  assert.equal(await answerHeading(page), en('ask.found'));
  assert.deepEqual(await passagesShown(page), shown.map((p) => passageView(p, 'en')), 'each passage as the server sent it, in its order, marked English, with its source');
  assert.equal(await focused(page), 'answer-h', 'the reader is taken to the answer');
  assert.equal(await questionIn(page), ASK.several, 'their question is still in the box');
  assert.equal(await asking(page), '', 'it no longer says it is looking');
  assert.equal(await askBusy(page), false, 'and the button is available again');
  assert.deepEqual(posted(page), ['/api/ask'], 'the server was asked the question, and nothing else');
  assert.equal((await answerSays(page)).includes(squash(en('hindi.fallback'))), false, 'on the English page there is no notice about English');
});

scene('a question the documents do not answer is told so, with no passage shown in their name', async (page) => {
  await askThe(page, ASK.none);
  await theAnswer(page);
  assert.equal(await answerHeading(page), en('ask.none'));
  assert.equal(await answerSays(page), squash(en('ask.none')), 'it says that, and nothing else');
  assert.deepEqual(await passagesShown(page), []);
  assert.equal(await focused(page), 'answer-h', 'the reader is taken to the answer');
  assert.deepEqual(posted(page), ['/api/ask']);
});

scene('a question that could not be answered is said so, the question is kept, and it can be asked again', async (page) => {
  await askThe(page, ASK.unusable);
  await theAnswer(page);
  assert.equal(await answerSays(page), squash(en('error.ask_failed')));
  assert.equal(await focused(page), 'answer-h', 'the reader is taken to the message');
  assert.equal(await questionIn(page), ASK.unusable, 'their question is still in the box');
  assert.equal(await asking(page), '', 'it no longer says it is looking');
  assert.equal(await askBusy(page), false, 'and the button is available again');
  await page.click('#ask-send');
  await page.until('the second ask', () => performance.getEntriesByType('resource').filter((r) => r.name.endsWith('/api/ask')).length === 2);
}, { allow: ['status of 502 (Bad Gateway)'] });

for (const [what, question, key, vars] of [
  ['nothing written', '', 'reject.empty', {}],
  ['a long number', 'papa ka account 123456789012 hai, kya claim ho sakta hai?', 'reject.long_number', {}],
  ['more than the reader takes', 'a'.repeat(MAX_TEXT + 1), 'reject.too_long', { max: MAX_TEXT }],
]) {
  scene(`a question the server will not take (${what}) is turned back with the reason`, async (page) => {
    await askThe(page, question);
    await theAnswer(page);
    assert.equal(await answerSays(page), squash(`${en('error.rejected')} ${en(key, vars)}`));
    assert.equal(await focused(page), 'answer-h', 'the reader is taken to the message');
    assert.equal(await asking(page), '', 'it no longer says it is looking');
    assert.deepEqual(posted(page), ['/api/ask']);
  }, REFUSED);
}

scene('while a question is looked up the page says so and keeps the button where it is, and pressing it again sends nothing more', async (page) => {
  await holdRequests(page);
  await askThe(page, ASK.found);
  await page.until('the question to be sent', () => window.held.length === 1);
  assert.equal(await asking(page), en('ask.working'), 'it says it is looking');
  assert.equal(await askBusy(page), true, 'the button is marked as not available');
  assert.equal(await focused(page), 'ask-send', 'and the reader is not moved off it');

  await page.click('#ask-send');
  await settle(150);
  assert.equal(await heldNow(page), 1, 'a second press sends nothing more');

  await letGo(page);
  await theAnswer(page);
  assert.equal(await asking(page), '', 'the message goes when the answer comes');
  assert.equal(await askBusy(page), false, 'and the button is available again');
});

scene('an answer that comes back after the question was changed is not shown, and the reader is left where they were', async (page) => {
  await holdRequests(page);
  await askThe(page, ASK.found);
  await page.until('the question to be sent', () => window.held.length === 1);
  await page.fill('#question', ASK.none);
  assert.equal(await asking(page), '', 'the message about looking is gone with the old question');
  assert.equal(await askBusy(page), false, 'and the button is ready for the new one');

  await letGo(page);
  await settle();
  assert.equal(await heldNow(page), 0, 'nothing more was asked');
  assert.equal(await answerShown(page), false, 'nothing is shown for the old question');
  assert.equal(await focused(page), 'question', 'the reader was not taken away from the question they were changing');
});

scene('changing the question takes away the answer to the old one', async (page) => {
  await askThe(page, ASK.found);
  await theAnswer(page);
  await page.fill('#question', ASK.none);
  assert.equal(await answerShown(page), false, 'an answer is only for the question it was found for');
  assert.equal(await questionIn(page), ASK.none, 'and what they are typing is left alone');
});

scene('choosing Hindi draws the answer in Hindi: the passages stay English and marked, with a notice, and the question stays', async (page) => {
  await askThe(page, ASK.found);
  await theAnswer(page);
  await page.choose('#lang', 'hi');
  assert.equal(await answerHeading(page), hi('ask.found'));
  assert.ok((await answerSays(page)).includes(squash(hi('hindi.fallback'))), 'it says some of the text is only in English');
  assert.deepEqual(await passagesShown(page), ANSWERS.found.passages.map((p) => passageView(p, 'hi')));
  assert.equal(await questionIn(page), ASK.found, 'their question is still in the box');
  assert.ok(has(await page.ax(), 'textbox', hi('ask.label')), 'and the box is in Hindi');

  await page.choose('#lang', 'en');
  assert.equal((await answerSays(page)).includes(squash(en('hindi.fallback'))), false, 'back in English the notice goes');
  assert.deepEqual(await passagesShown(page), ANSWERS.found.passages.map((p) => passageView(p, 'en')));
});

scene('with no model the page says questions are switched off and has no question box', async (page) => {
  assert.ok((await page.ax()).some((n) => n.role === 'heading' && n.name === en('ask.heading')), 'the section is still there');
  assert.ok(squash(await page.eval(() => document.body.innerText)).includes(squash(en('error.ask_unavailable'))), 'and says so');
  assert.equal(await page.eval(() => document.getElementById('question')), null, 'there is no box');
  assert.equal(await page.eval(() => document.getElementById('ask-send')), null, 'and no button');
}, { url: BARE_URL });

// ---- the allowance on calls to the model (app/limits.py): reading words and asking questions draw on the same one. MINUTE_CAP_URL and DAY_CAP_URL are apps
// whose allowance, for a minute and for a day, is a single call: the first call is answered and the next one is turned away with a 429 (which the browser logs).
const TOO_MANY = { allow: ['status of 429 (Too Many Requests)'] };
for (const [what, url, key] of [['a minute', MINUTE_CAP_URL, 'error.rate_limited'], ['a day', DAY_CAP_URL, 'error.daily_limit']]) {
  scene(`a question over the allowance for ${what} is turned back with the reason, in either language; the question and the card from before are kept, and it can be asked again`, async (page) => {
    await readThe(page, TEXTS.found);
    await theCard(page);
    const answers = await answersOn(page);
    await askThe(page, ASK.found);
    await theAnswer(page);
    assert.equal(await answerSays(page), squash(en(key)));
    assert.equal(await focused(page), 'answer-h', 'the reader is taken to the message');
    assert.equal(await questionIn(page), ASK.found, 'their question is still in the box');
    assert.equal(await asking(page), '', 'it no longer says it is looking');
    assert.equal(await askBusy(page), false, 'and the button is available again');
    assert.deepEqual(await answersOn(page), answers, 'the card read from the words is as it was');
    assert.deepEqual(posted(page), ['/api/intake', '/api/ask']);

    await page.choose('#lang', 'hi');
    assert.equal(await answerSays(page), squash(hi(key)), 'a switch says it in Hindi');
    await page.choose('#lang', 'en');
    assert.equal(await answerSays(page), squash(en(key)), 'and back in English');

    await page.click('#ask-send');
    await page.until('the second ask', () => performance.getEntriesByType('resource').filter((r) => r.name.endsWith('/api/ask')).length === 2);
  }, { url, ...TOO_MANY });

  scene(`words read over the allowance for ${what} are turned back with the reason, in either language; their words are kept and the questions are still the way on`, async (page) => {
    await askThe(page, ASK.found);
    await theAnswer(page);
    await readThe(page, TEXTS.found);
    await theMessage(page);
    assert.equal(await problemSays(page), squash(en(key)));
    assert.equal(await focused(page), 'problem-h', 'the reader is taken to the message');
    assert.equal(await page.eval(() => document.querySelector('form#card')), null, 'there is no card');
    assert.equal(await page.eval(() => document.getElementById('situation').value), TEXTS.found, 'their words are still in the box');
    assert.equal(await reading(page), '', 'it no longer says it is reading');
    assert.equal(await readBusy(page), false, 'and the button is available again');
    assert.deepEqual(posted(page), ['/api/ask', '/api/intake']);

    await page.choose('#lang', 'hi');
    assert.equal(await problemSays(page), squash(hi(key)), 'a switch says it in Hindi');
    await page.choose('#lang', 'en');

    await backToStart(page);
    await startPictures(page);
    assert.equal(await flowAt(page), '/accounts/0/bank', 'the questions are still the way on');
  }, { url, ...TOO_MANY });
}

// What a reading could not do is said under the card, and it stays true when an answer is changed (the notes are about the words, not the card), and when
// the language is switched, when it is said again in the new language.
scene('the notes about what could not be read stay when an answer is changed, and are said again in the other language after a switch', async (page) => {
  await readThe(page, TEXTS.unmatched);
  await theCard(page);
  assert.deepEqual(await notices(page), [en('notice.quote_not_found')]);
  await page.choose(byId('/accounts/0/bank'), 'icici');
  assert.deepEqual(await notices(page), [en('notice.quote_not_found')], 'changing an answer leaves the note');
  await page.choose('#lang', 'hi');
  assert.deepEqual(await notices(page), [hi('notice.quote_not_found')], 'a switch says it in Hindi');
  await page.choose('#lang', 'en');
  assert.deepEqual(await notices(page), [en('notice.quote_not_found')], 'and back in English');
});

// ---- the privacy and terms page (/privacy): a page of its own with its own script, in the language its address asks for (?lang=), and the link to it at the foot of the page.
// static/privacy.js draws a page when it is loaded, so the operator and the contact address are written here as the page shows them.
const OPERATOR = 'Aryan';
const CONTACT = 'aryan.verma.contacts@gmail.com';
const where = (path) => ({ url: new URL(path, PAGE_URL).href });
const footLinks = (page) => page.eval(() => [...document.querySelectorAll('#foot a')].map((a) => ({ text: a.textContent, href: a.getAttribute('href'), target: a.target, rel: a.rel })));
const privacyLink = (lang) => ({ text: t('app.privacy_link', lang), href: `/privacy?lang=${lang}`, target: '_blank', rel: 'noopener noreferrer' });
const pageIs = (page) => page.eval(() => ({ html: document.documentElement.lang, title: document.title, chosen: document.getElementById('lang').value }));

scene('the foot of the page links to the privacy and terms page, in a new tab, asking for the language the page is in', async (page) => {
  assert.deepEqual(await footLinks(page), [privacyLink('en')]);
  assert.ok(has(await page.ax(), 'link', en('app.privacy_link')), 'a screen reader finds it by a name that says it opens in a new tab');
  await page.choose('#lang', 'hi');
  assert.deepEqual(await footLinks(page), [privacyLink('hi')]);
  assert.ok(has(await page.ax(), 'link', hi('app.privacy_link')));
  await page.choose('#lang', 'en');
  assert.deepEqual(await footLinks(page), [privacyLink('en')]);
});

for (const [asked, lang] of [['hi', 'hi'], ['fr', 'en'], ['HI', 'en']]) {
  scene(`the page opens in ${lang === 'hi' ? 'Hindi' : 'English'} when its address asks for ?lang=${asked}`, async (page) => {
    assert.deepEqual(await pageIs(page), { html: lang, title: t('app.title', lang), chosen: lang });
    assert.ok((await page_says(page)).includes(squash(t('start.line', lang))), 'and says what it is for in that language');
  }, where(`/?lang=${asked}`));
}

// ---- the page watch (app/watch.py): under each plan's title, when the bank's pages were last checked, or that one of them changed. FakeWatch (app/test_browser.py) says SBI's
// pages were read on 2 Dec and are unchanged since 1 Dec, and that one of HDFC's changed on 5 Dec; the example's plans are SBI's and HDFC's, in that order.
const WATCHED = { url: FRESH_URL };
// what comes after a plan's title, not counting the button of Listen that sits right there (a control, hidden without a voice)
const afterTitle = (page, i) => page.eval((id) => { let p = document.getElementById(id).nextElementSibling; while (p && p.matches('[data-listen]')) p = p.nextElementSibling; return p && [p.tagName, p.className, p.textContent.replace(/\s+/g, ' ').trim()]; }, `plan-${i}`);
const askedFreshness = (page) => page.requests().filter((r) => new URL(r.url).pathname === '/api/freshness');

scene('with the page watch on, each plan says under its title when its bank\'s pages were last checked, or that one of them changed, as a notice', async (page) => {
  await planFor(page);
  assert.deepEqual(await afterTitle(page, 0), ['P', 'hint', squash(en('fresh.ok', { date: '2 Dec 2026', since: '1 Dec 2026' }))], 'unchanged: a quiet line');
  assert.deepEqual(await afterTitle(page, 1), ['P', 'notice', squash(en('fresh.changed', { date: '5 Dec 2026' }))], 'changed: a notice');
  assert.equal(askedFreshness(page).length, 1, 'asked once, not at each plan');
  const origin = new URL(FRESH_URL).origin;
  assert.deepEqual(page.requests().filter((r) => new URL(r.url).origin !== origin), [], 'the page only ever talks to its own server');
}, WATCHED);

scene('the page watch\'s line follows the language, with its dates written in it, and is not asked for again', async (page) => {
  await planFor(page);
  await page.choose('#lang', 'hi');
  assert.deepEqual(await afterTitle(page, 0), ['P', 'hint', squash(hi('fresh.ok', { date: fmtDate('2026-12-02', 'hi'), since: fmtDate('2026-12-01', 'hi') }))]);
  assert.deepEqual(await afterTitle(page, 1), ['P', 'notice', squash(hi('fresh.changed', { date: fmtDate('2026-12-05', 'hi') }))]);
  assert.equal(askedFreshness(page).length, 1);
}, WATCHED);

scene('with no page watch on the server, the page does not ask for one and puts nothing under the plan titles', async (page) => {
  await planFor(page);
  assert.deepEqual(askedFreshness(page), []);
  assert.deepEqual((await afterTitle(page, 0)).slice(0, 2), ['DIV', 'route'], 'plan 1, with no note of its own, goes straight from its title to its first route');
  assert.deepEqual((await afterTitle(page, 1)).slice(0, 2), ['H4', 'kind'], 'plan 2 goes straight from its title to the heading of its notes');
});

// ---- the daily check of the sources (app/readcheck.py): under each source of a plan, a line says when its file was last read again by Olostep (SBI, HDFC) or checked by hand (ICICI, RBI), and a closed
// list at the end of the plans says it once for each file. FakeChecks (app/test_browser.py) says: SBI's file was read again on 3 Dec and every passage was found; HDFC's Annex I-B file was read again
// on 2 Dec, one of its passages was not found and one could not be judged; the RBI page was checked by hand on 3 Dec; no other file has a check. The example's plans are SBI's and HDFC's, in that order.
const CHECKED = { url: CHECKED_URL };
const askedChecks = (page) => page.requests().filter((r) => new URL(r.url).pathname === '/api/checks');
const fetchedStatic = (page, name) => page.requests().filter((r) => new URL(r.url).pathname === `/static/${name}`);
const stamped = async (page) => {
  await planFor(page);
  await page.until('the stamps', () => document.querySelector('.stamp') !== null);
};
// What each line of plan i's list of sources says about its file's check, in the order of the list ('' for a line that says nothing).
const stampsIn = (page, i) => page.eval((n) => [...document.querySelectorAll(`ol[aria-labelledby="plan-${n}-sources"] > li`)]
  .map((li) => li.querySelector(':scope > .stamp')?.textContent.replace(/\s+/g, ' ').trim() ?? ''), i);
// What they should say (read off the lists of the example's two plans: SBI's file and the RBI page, then HDFC's files and the RBI page).
const stampsOf = (lang) => {
  const day = (iso) => fmtDate(iso, lang);
  const found = squash(sayCheck('stamp.found', lang, { date: day('2026-12-03') }));
  const byHand = squash(sayCheck('stamp.hand.page', lang, { date: day('2026-12-03') }));
  const missing = squash(sayCheck('stamp.missing', lang, { date: day('2026-12-02') }));
  return [[found, byHand, byHand, byHand, found, found, found, found, found, found, byHand, found], ['', byHand, byHand, byHand, '', missing, '', '', '', '', byHand, '']];
};
// The files the example's page rests on, each once, in the order the page first lists them (the note at the top, then the plans), with how each is checked and when (the order of the closed list).
const FILES = [['rbi-170md-web-page', 'checks.hand', '2026-12-03'], ['sbi-forms', 'checks.live', '2026-12-03'], ['hdfc-policy', 'checks.none'], ['hdfc-i-b', 'checks.live', '2026-12-02'],
  ['hdfc-i-c', 'checks.none'], ['hdfc-i-e', 'checks.none'], ['hdfc-i-d', 'checks.none']];
const titlesOnce = () => {
  const titles = new Map();
  const view = resultView(FIXTURE, 'en', {});
  for (const s of [...view.noticeSources, ...view.plans.flatMap((p) => p.sources)]) if (!titles.has(s.source)) titles.set(s.source, s.source_title);
  return titles;
};
const rowsOf = (lang) => FILES.map(([id, key, iso]) => squash(`${titlesOnce().get(id)}: ${sayCheck(key, lang, iso ? { date: fmtDate(iso, lang) } : {})}`));
// The closed list at the end of the plans (or of what the first screen says it covers: where is '#more'), as a reader meets it (null when there is none).
const listIn = (page, where = '#result') => page.eval((w) => {
  const d = document.querySelector(`${w} > details.checks`);
  const said = (el) => el.textContent.replace(/\s+/g, ' ').trim();
  return d && { open: d.open, last: d === document.querySelector(w).lastElementChild, summary: said(d.querySelector('summary')), tall: d.querySelector('summary').getBoundingClientRect().height,
    rows: [...d.querySelectorAll('li')].map(said), paragraphs: [...d.querySelectorAll(':scope > p')].map(said), links: d.querySelectorAll('a').length, titles: [...d.querySelectorAll('li > span')].map((s) => s.lang) };
}, where);

scene('with the checks on, each source of a plan says under it when its file was last checked: found again, not found, by hand, or nothing', async (page) => {
  await stamped(page);
  const [sbi, hdfc] = stampsOf('en');
  assert.deepEqual(await stampsIn(page, 0), sbi, 'SBI: its file was read again and found; the RBI lines were checked by hand');
  assert.deepEqual(await stampsIn(page, 1), hdfc, 'HDFC: one passage not found, one that could not be judged and the files with no check say nothing');
  assert.equal(await page.eval(() => document.activeElement.id), 'result-h', 'the stamps do not take the focus from the plan heading');
  assert.equal(await page.eval(() => document.querySelectorAll('.stamp a').length), 0, 'a stamp is words, not a link');
  assert.equal(askedChecks(page).length, 1, 'asked once, not at each plan');
  const origin = new URL(CHECKED_URL).origin;
  assert.deepEqual(page.requests().filter((r) => new URL(r.url).origin !== origin), [], 'the page only ever talks to its own server');
}, CHECKED);

scene('a passage that was not found again says so in words, and says what to do', async (page) => {
  await stamped(page);
  const found = await page.eval(() => [...document.querySelectorAll('li > .stamp[data-state="missing"]')].map((s) => [s.parentElement.dataset.passage, s.parentElement.id, s.textContent.trim()]));
  assert.deepEqual(found, [['hdfc.i-b.6', 'plan-1-src-6', sayCheck('stamp.missing', 'en', { date: '2 Dec 2026' })]]);
}, CHECKED);

scene('the plans end with a closed list that names each file once, with when it was checked, and no link', async (page) => {
  await stamped(page);
  assert.deepEqual([...titlesOnce().keys()], FILES.map((f) => f[0]), 'the example lists these seven files, in this order');
  const list = await listIn(page);
  assert.deepEqual(list.rows, rowsOf('en'));
  assert.equal(list.open, false, 'closed until it is pressed');
  assert.equal(list.last, true, 'at the end of the plans');
  assert.equal(list.summary, sayCheck('checks.title', 'en'));
  assert.ok(list.tall >= 44, `its heading is ${list.tall} px tall: a finger needs 44`);
  assert.equal(list.links, 0, 'no link to a bank\'s or the RBI\'s address');
  assert.deepEqual(list.titles, FILES.map(() => 'en'), 'a file\'s title is the document\'s own words, so it is marked as English');

  await page.click('#result > details.checks > summary');
  const opened = await listIn(page);
  assert.equal(opened.open, true);
  assert.deepEqual(opened.paragraphs, [squash(sayCheck('checks.intro', 'en')), squash(sayCheck('checks.limit', 'en'))], 'what a check is, then what it is not');
}, CHECKED);

scene('the stamps and the list follow the language, with their days written in it, and the server is not asked again', async (page) => {
  await stamped(page);
  await page.choose('#lang', 'hi');
  await page.until('the Hindi stamps', () => document.querySelector('.stamp')?.textContent.includes('को'));
  const [sbi, hdfc] = stampsOf('hi');
  assert.deepEqual(await stampsIn(page, 0), sbi);
  assert.deepEqual(await stampsIn(page, 1), hdfc);
  const list = await listIn(page);
  assert.equal(list.summary, sayCheck('checks.title', 'hi'));
  assert.deepEqual(list.rows, rowsOf('hi'));
  assert.deepEqual(list.titles, FILES.map(() => 'en'), 'the files\' titles stay the documents\' own English words');
  assert.equal(await page.eval(() => document.querySelectorAll('details.checks').length), 1, 'one list, not one for each time the plan is drawn');
  await page.choose('#lang', 'en');
  await page.until('the English stamps', () => document.querySelector('.stamp')?.textContent.startsWith('Checked'));
  assert.deepEqual(await stampsIn(page, 1), stampsOf('en')[1]);
  assert.equal(await page.eval(() => document.querySelectorAll('details.checks').length), 1);
  assert.equal(askedChecks(page).length, 1, 'asked once, however often the plan is drawn');
}, CHECKED);

scene('the stamps\' code and style sheet come only when a plan is drawn on a server that has checks', async (page) => {
  assert.deepEqual([fetchedStatic(page, 'sources.js').length, fetchedStatic(page, 'sources.css').length], [0, 0], 'not on the first visit');
  await stamped(page);
  assert.deepEqual([fetchedStatic(page, 'sources.js').length, fetchedStatic(page, 'sources.css').length], [1, 1]);
}, CHECKED);

scene('with no checks on the server, the page does not ask for any, loads nothing for them, and leaves the source lines and the end of the plans as they were', async (page) => {
  await planFor(page);
  assert.deepEqual(askedChecks(page), []);
  assert.deepEqual([fetchedStatic(page, 'sources.js').length, fetchedStatic(page, 'sources.css').length], [0, 0]);
  assert.equal(await page.eval(() => document.querySelectorAll('.stamp').length), 0, 'no line under any source');
  assert.equal(await listIn(page), null, 'and no list');
});

// A server whose checks cannot be had (the network drops them): the stand-in below refuses the one request, so the plan has to stand on its own.
const cutOff = () => {
  const real = window.fetch;
  window.cut = { asked: 0, settled: 0 };
  window.fetch = (url, ...rest) => {
    if (!String(url).includes('/api/checks')) return real(url, ...rest);
    window.cut.asked += 1;
    return Promise.reject(new TypeError('the network dropped')).finally(() => { window.cut.settled += 1; });
  };
};

scene('when the checks cannot be had the plan stands without them, and drawing it again asks again', async (page) => {
  await planFor(page);
  await page.until('the ask to have failed', () => window.cut.settled === 1);
  await page.choose('#lang', 'hi');
  await page.until('the second ask to have failed', () => window.cut.settled === 2);
  assert.equal(await page.eval(() => document.getElementById('result') !== null), true, 'the plan is there');
  assert.equal(await page.eval(() => document.querySelectorAll('.stamp').length), 0, 'with no stamp');
  assert.equal(await listIn(page), null, 'and no list');
}, { ...CHECKED, before: cutOff });

// ---- the same stamps under the passages an answer quotes: in the question box and in the letter box (static/answer.js gives each caption the file and the passage it is for, as render.js
// gives a source line). A stamp is the last line of the caption, so it reads with the source it is about. FakeChecks as above: the RBI page checked by hand, SBI's file found again, HDFC's one passage not found.
// What FakeChecks says of the passage a citation names, in a language ('' where it says nothing).
const checkedLine = (c, lang) => {
  const line = (key, iso) => squash(sayCheck(key, lang, { date: fmtDate(iso, lang) }));
  if (c.source === 'rbi-170md-web-page') return line('stamp.hand.page', '2026-12-03');
  if (c.source === 'sbi-forms') return line('stamp.found', '2026-12-03');
  if (c.source === 'hdfc-i-b' && c.passage_id !== 'hdfc.i-b.title') return line(c.passage_id === 'hdfc.i-b.6' ? 'stamp.missing' : 'stamp.found', '2026-12-02');
  return '';
};
// A passage as the page shows it once stamped: the stamp ends its caption.
const stampedView = (p, lang) => {
  const view = passageView(p, lang), line = checkedLine(p.citation, lang);
  return line ? { ...view, source: `${view.source} ${line}` } : view;
};
// What each passage under `within` says of its file's check, in order ('' for a passage that says nothing), and what that should be for an answer (or a request) as the server sent it.
const stampsUnder = (page, within) => page.eval((root) => [...document.querySelectorAll(`${root} figure`)]
  .map((f) => f.querySelector('figcaption > .stamp')?.textContent.replace(/\s+/g, ' ').trim() ?? ''), within);
const stampsAre = (answer, lang) => answer.passages.map((p) => checkedLine(p.citation, lang));
const stampsLoaded = (page) => [fetchedStatic(page, 'sources.js').length, fetchedStatic(page, 'sources.css').length, askedChecks(page).length];

scene('an answer under the question box says under each passage when its file was last checked, as the last line of the caption it belongs to', async (page) => {
  const shown = ANSWERS.several.passages;
  await askThe(page, ASK.several);
  await theAnswer(page);
  await page.until('the stamps', () => document.querySelector('#answer .stamp') !== null);
  const byHand = squash(sayCheck('stamp.hand.page', 'en', { date: '3 Dec 2026' }));
  assert.deepEqual(await stampsUnder(page, '#answer'), [byHand, '', ''], 'the RBI page was checked by hand; the other two files have no check');
  assert.deepEqual(await passagesShown(page), shown.map((p) => stampedView(p, 'en')), 'each caption is the source as it was, then its stamp');
  assert.equal(await focused(page), 'answer-h', 'the stamps do not take the focus from the answer');
  assert.equal(await page.eval(() => document.querySelectorAll('#answer .stamp a').length), 0, 'a stamp is words, not a link');
  assert.equal(askedChecks(page).length, 1);
  const origin = new URL(CHECKED_URL).origin;
  assert.deepEqual(page.requests().filter((r) => new URL(r.url).origin !== origin), [], 'the page only ever talks to its own server');
}, CHECKED);

scene('a passage of an answer that was not found again says so, in words that say what to do; one that could not be judged says nothing', async (page) => {
  assert.equal(ANSWERS.changed.passages.length, 2);
  await askThe(page, ASK.changed);
  await theAnswer(page);
  await page.until('the stamp', () => document.querySelector('#answer .stamp') !== null);
  assert.deepEqual(await stampsUnder(page, '#answer'), stampsAre(ANSWERS.changed, 'en'));
  assert.deepEqual(await page.eval(() => [...document.querySelectorAll('#answer figcaption > .stamp')].map((s) => [s.dataset.state, s.textContent.trim()])),
    [['missing', sayCheck('stamp.missing', 'en', { date: '2 Dec 2026' })]], 'one stamp, for the passage that was not found; the other could not be judged');
}, CHECKED);

scene('the stamps under an answer follow the language, with their days written in it, and a new drawing does not double them', async (page) => {
  await askThe(page, ASK.found);
  await theAnswer(page);
  await page.until('the stamp', () => document.querySelector('#answer .stamp') !== null);
  assert.deepEqual(await stampsUnder(page, '#answer'), stampsAre(ANSWERS.found, 'en'));
  await page.choose('#lang', 'hi');
  await page.until('the Hindi stamp', () => document.querySelector('#answer .stamp')?.textContent.includes('को'));
  assert.deepEqual(await stampsUnder(page, '#answer'), stampsAre(ANSWERS.found, 'hi'));
  await page.choose('#lang', 'en');
  await page.until('the English stamp', () => document.querySelector('#answer .stamp')?.textContent.startsWith('Checked'));
  assert.deepEqual(await stampsUnder(page, '#answer'), stampsAre(ANSWERS.found, 'en'));
  assert.equal(await page.eval(() => document.querySelectorAll('#answer .stamp').length), 1, 'one stamp for the one passage, not one for each drawing');
  assert.equal(askedChecks(page).length, 1, 'asked once, however often the answer is drawn');
}, CHECKED);

scene('the letter stamps the passages under each request, from the same checks', async (page) => {
  await openLetter(page);
  await readLetter(page, LETTER.found);
  await letterShown(page);
  await page.until('the stamps', () => document.querySelector('#letter-requests .stamp') !== null);
  for (const [i, r] of LETTERS.found.requests.entries()) {
    assert.deepEqual(await stampsUnder(page, `#letter-requests > li:nth-child(${i + 1})`), stampsAre(r, 'en'), `request ${i + 1}`);
  }
  assert.equal(await page.eval(() => document.querySelectorAll('#letter-requests .stamp').length), 3, 'three passages, all of SBI\'s file that was read again');
  assert.equal(askedChecks(page).length, 1);
  await page.choose('#lang', 'hi');
  await page.until('the Hindi stamps', () => document.querySelector('#letter-requests .stamp')?.textContent.includes('को'));
  for (const [i, r] of LETTERS.found.requests.entries()) {
    assert.deepEqual(await stampsUnder(page, `#letter-requests > li:nth-child(${i + 1})`), stampsAre(r, 'hi'), `request ${i + 1}, in Hindi`);
  }
}, CHECKED);

scene('the stamps\' code, style sheet and ask come only when an answer with a passage is on the page', async (page) => {
  assert.deepEqual(stampsLoaded(page), [0, 0, 0], 'not on the first visit');
  await askThe(page, ASK.none);
  await theAnswer(page);
  await settle();
  assert.deepEqual(stampsLoaded(page), [0, 0, 0], 'an answer with no passage has nothing to stamp');
  await askThe(page, ASK.found);
  await page.until('the stamp', () => document.querySelector('#answer .stamp') !== null);
  assert.deepEqual(stampsLoaded(page), [1, 1, 1]);
}, CHECKED);

scene('a plan and an answer on one visit ask for the checks once', async (page) => {
  await stamped(page);
  await askThe(page, ASK.found);
  await page.until('the answer\'s stamp', () => document.querySelector('#answer .stamp') !== null);
  assert.equal(askedChecks(page).length, 1);
}, CHECKED);

scene('with no checks on the server, an answer has no stamp, and nothing is asked or loaded for one', async (page) => {
  await askThe(page, ASK.found);
  await theAnswer(page);
  await settle();
  assert.deepEqual(stampsLoaded(page), [0, 0, 0]);
  assert.equal(await page.eval(() => document.querySelectorAll('.stamp').length), 0);
  assert.deepEqual(await passagesShown(page), ANSWERS.found.passages.map((p) => passageView(p, 'en')), 'the captions are as they were');
});

scene('when the checks cannot be had an answer stands without stamps', async (page) => {
  await askThe(page, ASK.found);
  await theAnswer(page);
  await page.until('the ask to have failed', () => window.cut.settled === 1);
  assert.equal(await page.eval(() => document.querySelectorAll('.stamp').length), 0);
  assert.deepEqual(await passagesShown(page), ANSWERS.found.passages.map((p) => passageView(p, 'en')), 'the captions are as they were');
}, { ...CHECKED, before: cutOff });

// A server that is slow with its checks: the stand-in holds the one request until the scene lets it go.
const heldChecks = () => {
  const real = window.fetch;
  window.held = { release: null };
  window.fetch = (url, ...rest) => {
    if (!String(url).includes('/api/checks')) return real(url, ...rest);
    return new Promise((go) => { window.held.release = () => go(real(url, ...rest)); });
  };
};

scene('checks that come after the page was drawn again are written in the language the page has then, once', async (page) => {
  await askThe(page, ASK.found);
  await theAnswer(page);
  await page.until('the checks to be asked for', () => window.held.release !== null);
  await page.choose('#lang', 'hi');
  await page.until('the page in Hindi', () => document.documentElement.lang === 'hi' && document.getElementById('answer') !== null);
  assert.equal(await page.eval(() => document.querySelectorAll('.stamp').length), 0, 'nothing is stamped while the checks are on their way');
  await page.eval(() => window.held.release());
  await page.until('the stamp', () => document.querySelector('#answer .stamp') !== null);
  await settle();
  assert.deepEqual(await stampsUnder(page, '#answer'), stampsAre(ANSWERS.found, 'hi'), 'in Hindi, the language of the page when they came, not of the page they were asked for');
  assert.equal(await page.eval(() => document.querySelectorAll('#answer .stamp').length), 1);
  assert.equal(askedChecks(page).length, 1);
}, { ...CHECKED, before: heldChecks });

// ---- the same closed list on the first screen: "How it works" ends, once opened, with every source the corpus has and the day it was last checked (static/sources.js standing(), asked
// for when the summary is pressed, so a first visit that does not open it asks and loads nothing). The checks are FakeChecks' as above; the names are the corpus' own.
const CORPUS = JSON.parse(readFileSync(new URL('../../corpus/passages.json', import.meta.url), 'utf8')).sources;
const STANDS = { 'sbi-forms': ['checks.live', '2026-12-03'], 'hdfc-i-b': ['checks.live', '2026-12-02'], 'rbi-170md-web-page': ['checks.hand', '2026-12-03'] }; // any other file has no check
const standingRows = (lang) => Object.entries(CORPUS).map(([id, { title }]) => {
  const [key, iso] = STANDS[id] ?? ['checks.none'];
  return squash(`${title}: ${sayCheck(key, lang, iso ? { date: fmtDate(iso, lang) } : {})}`);
});
const openStanding = async (page) => {
  await page.click('#more > summary');
  await page.until('the list of sources', () => document.querySelector('#more > details.checks') !== null);
};

scene('"How it works" ends, once opened, with a closed list of every source and the day it was last checked, and no link', async (page) => {
  assert.equal(Object.keys(CORPUS).length, 15);
  await openStanding(page);
  const list = await listIn(page, '#more');
  assert.deepEqual(list.rows, standingRows('en'));
  assert.equal(list.open, false, 'closed until it is pressed');
  assert.equal(list.last, true, 'at the end, below the example\'s button');
  assert.equal(list.summary, sayCheck('checks.title', 'en'));
  assert.ok(list.tall >= 44, `its heading is ${list.tall} px tall: a finger needs 44`);
  assert.equal(list.links, 0, 'no link to a bank\'s or the RBI\'s address');
  assert.deepEqual(list.titles, Object.keys(CORPUS).map(() => 'en'), 'a file\'s title is the document\'s own words, so it is marked as English');
  assert.equal(await page.eval(() => document.getElementById('sample').nextElementSibling === document.querySelector('#more > details.checks')), true, 'the example\'s button stays where it was');
  await page.click('#more > details.checks > summary');
  assert.deepEqual((await listIn(page, '#more')).paragraphs, [squash(sayCheck('checks.intro', 'en')), squash(sayCheck('checks.limit', 'en'))], 'what a check is, then what it is not');
}, CHECKED);

scene('the list, its code and the ask for the checks come only when "How it works" is pressed, and pressing it again adds nothing', async (page) => {
  assert.deepEqual(stampsLoaded(page), [0, 0, 0], 'not on the first visit');
  await openStanding(page);
  assert.deepEqual(stampsLoaded(page), [1, 1, 1]);
  await page.click('#more > summary');
  await page.click('#more > summary');
  await settle();
  assert.equal(await page.eval(() => document.getElementById('more').open), true);
  assert.equal(await page.eval(() => document.querySelectorAll('#more details.checks').length), 1, 'one list, not one for each time it is opened');
  assert.deepEqual(stampsLoaded(page), [1, 1, 1]);
}, CHECKED);

scene('the list is in the language of the page, drawn again with it, and the server is not asked again', async (page) => {
  await openStanding(page);
  await page.choose('#lang', 'hi');
  await page.until('the page in Hindi', () => document.documentElement.lang === 'hi');
  assert.equal(await page.eval(() => document.querySelectorAll('details.checks').length), 0, 'the first screen is drawn again, folded, with no list until it is pressed');
  await openStanding(page);
  const list = await listIn(page, '#more');
  assert.equal(list.summary, sayCheck('checks.title', 'hi'));
  assert.deepEqual(list.rows, standingRows('hi'));
  assert.deepEqual(list.titles, Object.keys(CORPUS).map(() => 'en'), 'the files\' titles stay the documents\' own English words');
  assert.equal(askedChecks(page).length, 1);
}, CHECKED);

scene('the list on the first screen and the plan that follows ask the server for the checks once', async (page) => {
  await openStanding(page);
  await page.click('#sample');
  await page.until('the details card', () => document.querySelector('form#card') !== null);
  await page.click('#submit');
  await page.until('the stamps', () => document.querySelector('.stamp') !== null);
  assert.equal(askedChecks(page).length, 1);
  assert.deepEqual(stampsLoaded(page), [1, 1, 1]);
}, CHECKED);

scene('with no checks on the server, pressing "How it works" adds nothing, and asks and loads nothing', async (page) => {
  await page.click('#more > summary');
  await settle();
  assert.equal(await page.eval(() => document.getElementById('more').open), true);
  assert.equal(await page.eval(() => document.querySelectorAll('details.checks').length), 0);
  assert.deepEqual(stampsLoaded(page), [0, 0, 0]);
});

scene('when the checks cannot be had, "How it works" stands as it was, and pressing it again asks again', async (page) => {
  await page.click('#more > summary');
  await page.until('the ask to have failed', () => window.cut.settled === 1);
  assert.equal(await page.eval(() => document.querySelectorAll('details.checks').length), 0);
  assert.equal(await page.eval(() => document.getElementById('sample') !== null), true, 'the example is still there');
  await page.click('#more > summary');
  await page.click('#more > summary');
  await page.until('the second ask to have failed', () => window.cut.settled === 2);
  assert.equal(await page.eval(() => document.querySelectorAll('details.checks').length), 0);
}, { ...CHECKED, before: cutOff });

// ---- a warning at the top of an account whose quoted words were not all found again in the bank's file (static/sources.js, from the same checks as the stamps). At the foot of a plan the source lines are
// the last thing read, so the account says it first. FakeChecks as above: HDFC's one passage not found makes the second account say so; SBI's account, whose words were all found, says nothing.
// What each account's section holds at its top: its warning (null when it has none), what stands before it and how many it has.
const warningsIn = (page) => page.eval(() => [...document.querySelectorAll('section[aria-labelledby^="plan-"]')].map((section) => {
  const warning = section.querySelector(':scope > p.checks-warn');
  const kids = [...section.children];
  return warning && { text: warning.textContent.replace(/\s+/g, ' ').trim(), before: kids.slice(0, kids.indexOf(warning)).map((e) => e.tagName + (e.classList.contains('listen') ? '.listen' : '')),
    count: section.querySelectorAll('.checks-warn').length, links: warning.querySelectorAll('a').length };
}));
const warned = async (page) => {
  await stamped(page);
  await page.until('the warning', () => document.querySelector('.checks-warn') !== null);
};

scene('an account whose words were not all found again says so at its top, after its title and its Listen button, in words that say what to do; an account with none says nothing', async (page) => {
  await warned(page);
  const [sbi, hdfc] = await warningsIn(page);
  assert.equal(sbi, null, 'SBI: every passage was found');
  assert.deepEqual(hdfc.before, ['H3', 'BUTTON.listen'], 'right after the title and the Listen button, before anything the plan says');
  assert.equal(hdfc.text, squash(sayCheck('checks.warn', 'en', { date: '2 Dec 2026' })), 'the day of the check that did not find it');
  assert.equal(hdfc.count, 1);
  assert.equal(hdfc.links, 0, 'words, not a link');
  assert.equal(await page.eval(() => document.activeElement.id), 'result-h', 'the warning does not take the focus from the plan heading');
}, CHECKED);

scene('the warning follows the language, with its day written in it, and is not doubled when the plan is drawn again', async (page) => {
  await warned(page);
  await page.choose('#lang', 'hi');
  await page.until('the Hindi warning', () => document.querySelector('.checks-warn')?.textContent.includes('को'));
  assert.deepEqual((await warningsIn(page)).map((w) => w && [w.text, w.count]), [null, [squash(sayCheck('checks.warn', 'hi', { date: fmtDate('2026-12-02', 'hi') })), 1]]);
  await page.choose('#lang', 'en');
  await page.until('the English warning', () => document.querySelector('.checks-warn')?.textContent.startsWith('Checked'));
  assert.deepEqual((await warningsIn(page)).map((w) => w && [w.text, w.count]), [null, [squash(sayCheck('checks.warn', 'en', { date: '2 Dec 2026' })), 1]]);
  assert.equal(askedChecks(page).length, 1, 'asked once, however often the plan is drawn');
}, CHECKED);

scene('with no checks on the server, no account has a warning', async (page) => {
  await planFor(page);
  assert.deepEqual(await warningsIn(page), [null, null]);
  assert.equal(await page.eval(() => document.querySelectorAll('.checks-warn').length), 0);
});

scene('when the checks cannot be had, no account has a warning', async (page) => {
  await planFor(page);
  await page.until('the ask to have failed', () => window.cut.settled === 1);
  assert.deepEqual(await warningsIn(page), [null, null]);
}, { ...CHECKED, before: cutOff });

// What the privacy page says, in order. app.notice.* are the main page's own words, said again where they matter.
const PRIVACY_PARTS = ['what', 'send', 'keeps', 'terms', 'contact'];
const PRIVACY_SAYS = ['privacy.what.heading', 'privacy.what.body', 'privacy.what.operator', 'privacy.what.age', 'privacy.send.heading', 'privacy.send.body', 'app.notice.privacy', 'privacy.send.screen', 'privacy.send.letter',
  'privacy.send.theirs', 'privacy.send.voice', 'privacy.send.listen', 'privacy.send.watch', 'privacy.send.checks', 'privacy.keeps.heading', 'privacy.keeps.nothing', 'privacy.keeps.copy', 'privacy.keeps.logs', 'privacy.keeps.counts', 'privacy.keeps.host', 'privacy.terms.heading', 'privacy.terms.sources',
  'privacy.terms.extracts', 'app.notice.guide', 'privacy.terms.access', 'privacy.contact.heading', 'privacy.contact', 'privacy.home', 'app.notice.affiliation'];

async function privacyIn(page, lang) {
  const s = (key) => t(key, lang, { operator: OPERATOR });
  assert.deepEqual(await pageIs(page), { html: lang, title: `${s('privacy.title')} - ${s('app.title')}`, chosen: lang }, 'the page says what language it is, in its title too');

  const tree = await page.ax();
  assert.deepEqual(tree.filter((n) => n.role === 'heading' && n.props.level === 1).map((n) => n.name), [s('privacy.title')], 'one top heading');
  assert.deepEqual(tree.filter((n) => n.role === 'heading' && n.props.level === 2).map((n) => n.name), PRIVACY_PARTS.map((p) => s(`privacy.${p}.heading`)), 'five parts, each under its heading, in order');
  assert.deepEqual(tree.filter((n) => n.role === 'heading' && n.props.level > 2), [], 'and no heading below them');
  for (const role of ['banner', 'main', 'contentinfo']) assert.ok(tree.some((n) => n.role === role), `a ${role} landmark`);
  assert.ok(has(tree, 'link', s('nav.skip')) && has(tree, 'combobox', s('lang.label')), 'the skip link and the language choice');

  const said = await page_says(page);
  let from = 0;
  for (const key of PRIVACY_SAYS) {
    const found = said.indexOf(squash(s(key)), from);
    assert.ok(found >= 0, `the page does not say ${key}, or not after the text before it`);
    from = found + 1;
  }
  assert.deepEqual(LIMITS_SAID.filter((p) => p.test(said)).map(String), [], 'the page states no limit of the project, and no notice about its Hindi');
  if (lang === 'hi') assert.equal(said.includes(squash(en('privacy.what.body'))), false, 'no English is left in the words of the Hindi page');

  assert.deepEqual(await page.eval(() => [...document.querySelectorAll('a[href^="mailto:"]')].map((a) => [a.getAttribute('href'), a.textContent, a.parentElement.textContent.replace(/\s+/g, ' ').trim()])),
    [[`mailto:${CONTACT}`, CONTACT, `${s('privacy.contact')} ${CONTACT}`]], 'the contact address is a link at the end of the sentence that asks for questions');
  assert.deepEqual(await page.eval(() => [...document.querySelectorAll('#foot a')].map((a) => [a.getAttribute('href'), a.textContent])), [[`/?lang=${lang}`, s('privacy.home')]], 'the way back to the page, in the same language');

  const origin = new URL(PAGE_URL).origin;
  assert.deepEqual(page.requests().filter((r) => new URL(r.url).origin !== origin), [], 'everything comes from this page\'s own server');
  assert.deepEqual(page.requests().filter((r) => new URL(r.url).pathname.startsWith('/api/')), [], 'the page asks the server for nothing');
  assert.deepEqual(await page.cookies(), [], 'no cookies');
  assert.equal(await page.eval(() => localStorage.length + sessionStorage.length), 0, 'nothing kept in the browser');
}

scene('the privacy page opens in English, says each part in its order, asks the server for nothing, and keeps nothing', (page) => privacyIn(page, 'en'), where('/privacy'));
scene('the privacy page opens in Hindi when its address asks for it, with no notice about the Hindi', (page) => privacyIn(page, 'hi'), where('/privacy?lang=hi'));
scene('the privacy page opens in English when its address asks for a language the page does not have', (page) => privacyIn(page, 'en'), where('/privacy?lang=fr'));

scene('the privacy page changes its language in place, leaves the reader on the control they used, and its way back follows the language', async (page) => {
  await page.choose('#lang', 'hi');
  await privacyIn(page, 'hi');
  assert.equal(await focused(page), 'lang', 'the reader is left on the control they used');
  await page.choose('#lang', 'en');
  await privacyIn(page, 'en');
  assert.equal(await focused(page), 'lang', 'and is still on it');
}, where('/privacy'));

// ---- the extras, wired into the page. The two that work from the plan sit between it and the questions; the voice control sits with the words, and again with the question.
const EXTRAS = { url: EXTRAS_URL };
const FROM_THE_PLAN = ['counter-sheet-link', 'gather-list'];
const hiddenNow = (page, tag) => page.eval((n) => document.querySelector(n)?.hidden ?? null, tag); // null: no such element on the page
const hiddenAll = (page) => Promise.all(FROM_THE_PLAN.map((tag) => hiddenNow(page, tag)));
const follows = (page, first, second) => page.eval((a, b) => Boolean(document.querySelector(a).compareDocumentPosition(document.querySelector(b)) & Node.DOCUMENT_POSITION_FOLLOWING), first, second);
const caseFor = async (draft) => (await fetch(new URL('/api/case', PAGE_URL), { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(buildDraft(draftToValues(draft)).draft) })).json();
const hear = (page, text) => page.eval((s) => document.querySelector('voice-input').dispatchEvent(new CustomEvent('voice-transcript', { detail: { text: s }, bubbles: true, composed: true })), text);
const boxHolds = (page) => page.eval(() => document.getElementById('situation').value);

scene('with the extras on, the counter sheet link and the gathering list wait, hidden, for a plan, then sit between it and the questions; the copilot has no panel between them', async (page) => {
  assert.deepEqual(await hiddenAll(page), [true, true], 'no plan yet: there is nothing to make a sheet or a list from');
  await planFor(page);
  assert.deepEqual(await hiddenAll(page), [false, false], 'a plan: both show');
  assert.ok(await follows(page, '#outcome', 'counter-sheet-link') && await follows(page, 'counter-sheet-link', 'gather-list')
    && await follows(page, 'gather-list', '#ask-h'), 'after the plan and before the questions, in that order');
  assert.equal(await page.eval(() => document.querySelector('#extras case-copilot')), null, 'the copilot has no panel of its own there: it answers in the box of questions');

  const form = await page.eval(() => { const f = document.querySelector('counter-sheet-link form'); return { action: new URL(f.action).pathname, method: f.method, target: f.target }; });
  assert.deepEqual(form, { action: '/api/sheet', method: 'post', target: '_blank' }, 'the link is a form that posts the case to the sheet, in a new tab');
  const given = await page.eval(() => { const l = document.querySelector('counter-sheet-link'); return { case: l.case, retrieved: l.result.corpus_retrieved, plans: l.result.plans.length }; });
  assert.deepEqual(given, { case: await caseFor(SAMPLE.draft), retrieved: FIXTURE.corpus_retrieved, plans: FIXTURE.plans.length }, 'the link has the case that was routed, and the plan that came back');
  assert.equal(await page.eval(() => document.querySelector('gather-list').result.plans.length), FIXTURE.plans.length, 'the list has the plan');

  assert.equal(await page.eval(() => document.querySelector('gather-list button').getAttribute('aria-expanded')), 'false', 'the list starts closed');
  await page.click('gather-list button');
  assert.equal(await page.eval(() => document.querySelector('gather-list button').getAttribute('aria-expanded')), 'true');
  assert.deepEqual(await page.eval(() => { const r = document.querySelector('gather-list .gl-region'); return [r.hidden, r.innerText.trim().length > 0]; }), [false, true], 'and then says what to gather');
}, EXTRAS);

// ---- the case copilot, as the second step of the box of questions (5 Dec 2026). A question the documents do not answer, asked under a plan, is put to it; what it found is drawn under the
// refusal (which stays, and keeps the reader's place) and says it was written automatically. COPILOT_SENTENCE is what the scripted copilot says; ASK.declined is the question it will not run the rules for.
const copilotLine = (key, lang = 'en', values = {}) => squash(fillCopilot(sayCopilot(COPILOT_TEXT, key, lang), values));
const turnsShown = (page) => page.eval(() => document.querySelectorAll('#reply-slot .cc-turn').length);
const turnSays = (page) => page.eval(() => document.querySelector('#reply-slot .cc-turn')?.innerText.replace(/\s+/g, ' ').trim() ?? null);
const theReply = (page) => page.until('the case copilot\'s reply', () => document.querySelector('#reply-slot .cc-turn') !== null);
const copilotAsked = (page) => page.until('the case copilot to have been asked', () => performance.getEntriesByType('resource').some((r) => r.name.endsWith('/api/copilot')));
const noCopilotCall = (page) => !posted(page).includes('/api/copilot');

scene('the case copilot: a question the documents do not answer, asked under a plan, is put to it; the refusal stays, and what it found is drawn under it, said to be written automatically', async (page) => {
  await planFor(page);
  await askThe(page, ASK.none);
  await theReply(page);
  assert.deepEqual(posted(page).slice(-2), ['/api/ask', '/api/copilot'], 'the documents were asked first, then the copilot');
  assert.equal(await answerHeading(page), en('ask.none'), 'the refusal is still there');
  assert.equal(await answerSays(page), squash(en('ask.none')), 'and says what it said, and only that');
  assert.ok(await follows(page, '#answer-slot', '#reply-slot'), 'the reply is under it');
  const said = await turnSays(page);
  for (const part of [COPILOT_SENTENCE, copilotLine('automated'), copilotLine('youAsked'), ASK.none, copilotLine('scenario', 'en', { n: 1 })])
    assert.ok(said.includes(squash(part)), `the reply has: ${part}`);
  assert.equal(await asking(page), copilotLine('answered'), 'the line under the button says where the reply is');
  assert.equal(await focused(page), 'answer-h', 'the reader is where the refusal took them: the reply comes under it and moves nobody');
  assert.equal(await askBusy(page), false, 'and the button is free again');
}, EXTRAS);

scene('the case copilot: while it looks, the refusal is already on the page, the line under the button says so, and pressing the button again sends nothing more', async (page) => {
  await planFor(page);
  await holdRequests(page);
  await askThe(page, ASK.none);
  await page.until('the question', () => window.held.length === 1);
  await letGo(page);
  await theAnswer(page);
  await page.until('the case copilot\'s request', () => window.held.length === 1);
  assert.equal(await answerHeading(page), en('ask.none'), 'the refusal is on the page while the copilot looks');
  assert.equal(await asking(page), copilotLine('waiting'), 'and the line under the button says the rules are being checked');
  assert.equal(await askBusy(page), true, 'the button waits');
  assert.equal(await turnsShown(page), 0);
  await page.click('#ask-send');
  await settle();
  assert.equal(await heldNow(page), 1, 'pressing it again sent nothing more');
  await letGo(page);
  await theReply(page);
  assert.equal(await asking(page), copilotLine('answered'));
  assert.equal(await askBusy(page), false);
}, EXTRAS);

scene('the case copilot: a question the documents answer is not put to it', async (page) => {
  await planFor(page);
  await askThe(page, ASK.found);
  await theAnswer(page);
  await settle();
  assert.ok(noCopilotCall(page), 'only the documents were asked');
  assert.equal(await turnsShown(page), 0);
  assert.equal(await asking(page), '');
}, EXTRAS);

scene('the case copilot: with no plan yet there is no case to ask it about, so the refusal stands alone', async (page) => {
  await askThe(page, ASK.none);
  await theAnswer(page);
  await settle();
  assert.ok(noCopilotCall(page), 'only the documents were asked');
  assert.equal(await turnsShown(page), 0);
  assert.equal(await asking(page), '');
  assert.equal(await answerSays(page), squash(en('ask.none')));
}, EXTRAS);

scene('the case copilot: what goes to it is the question, the language, the case that was routed and no history', async (page) => {
  await page.eval(() => {
    const real = window.fetch.bind(window);
    window.sent = [];
    window.fetch = (url, init) => { if (init?.method === 'POST') window.sent.push([String(url), init.body]); return real(url, init); };
  });
  await planFor(page);
  await askThe(page, ASK.none);
  await theReply(page);
  const bodies = await page.eval(() => window.sent.filter(([url]) => new URL(url, location.href).pathname === '/api/copilot').map(([, body]) => JSON.parse(body)));
  assert.equal(bodies.length, 1, 'one request');
  assert.deepEqual(Object.keys(bodies[0]).sort(), ['case', 'history', 'lang', 'question']);
  assert.deepEqual(bodies[0], { case: await caseFor(SAMPLE.draft), question: ASK.none, lang: 'en', history: [] });
}, EXTRAS);

scene('the case copilot: its reply is taken away when an answer on the card is changed (the plan it was about is gone), and the documents\' answer stays', async (page) => {
  await planFor(page);
  await askThe(page, ASK.none);
  await theReply(page);
  await openAnswers(page);
  await page.click(byId('/will/yes'));
  assert.equal(await planShown(page), false, 'the plan is gone');
  assert.equal(await turnsShown(page), 0, 'and so is what the copilot said about it');
  assert.equal(await answerHeading(page), en('ask.none'), 'the documents\' answer does not depend on the card: it stays');
  assert.equal(await asking(page), '', 'the line under the button is empty');
}, EXTRAS);

scene('the case copilot: a reply that comes after an answer on the card was changed is not drawn', async (page) => {
  await planFor(page);
  await holdRequests(page);
  await askThe(page, ASK.none);
  await page.until('the question', () => window.held.length === 1);
  await letGo(page);
  await page.until('the case copilot\'s request', () => window.held.length === 1);
  await openAnswers(page);
  await page.click(byId('/will/yes'));
  assert.equal(await asking(page), '', 'the plan is gone, and the line under the button no longer says the rules are checked');
  assert.equal(await askBusy(page), false);
  await letGo(page);
  await settle();
  assert.equal(await turnsShown(page), 0, 'the reply, when it arrives, is not drawn');
  assert.equal(await asking(page), '');
}, EXTRAS);

scene('the case copilot: a reply goes with the refusal it stands under when the question is changed', async (page) => {
  await planFor(page);
  await askThe(page, ASK.none);
  await theReply(page);
  await page.fill('#question', `${ASK.none} Please.`);
  assert.equal(await answerShown(page), false, 'the refusal is gone');
  assert.equal(await turnsShown(page), 0, 'and the reply with it');
  assert.equal(await asking(page), '');
}, EXTRAS);

scene('the case copilot: choosing Hindi draws its reply again in Hindi, and the line under the button too', async (page) => {
  await planFor(page);
  await askThe(page, ASK.none);
  await theReply(page);
  await page.choose('#lang', 'hi');
  const said = await turnSays(page);
  for (const part of [COPILOT_SENTENCE, copilotLine('automated', 'hi'), copilotLine('youAsked', 'hi'), ASK.none, copilotLine('scenario', 'hi', { n: 1 })])
    assert.ok(said.includes(squash(part)), `the reply has: ${part}`);
  assert.equal(await asking(page), copilotLine('answered', 'hi'));
}, EXTRAS);

scene('the case copilot: on a 320 and a 360 px phone its reply fits: the page does not go sideways and no part of the reply sticks out of the screen', async (page) => {
  await planFor(page);
  await askThe(page, ASK.none);
  await theReply(page);
  for (const width of [320, 360]) {
    await page.setViewport(width, 740, true);
    const seen = await page.eval(() => ({
      wider: document.documentElement.scrollWidth > document.documentElement.clientWidth,
      sticking: [...document.querySelectorAll('#reply-slot *')].filter((e) => e.getBoundingClientRect().right > document.documentElement.clientWidth + 0.5).map((e) => e.localName),
    }));
    assert.deepEqual(seen, { wider: false, sticking: [] }, `at ${width} px`);
  }
}, EXTRAS);

scene('the case copilot: where the page has it, the notice under the question says that the answers about the case go to the AI service too, in both languages', async (page) => {
  const notice = () => page.eval(() => document.getElementById('question-ai').innerText.replace(/\s+/g, ' ').trim());
  assert.equal(await notice(), squash(`${en('ask.ai')} ${copilotLine('ai')}`));
  await page.choose('#lang', 'hi');
  assert.equal(await notice(), squash(`${hi('ask.ai')} ${copilotLine('ai', 'hi')}`));
  assert.equal(await page.eval(() => document.getElementById('question').getAttribute('aria-describedby')), 'question-hint question-ai', 'still tied to the box');
}, EXTRAS);

// What the reader sees when the copilot has nothing to show, or cannot be reached: the refusal as it was, the line under the button empty, the button free.
const refusalStands = async (page) => {
  await theAnswer(page);
  await settle();
  assert.equal(await turnsShown(page), 0, 'no reply is drawn');
  assert.equal(await answerSays(page), squash(en('ask.none')), 'the refusal stands, as it was');
  assert.equal(await asking(page), '', 'the line under the button is empty');
  assert.equal(await askBusy(page), false, 'and the button is free');
  assert.equal(await focused(page), 'answer-h', 'and the reader is where the refusal took them');
};

scene('the case copilot: when it has nothing to show for the question, the plain refusal stands alone', async (page) => {
  await planFor(page);
  await askThe(page, ASK.declined);
  await copilotAsked(page);
  await refusalStands(page);
}, EXTRAS);

scene('the case copilot: when the server refuses it, the plain refusal stands alone', async (page) => {
  await planFor(page);
  await page.eval(() => {
    const real = window.fetch.bind(window);
    window.refused = 0;
    window.fetch = (url, init) => String(url).endsWith('/api/copilot')
      ? (window.refused++, Promise.resolve(new Response('{"error":{"code":"rate_limited","message":"m"}}', { status: 429, headers: { 'content-type': 'application/json', 'retry-after': '5' } })))
      : real(url, init);
  });
  await askThe(page, ASK.none);
  await page.until('the refusal to have been given', () => window.refused === 1);
  await refusalStands(page);
}, EXTRAS);

scene('the case copilot: when it cannot be reached, the plain refusal stands alone', async (page) => {
  await planFor(page);
  await page.eval(() => {
    const real = window.fetch.bind(window);
    window.dropped = 0;
    window.fetch = (url, init) => String(url).endsWith('/api/copilot') ? (window.dropped++, Promise.reject(new TypeError('Failed to fetch'))) : real(url, init);
  });
  await askThe(page, ASK.none);
  await page.until('the request to have been dropped', () => window.dropped === 1);
  await refusalStands(page);
}, EXTRAS);

// The drawings are the page's own (icons.js), handed to the gathering list; how big they are, and which words go with them, is the list's own style sheet.
const gatherLook = (page) => page.eval(() => {
  const list = document.querySelector('gather-list');
  const seen = (el) => el.checkVisibility();
  return {
    mode: list.querySelector('.gl-wrap').dataset.mode,
    buttons: [...list.querySelectorAll('.gl-bar button')].filter(seen).map((b) => b.textContent),
    words: [...list.querySelectorAll('.gl-words')].filter(seen).length,
    pictures: [...list.querySelectorAll('.gl-region li > svg')].map((svg) => ({ icon: svg.getAttribute('data-icon'), page: svg.classList.contains('ico'), hidden: svg.getAttribute('aria-hidden'), width: Math.round(svg.getBoundingClientRect().width) })),
  };
});

scene('the gathering list draws each document with the page\'s own drawing, and Pictures and Full text change what a reader sees', async (page) => {
  await planFor(page);
  const found = gatherList(FIXTURE);
  const keys = [...found.common, ...found.some].map((entry) => entry.key);
  assert.ok(keys.length > 1, 'the example lists documents');
  const a = GATHER_TEXT;
  assert.deepEqual((await gatherLook(page)).buttons, [], 'closed, the list shows no bar');

  await page.click('gather-list button');
  const pictures = await gatherLook(page);
  assert.equal(pictures.mode, 'pictures', 'a list with drawings opens on the pictures');
  assert.deepEqual(pictures.buttons, [a.pictures.en, a.fulltext.en, a.helper.en]);
  assert.equal(pictures.words, 0, 'the banks\' own wording steps aside');
  assert.deepEqual(pictures.pictures.map((one) => one.icon), keys.map((key) => drawingFor(key).name), 'each document has the drawing the page keeps for it');
  assert.ok(pictures.pictures.every((one) => one.page && one.hidden === 'true' && one.width >= 48), 'they are the page\'s own, left out for a screen reader, and large');

  await page.click('gather-list .gl-bar button:nth-of-type(2)');
  const text = await gatherLook(page);
  assert.equal(text.mode, 'text');
  assert.deepEqual(text.buttons, [a.pictures.en, a.fulltext.en], 'the helper is for the pictures');
  assert.ok(text.words > 0, 'the full text has every word');
  assert.ok(text.pictures.every((one) => one.width >= 24 && one.width < 48), 'the drawings stay, smaller, beside the words');

  await page.click('gather-list .gl-bar button:nth-of-type(1)');
  assert.equal((await gatherLook(page)).mode, 'pictures');
  await page.click('gather-list .gl-helper');
  assert.equal((await gatherLook(page)).mode, 'text', 'the helper shows the full text');
  assert.equal(await page.eval(() => document.activeElement.textContent), a.fulltext.en, 'and the focus is on the button for it');
}, EXTRAS);

scene('in Hindi, the gathering list\'s bar speaks Hindi and the drawings stay', async (page) => {
  await planFor(page);
  await page.choose('#lang', 'hi');
  await page.click('gather-list button');
  const a = GATHER_TEXT;
  const look = await gatherLook(page);
  assert.deepEqual(look.buttons, [a.pictures.hi, a.fulltext.hi, a.helper.hi]);
  assert.equal(look.mode, 'pictures');
  assert.ok(look.pictures.length > 1, 'the drawings are there in Hindi too');
  await page.click('gather-list .gl-bar button:nth-of-type(2)'); // the full text is where every word of the list shows, and the scene ends with the page's checks
  assert.ok((await gatherLook(page)).words > 0, 'the full text has the words of the banks');
}, EXTRAS);

scene('the gathering list can be shared as plain text from the page, in the language of the page, and says so when it can only copy', async (page) => {
  await planFor(page);
  await page.click('gather-list button');
  const a = GATHER_TEXT;
  const stand = (share, copy) => page.eval((s, c) => {
    window.__sent = { share: [], copy: [] };
    const reply = (kind, how) => async (data) => { window.__sent[kind].push(data); if (how !== 'ok') throw new DOMException(how, 'NotAllowedError'); };
    const set = (name, value) => Object.defineProperty(navigator, name, { value, configurable: true, writable: true });
    set('share', s === 'none' ? undefined : reply('share', s));
    set('clipboard', c === 'none' ? undefined : { writeText: reply('copy', c) });
  }, share, copy);
  const now = () => page.eval(() => ({ button: document.querySelector('gather-list .gl-send').textContent, status: document.querySelector('gather-list .gl-status').textContent, sent: window.__sent }));
  assert.equal((await now().catch(() => ({}))).button, a.share.en, 'the open list has the button');

  await stand('ok', 'ok');
  await page.click('gather-list .gl-send');
  assert.deepEqual((await now()).sent, { share: [{ text: shareText(gatherList(FIXTURE), 'en') }], copy: [] }, 'the share sheet gets the list as plain text');

  await stand('none', 'ok');
  await page.click('gather-list .gl-send');
  const copied = await now();
  assert.deepEqual(copied.sent, { share: [], copy: [shareText(gatherList(FIXTURE), 'en')] }, 'with no share sheet the list is copied');
  assert.equal(copied.status, a.copied.en);

  await page.choose('#lang', 'hi');
  const hindi = await now();
  assert.equal(hindi.button, a.share.hi);
  assert.equal(hindi.status, '', 'a new language takes the old message away');
  await stand('none', 'denied');
  await page.click('gather-list .gl-send');
  const failed = await now();
  assert.deepEqual(failed.sent, { share: [], copy: [shareText(gatherList(FIXTURE), 'hi')] });
  assert.equal(failed.status, a.failed.hi);
}, EXTRAS);

scene('changing an answer takes the plan away from the counter sheet link and the gathering list, and they hide; the next plan brings them back', async (page) => {
  const held = () => page.eval(() => [document.querySelector('counter-sheet-link').case, document.querySelector('counter-sheet-link').result,
    document.querySelector('gather-list').result]);
  await planFor(page);
  await openAnswers(page);
  await page.click(byId('/will/yes'));
  assert.deepEqual(await hiddenAll(page), [true, true]);
  assert.deepEqual(await held(), [null, null, null], 'neither keeps the old case or plan');

  await page.click(byId('/will/no')); // the answer put back, and the plan asked for again
  await page.click('#submit');
  await page.until('the plan', () => document.querySelector('#result') !== null);
  assert.deepEqual(await hiddenAll(page), [false, false], 'the next plan brings them back');
}, EXTRAS);

scene('a case the engine does not cover leaves no sheet link or list under its message', async (page) => {
  await submitUncovered(page);
  assert.deepEqual(await hiddenAll(page), [true, true]);
}, { ...EXTRAS, ...REFUSED });

scene('choosing Hindi gives every extra the page\'s language and takes nothing from them', async (page) => {
  const langs = () => page.eval((tags) => tags.map((n) => document.querySelector(n).lang), FROM_THE_PLAN);
  await planFor(page);
  assert.deepEqual(await langs(), ['en', 'en']);

  await page.choose('#lang', 'hi');
  assert.deepEqual(await langs(), ['hi', 'hi']);
  assert.deepEqual(await hiddenAll(page), [false, false], 'the plan is still there, so are they');
  assert.equal(await page.eval(() => document.querySelector('counter-sheet-link').case !== null), true, 'with the case');

  await page.choose('#lang', 'en');
  assert.deepEqual(await langs(), ['en', 'en']);
}, EXTRAS);

scene('choosing Hindi gives each voice control, the words\' and the question\'s, the page\'s language, and English gives it back', async (page) => {
  const langs = () => page.eval(() => [...document.querySelectorAll('voice-input')].map((v) => v.lang));
  await typing(page);
  assert.deepEqual(await langs(), ['en', 'en']);
  await page.choose('#lang', 'hi');
  assert.deepEqual(await langs(), ['hi', 'hi']);
  await page.choose('#lang', 'en');
  assert.deepEqual(await langs(), ['en', 'en']);
}, EXTRAS);

scene('words the voice control hears go into the box after what is there, are kept across a language switch, and are read only when Read is pressed', async (page) => {
  await typing(page);
  assert.equal(await page.eval(() => document.getElementById('intake-h').parentElement.contains(document.querySelector('voice-input'))), true, 'the voice control is in the section where the words are written');
  await hear(page, TEXTS.found);
  assert.equal(await boxHolds(page), TEXTS.found);
  assert.equal(await focused(page), 'situation', 'the reader is taken to the box to check what was heard');
  assert.deepEqual(posted(page), [], 'nothing is sent until they press Read');

  await page.fill('#situation', 'Papa guzar gaye.');
  await hear(page, 'SBI mein account hai.');
  assert.equal(await boxHolds(page), 'Papa guzar gaye.\n\nSBI mein account hai.', 'after what was there, a blank line between');
  await hear(page, '   ');
  assert.equal(await boxHolds(page), 'Papa guzar gaye.\n\nSBI mein account hai.', 'a transcript with nothing in it changes nothing');
  await page.choose('#lang', 'hi');
  assert.equal(await boxHolds(page), 'Papa guzar gaye.\n\nSBI mein account hai.', 'and the page keeps them when it is drawn again');

  await page.choose('#lang', 'en');
  await page.fill('#situation', '');
  await hear(page, TEXTS.found);
  await agree(page, 'situation');
  await page.click('#read');
  await page.until('the details card', () => document.querySelector('form#card') !== null);
  assert.deepEqual(posted(page), ['/api/intake'], 'the words went to be read, once');
}, EXTRAS);

// The microphone beside the question (`voice-input#ask-voice`, in the section of questions) is the same control as the one for the words. What it hears goes into the question box as typing does: after
// what is there, with a single space between (a question is a line, not paragraphs), the reader is taken to the box to check it, an answer on the page is taken away, and nothing is sent until Ask is pressed.
const hearAsk = (page, text) => page.eval((s) => document.getElementById('ask-voice').dispatchEvent(new CustomEvent('voice-transcript', { detail: { text: s }, bubbles: true, composed: true })), text);

scene('words the question\'s microphone hears go into the question box after what is there, with a single space, are kept across a language switch, and are sent only when Ask is pressed', async (page) => {
  assert.equal(await page.eval(() => document.getElementById('ask-h').parentElement.contains(document.getElementById('ask-voice'))), true, 'the voice control is in the section of questions');
  assert.equal(await page.eval(() => document.getElementById('ask-voice').localName), 'voice-input', 'and it is the same control as the one for the words');
  await hearAsk(page, ASK.found);
  assert.equal(await questionIn(page), ASK.found);
  assert.equal(await focused(page), 'question', 'the reader is taken to the box to check what was heard');
  assert.deepEqual(posted(page), [], 'nothing is sent until they press Ask');

  await page.fill('#question', 'What does the bank need');
  await hearAsk(page, 'for a nominee');
  assert.equal(await questionIn(page), 'What does the bank need for a nominee', 'after what was there, with a single space');
  await hearAsk(page, '   ');
  assert.equal(await questionIn(page), 'What does the bank need for a nominee', 'a transcript with nothing in it changes nothing');
  await page.choose('#lang', 'hi');
  assert.equal(await questionIn(page), 'What does the bank need for a nominee', 'and the page keeps them when it is drawn again');
  assert.equal(await page.eval(() => document.getElementById('ask-voice').lang), 'hi', 'with the microphone in the language of the page');
  assert.deepEqual(posted(page), [], 'nothing was sent');
}, EXTRAS);

scene('words the question\'s microphone hears after an answer is on the page take that answer away, as typing in the box does, and the next question is sent as it stands', async (page) => {
  await askThe(page, ASK.found);
  await theAnswer(page);
  await hearAsk(page, 'and for a joint account');
  assert.equal(await answerShown(page), false, 'an answer is only for the question it was found for');
  assert.equal(await questionIn(page), `${ASK.found} and for a joint account`, 'the question is the old one with what was heard after it');
  assert.deepEqual(posted(page), ['/api/ask'], 'only the first question was sent');
}, EXTRAS);

scene('with no extra switched on, the page has none of them and asks for none of their files', async (page) => {
  assert.equal(await page.eval((tags) => tags.some((n) => document.querySelector(n) !== null), [...FROM_THE_PLAN, 'case-copilot', 'voice-input', 'what-if-panel']), false);
  await planFor(page);
  assert.deepEqual(page.requests().filter((r) => new URL(r.url).pathname.startsWith('/static/extras/')), []);
});

scene('with the extras on and no model, there is no voice control (no box to fill) and no copilot, and the rest still comes with a plan', async (page) => {
  assert.equal(await page.eval(() => document.querySelector('voice-input')), null);
  assert.equal(await page.eval(() => document.querySelector('case-copilot')), null, 'the copilot has no model of its own to use here');
  await planFor(page);
  assert.deepEqual(await Promise.all(['counter-sheet-link', 'gather-list'].map((tag) => hiddenNow(page, tag))), [false, false]);
}, { url: NO_MODEL_URL });

// ---- the keyboard: Tab, from the top of the page, in each state it comes to
const NO_MOUSE = 'a reader with no mouse does not reach everything, in order, and see where they are (WCAG 2.1.1, 2.1.2, 2.4.3, 2.4.7, 2.4.11)';

scene('with Tab alone, the first page is reached in order, with the place shown', async (page) => {
  assert.deepEqual(await keyboard(page), [], NO_MOUSE);
});

scene('with Tab alone, the details card and the plan are reached in order, with the place shown', async (page) => {
  await planFor(page);
  assert.deepEqual(await keyboard(page), [], NO_MOUSE);
});

scene('with Tab alone, the page in Hindi is reached in order, with the place shown', async (page) => {
  await planFor(page);
  assert.deepEqual(await keyboard(page), [], NO_MOUSE);
}, where('/?lang=hi'));

scene('with Tab alone, an answer to a question is reached in order, with the place shown', async (page) => {
  await askThe(page, ASK.found);
  await theAnswer(page);
  assert.deepEqual(await keyboard(page), [], NO_MOUSE);
});

scene('with Tab alone, a message about a case the engine does not cover is reached in order, with the place shown', async (page) => {
  await submitUncovered(page);
  assert.deepEqual(await keyboard(page), [], NO_MOUSE);
}, REFUSED);

scene('with Tab alone, the privacy page is reached in order, with the place shown', async (page) => {
  assert.deepEqual(await keyboard(page), [], NO_MOUSE);
}, where('/privacy'));

scene('with Tab alone, the page with every extra on is reached in order, with the place shown', async (page) => {
  assert.deepEqual(await keyboard(page), [], NO_MOUSE);
  await planFor(page);
  await page.click('gather-list button');
  assert.deepEqual(await keyboard(page), [], NO_MOUSE);
}, EXTRAS);

scene('what a reader taps is big in the extras too: each of their buttons is at least 52 px high and wide', async (page) => {
  await planFor(page);
  await page.click('gather-list button'); // open, so what is inside it shows
  const small = await page.eval(() => [...document.querySelectorAll('voice-input, counter-sheet-link, gather-list')]
    .flatMap((box) => [...box.querySelectorAll('button, [role=button], select, input[type=text]')].filter((el) => el.checkVisibility()).map((el) => [box.localName, el, el.getBoundingClientRect()]))
    .filter(([, , r]) => r.width < 52 || r.height < 52)
    .map(([box, el, r]) => `${box}: ${el.tagName.toLowerCase()}${el.className ? `.${String(el.className).split(' ')[0]}` : ''} is ${Math.round(r.width)} by ${Math.round(r.height)} px`));
  assert.deepEqual(small, [], 'too small to tap with a thumb');
  assert.ok(await page.eval(() => document.querySelectorAll('voice-input button, counter-sheet-link button, gather-list button').length) >= 4, 'the scene found the buttons it is about');
}, EXTRAS);

// ---- drawings and colours (icons.js): a reader who reads little tells one document, one kind of line and one step from another by a drawing and a colour; the
// words are always there as well, and the drawing is left out for a screen reader, so nothing is said twice.

// The example's first account, as a plan with a line of every kind the page sorts things into: a document of each kind and of each need, conditions that match and
// that are not known yet, and a note of each group. The second account is the same plan under another bank, to show that nothing changes with the bank.
const EVERYTHING = (() => {
  const result = structuredClone(FIXTURE);
  const [plan] = result.plans;
  const [branch] = plan.branches;
  const cites = branch.checklist[0].docs[0].citations;
  plan.threshold = null;
  plan.notes = [];
  plan.branches = [branch];
  branch.checklist = Object.keys(DOC_INFO).map((key, i) => ({ need: NEEDS[i % 3], docs: [{ key, name: `The bank's name for ${key}`, form: null, citations: cites }] }));
  branch.alternatives = [];
  branch.conditions = [{ ...branch.conditions[0], status: 'met' }, { ...branch.conditions[0], key: 'still_open', status: 'unknown' }];
  const note = branch.notes[0];
  branch.notes = ['document_formality', 'nominee_trustee', 'bank_policy_governs'].map((kind) => ({ ...note, kind }));
  result.plans = [plan, { ...structuredClone(plan), account_id: 'second', bank: 'icici' }];
  return result;
})();
const KINDS = [...NEEDS.map((n) => `need.${n}`), 'group.check', 'group.know', 'group.policy', 'status.met', 'status.unknown'];

for (const lang of ['en', 'hi']) {
  scene(`each kind of document is drawn beside its name, each in a drawing of its own that a screen reader leaves out (${lang})`, async (page) => {
    await renderedIn(page, EVERYTHING, lang);
    const keys = Object.keys(DOC_INFO);
    const drawn = await page.eval(() => [...document.querySelector('#result section[aria-labelledby^="plan-"]').querySelectorAll('.doc')].map((d) => {
      const svg = d.querySelector(':scope > svg.ico');
      const box = svg?.getBoundingClientRect();
      return { icon: svg?.dataset.icon, shape: svg?.innerHTML, hidden: svg?.getAttribute('aria-hidden'), focusable: svg?.getAttribute('focusable'),
        title: svg?.querySelector('title') !== null, first: [...d.children].find((c) => !c.matches('label.tick')) === svg, width: box?.width, height: box?.height, said: d.innerText.replace(/\s+/g, ' ').trim() };
    }));
    // The page lists documents by need, not in the contract's order, so what is checked is that each of the fourteen is there once, each with the drawing of its own.
    assert.deepEqual(drawn.map((d) => d.icon).sort(), [...keys].sort(), 'a drawing for each of the fourteen documents, its own, once');
    assert.equal(new Set(drawn.map((d) => d.shape)).size, keys.length, 'no two documents are drawn alike');
    for (const d of drawn) {
      const key = d.icon;
      assert.ok(d.first, `${key}: the drawing comes first on its line, after the box to tick`);
      assert.ok(d.said.startsWith(DOC_INFO[key].label[lang]), `${key}: and the name we give the document follows it`);
      assert.equal(d.hidden, 'true', `${key}: the drawing is hidden from a screen reader`);
      assert.equal(d.focusable, 'false', `${key}: and is not a stop for Tab in old browsers`);
      assert.equal(d.title, false, `${key}: and carries no words of its own`);
      assert.ok(d.width >= 28 && d.height >= 28, `${key}: it is big enough to see (${d.width} by ${d.height} px)`);
    }
  }, where(`/?lang=${lang}`));
}

scene('each kind of line in a plan has a drawing, its words and a colour of its own, the same in every account and never a bank\'s', async (page) => {
  await renderedIn(page, EVERYTHING, 'en');
  const found = await page.eval(() => [...document.querySelectorAll('#result [data-kind]')].map((el) => {
    const svg = el.querySelector(':scope > svg.ico');
    return { kind: el.dataset.kind, icon: svg?.dataset.icon, first: el.firstElementChild === svg, hidden: svg?.getAttribute('aria-hidden'), said: el.textContent.replace(/\s+/g, ' ').trim(),
      ink: getComputedStyle(el).color, plan: el.closest('section[aria-labelledby^="plan-"]')?.getAttribute('aria-labelledby') };
  }));
  const kindsIn = (list) => [...new Set(list.map((f) => f.kind))].sort();
  assert.deepEqual(kindsIn(found), [...KINDS].sort(), 'every kind of line is there, and none that the page does not know');
  for (const plan of ['plan-0', 'plan-1']) assert.deepEqual(kindsIn(found.filter((f) => f.plan === plan)), [...KINDS].sort(), `${plan} has a line of every kind`);
  for (const f of found) {
    assert.equal(f.icon, f.kind, `${f.kind}: has its own drawing`);
    assert.ok(f.first && f.hidden === 'true', `${f.kind}: the drawing comes first and a screen reader leaves it out`);
    assert.equal(f.said, en(f.kind), `${f.kind}: and the words are with it`);
  }
  const body = await page.eval(() => getComputedStyle(document.body).color);
  const inkOf = (kind) => [...new Set(found.filter((f) => f.kind === kind).map((f) => f.ink))];
  for (const kind of KINDS) {
    assert.equal(inkOf(kind).length, 1, `${kind}: is one colour in every account, whatever the bank`);
    assert.notEqual(inkOf(kind)[0], body, `${kind}: is not the colour of plain text`);
  }
  for (const family of [NEEDS.map((n) => `need.${n}`), ['group.check', 'group.know', 'group.policy'], ['status.met', 'status.unknown']]) {
    assert.equal(new Set(family.map((k) => inkOf(k)[0])).size, family.length, `${family.join(', ')}: each has a colour of its own`);
  }
  const brand = await page.eval(() => [...document.querySelectorAll('#result, #result *')].filter((el) => /sbi|hdfc|icici/i.test(el.getAttribute('class') ?? '')).map((el) => el.tagName));
  assert.deepEqual(brand, [], 'nothing in the plan is styled for a bank');
});

for (const lang of ['en', 'hi']) {
  scene(`the three steps of the page each have a drawing beside their heading, and the questions after them have none (${lang})`, async (page) => {
    const say = (key) => t(key, lang);
    // The headings as the reader meets them: the screen for the words has the first step's and the questions', the card and the plan (after the example) the two between.
    const look = (ids) => page.eval((list) => list.map((id) => {
      const el = document.getElementById(id);
      const svg = el.querySelector(':scope > svg.ico');
      return { icon: svg?.dataset.icon, first: el.firstElementChild === svg, hidden: svg?.getAttribute('aria-hidden'), said: el.textContent.trim() };
    }), ids);
    const named = async (keys) => {
      const tree = await page.ax();
      for (const key of keys) assert.ok(tree.some((n) => n.role === 'heading' && n.name === say(key)), `a screen reader still reads "${say(key)}" as the heading, and only that`);
    };
    await typing(page);
    const [intake, ask] = await look(['intake-h', 'ask-h']);
    await named(['intake.heading', 'ask.heading']);
    await backToStart(page);
    await planFor(page);
    const [card, plan] = await look(['card-h', 'result-h']);
    await named(['card.heading', 'result.heading']);
    const heads = [intake, card, plan];
    assert.deepEqual(heads.map((x) => x.icon), ['step.describe', 'step.details', 'step.plan'], 'the steps, in order, each with its drawing');
    assert.deepEqual(heads.map((x) => x.said), ['intake.heading', 'card.heading', 'result.heading'].map(say), 'the words of each heading are what they were');
    assert.ok(heads.every((x) => x.first && x.hidden === 'true'), 'the drawing comes first and a screen reader leaves it out');
    assert.deepEqual([ask.icon, ask.said, await page.eval(() => document.getElementById('ask-h').classList.contains('step'))], [undefined, say('ask.heading'), false],
      'the questions are not a step: their heading has no drawing and is not set as a step\'s is');
  }, where(`/?lang=${lang}`));
}

scene('the drawings are part of the page: nothing more is fetched for them, bar the tab\'s icon, the one drawing in the band and the one picture on the open card, once each', async (page) => {
  await planFor(page);
  const fetched = page.requests().map((r) => new URL(r.url).pathname).filter((p) => !p.startsWith('/api/'));
  assert.deepEqual(fetched.filter((p) => /\.(png|jpe?g|gif|webp|svg|woff2?|ttf)$/i.test(p) && !['/static/favicon.svg', '/static/hero.svg', '/static/art-docs.webp'].includes(p)), [], 'no picture or font is asked for');
  assert.ok(fetched.filter((p) => p === '/static/art-docs.webp').length <= 1, 'the picture on the card, which is open before the plan, is asked for once at most');
  assert.ok(fetched.filter((p) => p === '/static/hero.svg').length <= 1, 'the drawing in the band is asked for once at most');
  assert.ok(await page.eval(() => document.querySelectorAll('#result svg.ico').length) > 10, 'and the plan is full of drawings all the same');
});

// ---- the weight of the page: what a first visit fetches comes packed, and a second visit is told "not changed", file by file.
// The file on disk behind an address of the page (null for an answer of the api).
const onDisk = (href) => {
  const path = new URL(href).pathname;
  const name = path === '/' ? 'index.html' : path.startsWith('/static/') ? path.slice('/static/'.length) : null;
  return name && new URL(`../../static/${name}`, import.meta.url);
};
// Waits until every answer the page has been given has finished arriving, so what it weighed is known.
const arrived = async (page) => { for (let i = 0; i < 100 && page.responses().some((r) => r.bytes === 0); i++) await new Promise((resolve) => setTimeout(resolve, 20)); };
// A ceiling to raise on purpose, not by the way. Every file costs about 520 bytes of headers on top of its body, so a new file weighs more than its text. The page with every extra
// on went from 100 KB to 110 KB on 29 Nov for Listen: a file of its own, the button, a privacy paragraph in two languages and two drawings (3.6 KB on the wire). The page went from 60 KB to
// 62 KB on 1 Dec for "Answer with pictures": its button and wording, a drawing for the button and the few lines that start and end the questions (the questions themselves, their pictures and
// their style sheet are fetched only when asked for). A first visit then weighed 60.4 KB when the tab's icon (0.7 KB, the browser's own request, counted when it has come) was in the sum.
// Both went up by about 1.9 KB on 2 Dec for "Letter" (62.0 to 63.9 KB, and 108.5 to 110.4 KB with every extra on, measured from the commit before it): its button, its wording in two languages,
// a drawing and the few lines of app.js that open its page (the page itself, its style sheet and its code, letter-view.js, letter.css and letter.js, are fetched only when asked for).
// Both went up by about 2 KB on 2 Dec for the page watch (63.9 to 65.9 KB, and 110.4 to 112.3 KB with every extra on): the line under a plan's title and the privacy paragraph, each in two
// languages (the Hindi is three bytes a letter), freshView, and the few lines of app.js and render.js that ask for it and draw it. The page watch asks nothing more on a server with no watch.
// The page went up by 1.9 KB on 3 Dec for the tick-box (65.9 to 67.8 KB) and the page with every extra on by 2.9 KB (112.3 to 115.2 KB): a file of its own, consent.js, the label and the
// message in two languages, the four places it is drawn, and, with every extra on, the copilot's box, its label and its message.
const WEIGHED = [['the page', PAGE_URL, 69_000], ['the page with every extra on', EXTRAS_URL, 117_000]];

for (const [what, url, budget] of WEIGHED) {
  scene(`a first visit is light: ${what} comes packed and weighs under ${budget / 1000} KB`, async (page) => {
    await arrived(page);
    const got = page.responses();
    const files = got.filter((r) => onDisk(r.url));
    assert.ok(files.length >= 14, `the page and its scripts were fetched (${files.length} files)`);
    for (const r of got) assert.equal(r.status, 200, `${r.url}: arrives whole the first time`);
    for (const r of files) {
      const size = statSync(onDisk(r.url)).size;
      // The server leaves out the comments of what it sends (app/web.py), so a file of 1.1 KB on disk can go out as 550 bytes, and a body under the size the server packs from
      // (1,000 bytes: app/main.py) goes as it is. A file that is packed must come to under 0.6 of its size on disk; one that is not must be that small already.
      if (size > 1000) assert.ok(r.encoding === 'gzip' ? r.body < size * 0.6 : r.body <= 1000, `${r.url}: ${size} bytes on disk, a body of ${r.body} over the wire (${r.encoding ?? 'not packed'})`);
    }
    const total = got.reduce((sum, r) => sum + r.bytes, 0);
    assert.ok(total < budget, `${total} bytes over the wire in ${got.length} requests, the ceiling is ${budget}`);
  }, { url });

  scene(`a second visit is cheap: ${what} asks about each file and is told it has not changed`, async (page) => {
    await arrived(page);
    const before = page.responses();
    await page.goto(url);
    await page.until('the page to be ready', () => { const m = document.querySelector('main'); return m !== null && !m.hasAttribute('aria-busy'); });
    await arrived(page);
    const again = page.responses().slice(before.length);
    // The icon of the tab is the browser's own request, made when the browser likes (after the page is ready, and sometimes after the window of this scene has closed, so it falls in
    // the first visit's answers or the second's by chance): it belongs to neither list. A first visit's weight (above) counts it when it has come.
    const files = (list) => list.filter((r) => onDisk(r.url) && !r.url.endsWith('/static/favicon.svg'));
    const names = (list) => [...new Set(files(list).map((r) => r.url))].sort();
    assert.deepEqual(names(again), names(before), 'every file is asked about again, and none is a file the first visit did not fetch');
    for (const r of files(again)) {
      assert.equal(r.body, 0, `${r.url}: nothing of the file is sent again (${r.body} bytes of it were)`);
      if (['Script', 'Stylesheet'].includes(r.type)) assert.equal(r.status, 304, `${r.url}: the server said "not changed"`);
    }
    const api = again.filter((r) => !onDisk(r.url)).reduce((sum, r) => sum + r.bytes, 0);
    assert.ok(api < 4000, `what the page asks its server anew (what it must not store) weighs ${api} bytes`);
  }, { url });
}

// The privacy page's own sentences weigh about 6 KB on the wire and only that page says them, so they are a file of their own (static/privacy-strings.js): a first visit to the page does not
// fetch it, and the privacy page fetches it once. (A first visit's ceiling is above; this is what keeps a page nobody has opened out of it.)
scene('a first visit does not fetch the privacy page\'s own sentences; the privacy page fetches them once', async (page) => {
  await arrived(page);
  const asked = () => page.requests().filter((r) => new URL(r.url).pathname === '/static/privacy-strings.js').length;
  assert.equal(asked(), 0, 'the page fetches the privacy page\'s sentences');
  await page.goto(new URL('/privacy', PAGE_URL).href);
  await page.until('the privacy page to be drawn', () => document.querySelector('#main h2') !== null);
  assert.equal(asked(), 1, 'the privacy page fetches its sentences once');
}, { url: PAGE_URL });

// ---- the bar: "Help" and the three steps, in one slim row that is in reach from every part of the page (row 10 of the brief for readers who read little). "Start again" is at the end of the page and in Help.
// It is a strip under the heading: Help is a button, a drawing and its words, and each step is a circle with its word under it (Questions, Check, Plan). A bar of two rows takes a big part of a phone screen the
// whole time the reader scrolls, so it is one row, in a narrow window too. In a window tall enough to spare the room it stays at the top as the page is scrolled, and the page leaves room for it, so what Tab
// or a link takes the reader to is never under it.
const STEP_WORDS = ['intake.heading', 'card.heading', 'result.heading']; // the steps' headings, as Help lists them
const STEP_SHORT = ['steps.intake', 'steps.card', 'steps.result']; // the word under each circle, which is also its name for a screen reader

for (const lang of ['en', 'hi']) {
  scene(`the bar is on the page from the first moment: "Help" is a button with a drawing and its words, and "Start again" is not in it (${lang})`, async (page) => {
    const say = (key) => t(key, lang);
    const bar = await page.eval(() => {
      const nav = document.getElementById('bar');
      return nav === null ? null : {
        tag: nav.tagName, label: nav.getAttribute('aria-label'), after: nav.previousElementSibling?.id, before: nav.nextElementSibling?.id, noHome: document.getElementById('bar-home') === null,
        buttons: [...nav.querySelectorAll(':scope > button')].map((b) => ({ id: b.id, said: b.textContent.trim(), icon: b.querySelector(':scope > svg.ico')?.dataset.icon, first: b.firstElementChild?.tagName === 'svg', hidden: b.querySelector('svg')?.getAttribute('aria-hidden') })),
      };
    });
    assert.deepEqual(bar, {
      tag: 'NAV', label: say('bar.label'), after: 'top', before: 'main', noHome: true,
      buttons: [
        { id: 'bar-help', said: say('bar.help'), icon: 'nav.help', first: true, hidden: 'true' },
      ],
    }, 'a strip of its own between the heading and the page, one button of its own, the drawing first and hidden from a screen reader, and no "Start again" in it');
    const tree = await page.ax();
    assert.ok(has(tree, 'button', say('bar.help')), 'a screen reader finds Help by its words');
    assert.ok(tree.some((n) => n.role === 'navigation' && n.name === say('bar.label')), 'in a landmark of its own');
  }, where(`/?lang=${lang}`));
}

// Where what the page moves to starts, against the bottom of the bar (a number under 0 is under the bar): a button the reader tabs back up the page to (it is in the window,
// 20 px from its top, under the bar: the page moves it clear), and the part a link goes to (the one in a message about an answer, the one that skips to the page). With a card on the page.
async function clearOfBar(page) {
  await page.eval(() => {
    document.getElementById('clear').focus({ preventScroll: true });
    scrollTo(0, document.getElementById('submit').getBoundingClientRect().top + scrollY - 20);
  });
  await page.key('Tab', { shift: true });
  const tabbed = await page.eval(() => ({ on: document.activeElement.id, gap: document.activeElement.getBoundingClientRect().top - document.getElementById('bar').getBoundingClientRect().bottom }));
  const linked = await page.eval(() => {
    scrollTo(0, document.documentElement.scrollHeight);
    location.hash = '#card-h';
    return document.getElementById('card-h').getBoundingClientRect().top - document.getElementById('bar').getBoundingClientRect().bottom;
  });
  return { on: tabbed.on, tabbed: tabbed.gap, linked };
}

scene('the bar stays at the top of the window as the page is scrolled, and what the reader is taken to is not under it', async (page) => {
  await planFor(page);
  const seen = await page.eval(() => {
    scrollTo(0, document.documentElement.scrollHeight);
    const nav = document.getElementById('bar').getBoundingClientRect();
    const help = document.getElementById('bar-help').getBoundingClientRect();
    const top = document.elementFromPoint(help.left + help.width / 2, help.top + help.height / 2);
    return { scrolled: scrollY, position: getComputedStyle(document.getElementById('bar')).position, top: nav.top, reachable: top?.closest('#bar-help') !== null };
  });
  assert.ok(seen.scrolled > 1000, 'the plan makes a long page');
  assert.deepEqual([seen.position, seen.top, seen.reachable], ['sticky', 0, true], 'the bar is at the top of the window, and Help can be pressed there');
  await openAnswers(page); // the button the reader tabs back to is in the card, which a plan folds
  const gaps = await clearOfBar(page);
  assert.equal(gaps.on, 'submit');
  assert.ok(gaps.tabbed >= 0, `the button the reader tabs to starts ${-gaps.tabbed} px under the bar`);
  assert.ok(gaps.linked >= 0, `the part a link goes to starts ${-gaps.linked} px under the bar`);
});

scene('in a window too short to spare the room the bar scrolls away with the page', async (page) => {
  await page.setViewport(800, 400);
  const seen = await page.eval(() => { scrollTo(0, 300); return { position: getComputedStyle(document.getElementById('bar')).position, top: document.getElementById('bar').getBoundingClientRect().top }; });
  assert.deepEqual([seen.position, seen.top < 0], ['static', true]);
});

for (const lang of ['en', 'hi']) {
  scene(`"Help" opens a box that explains the page and sends the reader nowhere; closing it puts them back where they were (${lang})`, async (page) => {
    const say = (key, vars) => t(key, lang, vars);
    await words(page, 'my father died');
    await page.click('#bar-help');
    const box = await page.eval(() => {
      const el = document.getElementById('help');
      return el === null ? null : {
        modal: el.tagName === 'DIALOG' && el.open && el.matches(':modal'),
        named: document.getElementById(el.getAttribute('aria-labelledby'))?.textContent.trim(),
        said: el.innerText.replace(/\s+/g, ' ').trim(),
        steps: [...el.querySelectorAll('ol > li')].map((li) => li.textContent.trim()),
        drawn: [...el.querySelectorAll('ol > li')].map((li) => li.querySelector('svg.ico')?.dataset.icon),
        goes: el.querySelectorAll('a, input, textarea, select').length,
        buttons: [...el.querySelectorAll('button')].map((b) => b.id),
        again: ((b) => (b === null ? null : [b.textContent.trim(), b.querySelector(':scope > svg.ico')?.dataset.icon]))(document.getElementById('help-again')),
        focus: document.activeElement.id,
      };
    });
    assert.ok(box !== null && box.modal, 'a box over the page, which the browser holds still behind it');
    assert.equal(box.named, say('help.title'), 'named by its heading');
    for (const key of ['app.purpose', 'help.steps', 'help.circles', 'app.nosave', 'app.notice.privacy']) assert.ok(box.said.includes(squash(say(key))), `it says ${key}`);
    assert.ok(box.said.includes(squash(say('help.again', { button: say('bar.home') }))), 'and says what "Start again" does, naming the button as the page shows it');
    assert.deepEqual(box.steps, STEP_WORDS.map((k) => say(k)), 'the three steps, in order, named as their headings are');
    assert.deepEqual(box.drawn, ['step.describe', 'step.details', 'step.plan'], 'each with its drawing');
    assert.deepEqual([box.goes, box.buttons], [0, ['help-close', 'help-again']], 'it sends the reader nowhere: no link, no box to fill in, two buttons: one to close it, one to start again');
    assert.deepEqual(box.again, [say('bar.home'), 'nav.home'], '"Start again" is in it as at the end of the page: its words and its drawing');
    assert.doesNotMatch(box.said, /\d{3,}/, 'no number to call: the page knows no helpline');
    assert.equal(box.focus, 'help-h', 'reading starts at its heading');
    assert.deepEqual(posted(page), [], 'nothing was sent');

    await page.click('#help-close');
    await page.until('the box to close', () => document.getElementById('help') === null);
    assert.equal(await focused(page), 'bar-help', 'the reader is back on the button they pressed');
    assert.equal(await page.eval(() => document.getElementById('situation').value), 'my father died', 'what they wrote is still there');

    await page.click('#bar-help');
    await page.key('Escape');
    await page.until('the box to close', () => document.getElementById('help') === null);
    assert.equal(await focused(page), 'bar-help', 'Escape closes it, and puts the reader back too');
  }, where(`/?lang=${lang}`));
}

scene('"Start again" in Help asks first when there is something on the page, as at the end of the page: keeping closes Help and changes nothing, clearing gives the page as new', async (page) => {
  await words(page, 'my father died');
  await page.click('#bar-help');
  await page.click('#help-again');
  await page.until('the question', () => document.getElementById('confirm') !== null);
  assert.equal(await page.eval(() => document.getElementById('help')), null, 'Help is closed, so there is one box at a time');
  assert.deepEqual(await asked(page), askedIn(en, 'confirm.clear', 'card.reset'), 'it asks the same question');
  assert.equal(await focused(page), 'confirm-keep', 'with the reader on the answer that loses nothing');
  await page.click('#confirm-keep');
  await answered(page);
  assert.equal(await focused(page), 'bar-help', 'the reader is back on the button that opened Help');
  assert.equal(await page.eval(() => document.getElementById('situation').value), 'my father died', 'nothing was cleared');

  await page.click('#bar-help');
  await page.click('#help-again');
  await page.until('the question', () => document.getElementById('confirm') !== null);
  await page.click('#confirm-yes');
  await page.until('the page to start again', () => document.getElementById('pictures') !== null && document.getElementById('question').value === '' && document.querySelector('form#card') === null && !document.querySelector('main').hasAttribute('aria-busy'));
  assert.equal(await page.eval(() => location.search), '?lang=en', 'in the language it was in');
});

scene('"Start again" in Help, with nothing on the page, closes Help and only takes the reader to the top: there is nothing to lose, so nothing is asked', async (page) => {
  await page.eval(() => scrollTo(0, 400));
  assert.ok(await page.eval(() => scrollY) > 0, 'the page can be scrolled');
  await page.click('#bar-help');
  await page.click('#help-again');
  await page.until('Help to close', () => document.getElementById('help') === null);
  assert.equal(await asked(page), null);
  assert.deepEqual([await page.eval(() => scrollY), await focused(page)], [0, 'main'], 'at the top, on the page\'s main part');
  assert.deepEqual(posted(page), [], 'nothing was sent');
});

scene('the open Help box holds up for a reader with no mouse, no sight or poor sight, at 320 px as well', async (page) => {
  await page.click('#bar-help');
  assert.equal(await page.eval(() => document.getElementById('help')?.open), true); // the checks that end every scene then run with the box open
});

scene('a browser without dialogs is told the same in its own box, and nothing is left open', async (page) => {
  await page.eval(() => { delete HTMLDialogElement.prototype.showModal; window.alert = (said) => { window.said = said; }; });
  await page.click('#bar-help');
  const said = await page.eval(() => window.said);
  for (const key of ['help.title', 'app.purpose', 'help.steps', 'help.circles', 'app.nosave', 'app.notice.privacy']) assert.ok(said.includes(en(key)), `it says ${key}`);
  assert.equal(await page.eval(() => document.getElementById('help')), null, 'no box of the page\'s own');
});

// ---- "Start again" is a button at the end of the page, first in the footer (before its two notices), on every screen: a drawing and its words, as it was in the bar. Help has it too (the scenes of Help, above).
const againFace = (page) => page.eval(() => {
  const b = document.getElementById('again');
  return b === null ? null : {
    in: b.closest('footer')?.id, last: document.getElementById('main').nextElementSibling?.id, firstInFoot: document.getElementById('foot').firstElementChild.contains(b), inBar: document.getElementById('bar').contains(b),
    said: b.textContent.trim(), icon: b.querySelector(':scope > svg.ico')?.dataset.icon, drawingFirst: b.firstElementChild?.tagName === 'svg', hidden: b.querySelector('svg')?.getAttribute('aria-hidden'),
  };
});
const againIs = (say) => ({ in: 'foot', last: 'foot', firstInFoot: true, inBar: false, said: say('bar.home'), icon: 'nav.home', drawingFirst: true, hidden: 'true' });

for (const lang of ['en', 'hi']) {
  scene(`"Start again" is a button at the end of the page, first in the footer, a drawing and its words, and not in the bar (${lang})`, async (page) => {
    assert.deepEqual(await againFace(page), againIs((key) => t(key, lang)));
  }, where(`/?lang=${lang}`));
}

for (const [what, put] of [['the details card', exampleCard], ['the plan', planFor]]) {
  scene(`"Start again" is at the end of the page on ${what} too`, async (page) => {
    await put(page);
    assert.deepEqual(await againFace(page), againIs(en));
  });
}

scene('"Start again" at the end of the page works from the keyboard: Enter on it asks first', async (page) => {
  await words(page, 'my father died');
  await page.focus('#again');
  assert.equal(await focused(page), 'again');
  await page.key('Enter');
  assert.deepEqual(await asked(page), askedIn(en, 'confirm.clear', 'card.reset'));
});

for (const [what, put] of [['words written', (page) => words(page, 'my father died')], ['a question written', (page) => page.fill('#question', 'what is a nominee?')], ['the example', exampleCard]]) {
  scene(`"Start again" at the end of the page asks first when there is something on the page (${what}): keeping changes nothing, clearing gives the page as new`, async (page) => {
    await put(page);
    const mine = await page.eval(() => [document.getElementById('situation')?.value ?? null, document.getElementById('question').value]);
    await page.click('#again');
    assert.deepEqual(await asked(page), askedIn(en, 'confirm.clear', 'card.reset'), 'it asks, as "Clear everything and start again" does; the answer that clears says what it does');
    assert.equal(await focused(page), 'confirm-keep', 'with the reader on the answer that loses nothing');
    await page.click('#confirm-keep');
    await answered(page);
    assert.equal(await focused(page), 'again', 'the reader is back on the button they pressed');
    assert.deepEqual(await page.eval(() => [document.getElementById('situation')?.value ?? null, document.getElementById('question').value]), mine, 'nothing was cleared');

    await page.click('#again');
    await page.click('#confirm-yes');
    await page.until('the page to start again', () => document.getElementById('pictures') !== null && document.getElementById('question').value === '' && document.querySelector('form#card') === null && !document.querySelector('main').hasAttribute('aria-busy'));
    assert.equal(await page.eval(() => location.search), '?lang=en', 'in the language it was in');
  });
}

scene('"Start again" at the end of the page, with nothing on the page, only takes the reader to the top: there is nothing to lose, so nothing is asked', async (page) => {
  await page.eval(() => scrollTo(0, 400));
  assert.ok(await page.eval(() => scrollY) > 0, 'the page can be scrolled');
  await page.click('#again');
  assert.equal(await asked(page), null);
  assert.deepEqual([await page.eval(() => scrollY), await focused(page)], [0, 'main'], 'at the top, on the page\'s main part');
  assert.deepEqual(posted(page), [], 'nothing was sent');
});

scene('the bar and the button at the end of the page are rebuilt in the new language when the language changes, and the reader keeps what they wrote', async (page) => {
  await words(page, 'my father died');
  await page.choose('#lang', 'hi');
  await page.until('the page in Hindi', () => document.documentElement.lang === 'hi');
  assert.deepEqual(await page.eval(() => [...document.querySelectorAll('#bar > button')].map((b) => b.textContent.trim())), [hi('bar.help')]);
  assert.equal(await page.eval(() => document.getElementById('again').textContent.trim()), hi('bar.home'), 'and the button at the end of the page');
  assert.equal(await page.eval(() => document.getElementById('situation').value), 'my father died');
});

// ---- where the reader is, and what they have ready (row 13 of the brief for readers who read little): the three steps as circles in the bar, each with its word under it, the reader's step marked,
// and a box to tick beside each document of a plan. The ticks are the reader's own note: nothing is sent, the example's are kept in the page's memory only, and a reader's own are kept in the tab until it is closed (the scenes on what the tab keeps).
// A step that is on the page is a button that takes the reader to its heading (row 7: the way back to an earlier step, and on to a later one); a step that is not is only a drawing.
const STEP_ICONS = ['step.describe', 'step.details', 'step.plan'];
const STEP_HEADS = ['intake-h', 'card-h', 'result-h'];
// The three dots as the page shows them: the state of each (done, now or next), with a star on the one the page calls the current step.
const dots = (page) => page.eval(() => [...document.querySelectorAll('#steps > li')].map((li) => `${li.dataset.state}${li.querySelector('[aria-current="step"]') !== null ? '*' : ''}`));
// What each of the three is: a BUTTON (its step is on the page) or a SPAN (it is not).
const dotKinds = (page) => page.eval(() => [...document.querySelectorAll('#steps > li')].map((li) => li.firstElementChild.tagName));

for (const lang of ['en', 'hi']) {
  scene(`the bar shows the three steps as circles in order, each with its word under it, which is its name for a screen reader, and the first is the reader's step on a new page (${lang})`, async (page) => {
    const say = (key) => t(key, lang);
    const box = await page.eval(() => {
      const list = document.getElementById('steps');
      return list === null ? null : {
        tag: list.tagName, role: list.getAttribute('role'), inBar: list.parentElement.id, label: list.getAttribute('aria-label'),
        dots: [...list.children].map((li) => ({
          tag: li.tagName, part: li.firstElementChild.tagName, icon: li.querySelector('svg.ico')?.dataset.icon, hidden: li.querySelector('svg')?.getAttribute('aria-hidden'),
          name: li.querySelector('button, [role=img]')?.getAttribute('aria-label'), words: li.textContent.trim(),
        })),
      };
    });
    const kinds = ['SPAN', 'SPAN', 'SPAN']; // none is on the first screen: the words, the card and the plan are not
    assert.deepEqual(box, {
      tag: 'OL', role: 'list', inBar: 'bar', label: say('steps.label'),
      dots: STEP_ICONS.map((icon, i) => ({ tag: 'LI', part: kinds[i], icon, hidden: 'true', name: say(STEP_SHORT[i]), words: say(STEP_SHORT[i]) })),
    }, 'a list of three in the bar, each a circle with a drawing the reader\'s screen reader leaves out and its word under it, which is its name');
    assert.deepEqual(await dots(page), ['now*', 'next', 'next'], 'the first step is the reader\'s, and the page says so to a screen reader as well');
    const tree = await page.ax();
    const roles = ['image', 'image', 'image']; // the browser's name for role="img" is "image"
    STEP_SHORT.forEach((key, i) => assert.ok(has(tree, roles[i], say(key)), `a screen reader finds the step "${say(key)}" as a ${roles[i]} of that name`));
    assert.equal(tree.filter((n) => ['button', 'image'].includes(n.role) && STEP_SHORT.some((key) => n.name === say(key))).length, 3, 'and each once: the drawing inside is left out');
  }, where(`/?lang=${lang}`));
}

scene('a step that is on the page is a button that takes the reader to its heading, below the bar, and changes nothing else', async (page) => {
  assert.deepEqual(await dotKinds(page), ['SPAN', 'SPAN', 'SPAN'], 'on the first screen the words, the card and the plan are not on the page');
  await planFor(page);
  assert.deepEqual(await dotKinds(page), ['SPAN', 'BUTTON', 'BUTTON'], 'with a plan, the card and the plan are on the page; the screen for the words is not');
  await page.fill('#question', 'my father died');
  const before = await dots(page);
  const sent = page.requests().length;
  const small = await page.eval(() => [...document.querySelectorAll('#steps button')].map((b) => b.getBoundingClientRect()).filter((r) => r.width < 44 || r.height < 44).length);
  assert.equal(small, 0, 'each is a target of 44 px or more');
  for (const i of [2, 1]) { // down to the plan, up to the card
    await page.click(`#steps > li:nth-child(${i + 1}) > button`);
    assert.equal(await focused(page), STEP_HEADS[i], 'the reader is on the heading of the step');
    const where = await page.eval((id) => { const r = document.getElementById(id).getBoundingClientRect(); return { gap: r.top - document.getElementById('bar').getBoundingClientRect().bottom, seen: r.bottom <= innerHeight }; }, STEP_HEADS[i]);
    assert.ok(where.gap >= 0 && where.seen, `the heading is in the window and not under the bar (${where.gap} px below it)`);
  }
  assert.deepEqual(await dots(page), before, 'where the reader has got to is what they have done, not where they are looking');
  assert.equal(page.requests().length, sent, 'nothing was asked of the server');
  assert.equal(await page.eval(() => document.getElementById('question').value), 'my father died', 'and what was written is there');
});

scene('the step buttons work from the keyboard, in the order of the steps, after the buttons of the bar', async (page) => {
  await planFor(page); // a plan has the card's heading and the plan's, the two steps that are buttons
  assert.deepEqual(await page.eval(() => [...document.querySelectorAll('#bar button')].map((b) => b.id || b.getAttribute('aria-label'))), [...BAR, en('steps.card'), en('steps.result')], 'the bar in reading order');
  await page.focus('#steps > li:nth-child(3) > button');
  await page.key('Enter');
  assert.equal(await focused(page), 'result-h');
  await page.focus('#steps > li:nth-child(2) > button');
  await page.key(' ');
  assert.equal(await focused(page), 'card-h');
});

scene('the reader\'s step moves as the page does: the card, the plan, and back when an answer is changed; a question moves nothing', async (page) => {
  await page.fill('#question', 'what is a nominee?');
  assert.deepEqual(await dots(page), ['now*', 'next', 'next'], 'a question written before there is a plan does not move the reader on');
  await page.fill('#question', '');
  await exampleCard(page);
  assert.deepEqual(await dots(page), ['done', 'now*', 'next'], 'the card is in front of the reader: describing is done, checking is now');
  await page.click('#submit');
  await page.until('the plan', () => document.querySelector('#result') !== null);
  assert.deepEqual(await dots(page), ['done', 'done', 'now*'], 'with the plan, checking is done too');
  await page.fill('#question', 'what is a nominee?');
  assert.deepEqual(await dots(page), ['done', 'done', 'now*'], 'a question about the plan is no step of its own: the plan is still the reader\'s step');
  await openAnswers(page);
  await page.click(byId('/will/yes'));
  assert.equal(await planShown(page), false);
  assert.deepEqual(await dots(page), ['done', 'now*', 'next'], 'an answer changed takes the plan away, and the reader is back at checking, question or none');
});

scene('the steps are drawn again in the new language and keep the reader\'s step', async (page) => {
  await planFor(page);
  await page.choose('#lang', 'hi');
  await page.until('the page in Hindi', () => document.documentElement.lang === 'hi');
  assert.deepEqual(await dots(page), ['done', 'done', 'now*']);
  assert.deepEqual(await page.eval(() => [document.getElementById('steps').getAttribute('aria-label'), ...[...document.querySelectorAll('#steps > li > *')].map((s) => s.getAttribute('aria-label'))]),
    [hi('steps.label'), ...STEP_SHORT.map((k) => hi(k))], 'named in Hindi, the buttons as well as the drawings');
});

// The bar is a strip of Help (and Listen) and the steps, one slim row in a narrow window too; what Tab or a link takes the reader to is clear of all of it.
for (const lang of ['en', 'hi']) {
  scene(`in the narrowest window the bar is still one slim row, and what the reader is taken to is still not under it (${lang})`, async (page) => {
    await page.setViewport(320, 640, true);
    await planFor(page);
    await openAnswers(page); // the button the reader tabs back to is in the card, which a plan folds
    const bar = await page.eval(() => Math.round(document.getElementById('bar').getBoundingClientRect().height));
    assert.ok(bar <= 80, `one row, not two (${bar} px)`);
    assert.equal(await page.eval(() => getComputedStyle(document.getElementById('bar')).position), 'sticky');
    const gaps = await clearOfBar(page);
    assert.equal(gaps.on, 'submit');
    assert.ok(gaps.tabbed >= 0, `the button the reader tabs to starts ${-gaps.tabbed} px under the bar (${bar} px)`);
    assert.ok(gaps.linked >= 0, `the part a link goes to starts ${-gaps.linked} px under the bar (${bar} px)`);
  }, where(`/?lang=${lang}`));
}

// Each step is its circle with its word under it, in one target of 44 px or more: the word is centred under the circle, inside the target, and not smaller than 14 px.
for (const lang of ['en', 'hi']) {
  scene(`each step has its word under its circle, centred, 14 px or more, inside the one target (${lang})`, async (page) => {
    await page.setViewport(360, 740, true);
    await planFor(page);
    const steps = await page.eval(() => [...document.querySelectorAll('#steps > li > *')].map((step) => {
      const dot = step.querySelector(':scope > .dot')?.getBoundingClientRect();
      const word = step.querySelector(':scope > .word');
      const w = word?.getBoundingClientRect();
      const box = step.getBoundingClientRect();
      return dot === undefined || w === undefined ? null : {
        under: Math.round(w.top - dot.bottom), centred: Math.abs(w.left + w.width / 2 - (dot.left + dot.width / 2)) <= 1, size: parseFloat(getComputedStyle(word).fontSize),
        inside: w.left >= box.left - 0.5 && w.right <= box.right + 0.5 && w.bottom <= box.bottom + 0.5, target: [Math.round(box.width), Math.round(box.height)],
      };
    }));
    assert.equal(steps.length, 3);
    steps.forEach((s, i) => {
      assert.ok(s !== null, `step ${i + 1} has a circle and a word`);
      assert.ok(s.under >= 0, `step ${i + 1}: the word is under the circle, not beside it (${s.under} px below it)`);
      assert.ok(s.centred, `step ${i + 1}: the word is centred under the circle`);
      assert.ok(s.size >= 14, `step ${i + 1}: the word is ${s.size} px, under 14`);
      assert.ok(s.inside, `step ${i + 1}: the word is inside the target`);
      assert.ok(s.target.every((n) => n >= 44), `step ${i + 1}: the target is ${s.target} px, under 44 each way`);
    });
  }, where(`/?lang=${lang}`));
}

// What the plan holds, as the boxes to tick: for each account, each box's document and whether it is ticked.
const boxes = (page) => page.eval(() => [...document.querySelectorAll('#result section[aria-labelledby^="plan-"]')].map((s) => [...s.querySelectorAll('input[type=checkbox][data-doc]')].map((b) => [b.dataset.doc, b.checked])));
const tickedKeys = async (page) => (await boxes(page)).map((list) => [...new Set(list.filter(([, on]) => on).map(([key]) => key))]);

scene('each document of a plan has a box to tick, named by the document, and the page says once what the ticks are', async (page) => {
  await planFor(page);
  const found = await page.eval(() => {
    const docs = [...document.querySelectorAll('#result .doc')];
    const hint = document.getElementById('ticks-hint');
    const first = document.querySelector('#result input[type=checkbox]');
    return {
      docs: docs.length,
      own: docs.map((d) => {
        const inputs = [...d.querySelectorAll('input')];
        const label = d.querySelector(':scope > label.tick');
        const named = document.getElementById(inputs[0]?.getAttribute('aria-labelledby') ?? '');
        return { inputs: inputs.length, type: inputs[0]?.type, inside: label !== null && label.contains(inputs[0]), blank: label?.textContent.trim() === '', ticked: inputs[0]?.checked, first: d.firstElementChild === label,
          by: named !== null && d.contains(named) && named.classList.contains('doc-label') ? named.textContent : null };
      }),
      hints: document.querySelectorAll('#ticks-hint').length,
      hintSays: hint?.textContent.trim(),
      hintFirst: hint !== null && first !== null && Boolean(hint.compareDocumentPosition(first) & Node.DOCUMENT_POSITION_FOLLOWING),
      hintIn: hint !== null && hint.closest('#result') !== null,
      labels: docs.map((d) => d.querySelector('.doc-label').textContent),
    };
  });
  assert.ok(found.docs > 10, 'the example\'s plan lists documents');
  for (const [i, d] of found.own.entries()) {
    assert.deepEqual([d.inputs, d.type, d.inside, d.blank, d.ticked, d.first], [1, 'checkbox', true, true, false, true], `document ${i}: one box, in a label of its own with no words, not ticked, before the drawing`);
    assert.equal(d.by, found.labels[i], `document ${i}: the box is named by the name we give the document`);
  }
  assert.deepEqual([found.hints, found.hintSays, found.hintFirst, found.hintIn], [1, en('ticks.hint'), true, true], 'one line says what the ticks are, in the plan, before the first box');
  const tree = await page.ax();
  const names = new Set(found.labels);
  assert.equal(tree.filter((n) => n.role === 'checkbox' && names.has(n.name)).length, found.docs, 'a screen reader finds a box for each document, by the document\'s name');
});

scene('a plan with no document in it has no hint about ticks', async (page) => {
  const result = structuredClone(FIXTURE);
  for (const plan of result.plans) for (const branch of plan.branches) { branch.checklist = []; branch.alternatives = []; }
  await renderedIn(page, result, 'en');
  assert.equal(await page.eval(() => document.querySelectorAll('#result input').length), 0, 'no box');
  assert.equal(await page.eval(() => document.getElementById('ticks-hint')), null, 'and no line about boxes');
  assert.equal(await page.eval(() => document.querySelectorAll('#result .ready').length), 0, 'and no count of them');
});

scene('a tick is made wherever the account\'s plan lists the document, and in no other account\'s plan', async (page) => {
  await planFor(page);
  const [one, two] = await boxes(page);
  assert.ok(two !== undefined, 'the example has two accounts');
  const count = (list, key) => list.filter(([k]) => k === key).length;
  const shared = one.map(([k]) => k).find((k) => count(one, k) > 1 && count(two, k) > 0);
  assert.ok(shared !== undefined, 'the scene found a document that the first account lists twice and the second lists too');
  const sent = page.requests().length;
  const inPlan = (n) => `#result section[aria-labelledby="plan-${n}"] input[data-doc="${shared}"]`;

  await page.click(inPlan(0));
  const after = await boxes(page);
  assert.deepEqual(after[0].filter(([, on]) => on).length, count(one, shared), 'it is ticked everywhere the first account lists it');
  assert.deepEqual(after[0].filter(([, on]) => on).map(([k]) => k), one.filter(([k]) => k === shared).map(([k]) => k), 'and nothing else is');
  assert.deepEqual(after[1].filter(([, on]) => on), [], 'in the other account, nothing is');
  assert.equal(page.requests().length, sent, 'ticking asks nothing of the server');

  // unticking where it is listed last unticks it in each place; ticking in the other account is that account's alone
  await page.eval((selector) => { const all = document.querySelectorAll(selector); all[all.length - 1].id = 'last-place'; }, inPlan(0));
  await page.click('#last-place');
  assert.deepEqual((await boxes(page))[0].filter(([, on]) => on), [], 'unticked in the last place, it is unticked in each');
  await page.click(inPlan(1));
  const other = await boxes(page);
  assert.deepEqual([other[0].filter(([, on]) => on).length, other[1].filter(([, on]) => on).length], [0, count(two, shared)], 'the other account\'s tick is its own');
});

scene('a tick needs no mouse: Space ticks the box the reader tabbed to, and a screen reader is told it is ticked', async (page) => {
  await planFor(page);
  await page.focus('#result input[type=checkbox]');
  await page.key(' ');
  assert.equal(await page.eval(() => document.querySelector('#result input[type=checkbox]').checked), true);
  assert.ok((await page.ax()).some((n) => n.role === 'checkbox' && n.props.checked === 'true'), 'the box says it is ticked');
});

scene('what is ticked stays through a new language, and through an answer changed and the plan asked for again', async (page) => {
  await planFor(page);
  await page.click('#result section[aria-labelledby="plan-0"] input[data-doc="claim_form"]');
  const ticked = await tickedKeys(page);
  assert.deepEqual(ticked, [['claim_form'], []], 'the scene ticked a document of the first account');

  await page.choose('#lang', 'hi');
  await page.until('the page in Hindi', () => document.documentElement.lang === 'hi');
  assert.deepEqual(await tickedKeys(page), ticked, 'a new language keeps them');
  assert.equal(await page.eval(() => document.getElementById('ticks-hint')?.textContent.trim()), hi('ticks.hint'), 'and the line about them is in the new language');

  await openAnswers(page); // the card is folded again after the switch
  await page.click(byId('/will/yes'));
  assert.equal(await planShown(page), false);
  await page.click(byId('/will/no'));
  await page.click('#submit');
  await page.until('the plan', () => document.querySelector('#result') !== null);
  assert.deepEqual(await tickedKeys(page), ticked, 'an answer changed and put back gives the same plan, with the same ticks');
});

scene('the example\'s ticks are kept in the page\'s memory only: no cookie, no storage, nothing sent', async (page) => {
  await planFor(page);
  const sent = page.requests().length;
  await page.click('#result input[type=checkbox]');
  assert.equal(await page.eval(() => document.querySelectorAll('#result input:checked').length) > 0, true);
  assert.deepEqual(await page.cookies(), [], 'no cookies');
  assert.equal(await page.eval(() => localStorage.length + sessionStorage.length), 0, 'nothing kept in the browser');
  assert.equal(page.requests().length, sent, 'and nothing sent');
  assert.equal(await page.eval(async () => (await indexedDB.databases()).length), 0, 'no database of the page\'s own');
  assert.equal(await page.eval(async () => (typeof caches === 'undefined' ? 0 : (await caches.keys()).length)), 0, 'and no cache');
});

scene('a box to tick is a big target, and a box that is ticked looks ticked', async (page) => {
  await planFor(page);
  const small = await page.eval(() => [...document.querySelectorAll('#result label.tick')].map((el) => el.getBoundingClientRect()).filter((r) => r.width < 52 || r.height < 52).map((r) => `${Math.round(r.width)} by ${Math.round(r.height)} px`));
  assert.deepEqual(small, [], 'every box to tick is at least 52 px high and wide to press');
  assert.ok(await page.eval(() => document.querySelectorAll('#result label.tick').length) > 10, 'the scene found the boxes');
  const look = () => page.eval(() => { const s = getComputedStyle(document.querySelector('#result label.tick')); return [s.borderTopWidth, s.borderTopColor, s.backgroundColor]; });
  const before = await look();
  await page.click('#result input[type=checkbox]');
  const after = await look();
  assert.equal(before[0], '2px', 'it has a border all round, as a choice on the card has');
  assert.notDeepEqual(after.slice(1), before.slice(1), 'and a ticked one looks different from one that is not');
});

// ---- documents ready (the author's feedback of 3 Dec 2026, item 6): each route says how many of the documents it takes the reader has ticked ("3 of 7 documents ready"), and a tick moves it.
// What a route takes, as the page counts it: one for each document it needs (a line of "any one of these" is one), and one more when it adds one of several sets. The documents needed only in some
// situations and the ones the bank may also ask for are not counted (view.js readiness; written out here so that a change there has to be noticed).
const takes = (b) => b.checklist.filter((i) => i.need === 'required').length + (b.alternatives.length > 0 ? 1 : 0);
// What route j of account i says of its documents: the words (a status, so a screen reader says them after a tick), the bar's own numbers, whether the bar is left out of what a screen reader reads (the words
// say it all) and what stands right after, which is the documents.
const readyIn = (page, i, j) => page.eval((id) => {
  const el = document.getElementById(id).parentElement.querySelector('.ready');
  if (el === null) return null;
  const bar = el.querySelector('progress');
  return { words: el.querySelector('[role="status"]').textContent, value: bar.value, max: bar.max, barHidden: bar.getAttribute('aria-hidden'), next: el.nextElementSibling?.textContent.trim() };
}, branchId(i, j));
// The count of each route of each account, in the order the page shows them: [done, total].
async function counts(page) {
  const found = [];
  for (const [i, plan] of FIXTURE.plans.entries()) for (const j of plan.branches.keys()) { const r = await readyIn(page, i, j); found.push([r.value, r.max]); }
  return found;
}
// Every count on the page, whatever the plan is.
const readyNow = (page) => page.eval(() => [...document.querySelectorAll('#result .ready')].map((el) => [el.querySelector('progress').value, el.querySelector('progress').max]));
const tickIn = (page, i, key) => page.click(`#result section[aria-labelledby="plan-${i}"] input[data-doc="${key}"]`);

scene('each route says how many of the documents it takes are ready: none at first, in words and in a bar, right above the documents', async (page) => {
  await planFor(page);
  assert.deepEqual(FIXTURE.plans.flatMap((p) => p.branches.map(takes)), [5, 4, 5, 4], 'the example: two routes for each account, taking five documents and four');
  for (const [i, plan] of FIXTURE.plans.entries()) for (const [j, b] of plan.branches.entries()) {
    assert.deepEqual(await readyIn(page, i, j), { words: en('ready.count', { n: 0, total: takes(b) }), value: 0, max: takes(b), barHidden: 'true', next: en('need.required') },
      `plan ${i + 1}, route ${j + 1}: none ready, and the count stands right above the documents it counts`);
  }
  assert.equal(await page.eval(() => document.querySelectorAll('#result .ready [role="status"]').length), 4, 'one count for each route, and a status of its own');
});

scene('a tick moves the count of each route of its account that takes the document, and of no other account; a document needed only in some situations moves none', async (page) => {
  await planFor(page);
  await tickIn(page, 0, 'claim_form');
  assert.deepEqual(await counts(page), [[1, 5], [1, 4], [0, 5], [0, 4]], 'both routes of the first account take the claim form; the second account has not ticked it');
  assert.equal((await readyIn(page, 0, 0)).words, en('ready.count', { n: 1, total: 5 }), 'and the words say so');
  await tickIn(page, 0, 'disclaimer');
  assert.deepEqual(await counts(page), [[1, 5], [1, 4], [0, 5], [0, 4]], 'a document needed only in some situations is ticked and counts for nothing');
  await tickIn(page, 1, 'claim_form');
  assert.deepEqual(await counts(page), [[1, 5], [1, 4], [1, 5], [1, 4]], 'the second account\'s tick is its own');
  await tickIn(page, 0, 'claim_form');
  assert.deepEqual(await counts(page), [[0, 5], [0, 4], [1, 5], [1, 4]], 'taking a tick away takes the count down');
});

scene('a line of "any one of these" is one document of the count, whichever of them is ticked and however many', async (page) => {
  await planFor(page);
  await tickIn(page, 0, 'independent_declaration');
  assert.equal((await readyIn(page, 0, 0)).value, 1, 'one of the two is ticked: the line is ready');
  await tickIn(page, 0, 'legal_heir_certificate');
  assert.equal((await readyIn(page, 0, 0)).value, 1, 'both are ticked: still one line');
  await tickIn(page, 0, 'independent_declaration');
  assert.equal((await readyIn(page, 0, 0)).value, 1, 'one taken away: the line is still ready');
  await tickIn(page, 0, 'legal_heir_certificate');
  assert.equal((await readyIn(page, 0, 0)).value, 0, 'and not ready with neither');
});

scene('a route that adds one of several sets is not all ready until a set is whole', async (page) => {
  await planFor(page);
  for (const key of ['claim_form', 'death_proof', 'ovd']) await tickIn(page, 0, key);
  const first = async () => (await counts(page)).slice(0, 2);
  assert.deepEqual(await first(), [[3, 5], [3, 4]], 'the route\'s own documents are three of its four: the set is the fourth, so the count is not full');
  await tickIn(page, 0, 'indemnity_bond');
  assert.deepEqual(await first(), [[4, 5], [3, 4]], 'one document of the second set is not the set');
  await tickIn(page, 0, 'independent_declaration');
  assert.deepEqual(await first(), [[5, 5], [4, 4]], 'both documents of the second set are: it is whole, though its disclaimer (needed only in some situations) is not ticked');
  await tickIn(page, 0, 'indemnity_bond');
  await tickIn(page, 0, 'succession_certificate');
  assert.deepEqual(await first(), [[4, 5], [4, 4]], 'the first set is one document, and it makes the set');
});

scene('the count is in the reader\'s language, and a new language keeps what is ticked and its count', async (page) => {
  await planFor(page);
  await tickIn(page, 0, 'claim_form');
  await page.choose('#lang', 'hi');
  await page.until('the page in Hindi', () => document.documentElement.lang === 'hi');
  assert.equal((await readyIn(page, 0, 0)).words, hi('ready.count', { n: 1, total: 5 }), 'the ticked document is counted, in Hindi');
  assert.equal((await readyIn(page, 1, 0)).words, hi('ready.count', { n: 0, total: 5 }), 'and the other account\'s count is its own');
});

// ---- clear feedback (row 6 of the brief for readers who read little): a control shows at once that it is pressed, a button that is waiting for the server shows a ring beside
// its words, and a phone buzzes once, briefly, when a wait ends. No sound, anywhere.
const lookOf = (page, selector) => page.eval((s) => {
  const style = getComputedStyle(document.querySelector(s));
  return { background: style.backgroundColor, color: style.color, border: style.borderTopColor };
}, selector);
// What the control looks like at rest, while the left button is held down on it, and after the reader slid off it and let go; with the contrast of its words while held.
async function pressedLook(page, selector) {
  await useHelpers(page);
  const rest = await lookOf(page, selector);
  await page.press(selector);
  const held = await lookOf(page, selector);
  const ratio = await page.eval((s) => { const el = document.querySelector(s); return window.a11y.ratio(window.a11y.rgb(getComputedStyle(el).color), window.a11y.behind(el)); }, selector);
  await page.release({ away: true });
  return { rest, held, ratio, after: await lookOf(page, selector) };
}

scene('a button, a choice and a box to tick each look different while they are pressed, readable all the while, and look as before when the reader lets go elsewhere', async (page) => {
  await exampleCard(page);
  await page.click('#submit');
  await page.until('the plan', () => document.querySelector('#result') !== null);
  await openAnswers(page); // the card's button and its choices are in the card, which a plan folds
  for (const [what, selector] of [['a button', '#bar-help'], ['a button of the page\'s main action', '#submit'], ['a choice', 'form#card .opt'], ['a box to tick', '#result label.tick']]) {
    const look = await pressedLook(page, selector);
    assert.notDeepEqual(look.held, look.rest, `${what} looks the same pressed as at rest`);
    assert.ok(look.ratio >= 4.5, `${what} is hard to read while pressed (${look.ratio.toFixed(2)}:1)`);
    assert.deepEqual(look.after, look.rest, `${what} does not go back to how it looked`);
  }
  assert.equal(await page.eval(() => document.getElementById('help')), null, 'letting go away from the help button opens nothing');
});

// What a button that is waiting for the server looks like: the ring after its words (the pseudo-element) and whether it turns.
const ringOf = (page, selector) => page.eval((s) => {
  const after = getComputedStyle(document.querySelector(s), '::after');
  return { content: after.content, width: Number.parseFloat(after.width) || 0, turns: after.animationName !== 'none' };
}, selector);
const NO_RING = { content: 'none', width: 0, turns: false };

for (const lang of ['en', 'hi']) {
  scene(`a button waiting for the server shows a ring beside its words, which stands still for a reader who asked for less motion, and the ring goes with the wait (${lang})`, async (page) => {
    await page.setViewport(320, 640, true);
    await exampleCard(page);
    assert.deepEqual(await ringOf(page, '#submit'), NO_RING, 'no ring before the plan is asked for');
    await holdRequests(page);
    await page.click('#submit');
    await page.until('the first step to be asked', () => window.held.length === 1);
    const ring = await ringOf(page, '#submit');
    assert.ok(ring.content !== 'none' && ring.width >= 12, `a ring at least 12 px wide stands beside the words of the button that waits (${JSON.stringify(ring)})`);
    assert.equal(ring.turns, true, 'and it turns');
    assert.equal(await page.eval(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth), true, 'the ring does not make the page wider than a 320 px screen');
    const rest = await lookOf(page, '#submit');
    await page.press('#submit');
    assert.deepEqual(await lookOf(page, '#submit'), rest, 'a button that is waiting does not look pressed');
    await page.release({ away: true });

    await page.media({ 'prefers-reduced-motion': 'reduce' });
    assert.deepEqual(await ringOf(page, '#submit'), { ...ring, turns: false }, 'for a reader who asked for less motion the ring stays, standing still');
    await page.media({ 'prefers-reduced-motion': 'no-preference' });

    await letGo(page);
    await page.until('the second step to be asked', () => window.held.length === 1);
    await letGo(page);
    await page.until('the plan', () => document.querySelector('#result') !== null);
    assert.deepEqual(await ringOf(page, '#submit'), NO_RING, 'the ring goes when the plan comes');
  }, where(`/?lang=${lang}`));
}

// What a reader on a slow connection sees before the page's own code has come: a ring that turns, and no words (the words are the code's). The code is made
// not to come here by blocking its address, so this is not a scene: a scene waits for the page to be ready.
test('until the page code has come the page shows a turning ring and no words, and for a reader who asked for less motion the ring stands still', async () => {
  const page = await browser.newPage();
  try {
    await page.cdp('Network.setBlockedURLs', { urls: ['*/static/app.js'] });
    await page.setViewport(320, 640, true);
    await page.goto(PAGE_URL);
    const look = () => page.eval(() => {
      const after = getComputedStyle(document.getElementById('main'), '::before');
      return {
        root: document.documentElement.className.trim(),
        content: after.content,
        width: Number.parseFloat(after.width) || 0,
        turns: after.animationName !== 'none',
        words: document.getElementById('main').textContent.trim(),
        wider: document.documentElement.scrollWidth > document.documentElement.clientWidth,
      };
    });
    const ring = await look();
    assert.equal(ring.root, 'can-run', 'the script that asks whether the browser can run the page has run');
    assert.ok(ring.content !== 'none' && ring.width >= 24, `a ring at least 24 px wide stands in the main part (${JSON.stringify(ring)})`);
    assert.equal(ring.turns, true, 'and it turns');
    assert.equal(ring.words, '', 'with no words');
    assert.equal(ring.wider, false, 'the ring does not make the page wider than a 320 px screen');
    await page.media({ 'prefers-reduced-motion': 'reduce' });
    assert.deepEqual(await look(), { ...ring, turns: false }, 'for a reader who asked for less motion the ring stays, standing still');
    assert.deepEqual(page.problems({ allow: ['request failed:  inspector', 'ERR_BLOCKED_BY_CLIENT'] }), [], 'the browser complained of nothing but the file that was blocked');
  } finally {
    await page.close();
  }
});

scene('the button that reads the words shows the ring while it waits, and not after (the words that cannot be read leave the button where it was)', async (page) => {
  await typing(page);
  await agree(page, 'situation');
  await page.fill('#situation', TEXTS.unusable);
  await holdRequests(page);
  await page.click('#read');
  await page.until('the words to be sent', () => window.held.length === 1);
  assert.equal((await ringOf(page, '#read')).turns, true, 'the button that reads the words shows it');
  await letGo(page);
  await theMessage(page);
  assert.deepEqual(await ringOf(page, '#read'), NO_RING, 'and not after');
}, { allow: ['status of 502 (Bad Gateway)'] });

scene('the button that looks up the question shows the ring while it waits, and only it: a button that is not available for another reason shows none', async (page) => {
  await holdRequests(page);
  await askThe(page, ASK.found);
  await page.until('the question to be sent', () => window.held.length === 1);
  assert.equal((await ringOf(page, '#ask-send')).turns, true, 'the button that looks up the question shows it');
  await letGo(page);
  await theAnswer(page);
  assert.deepEqual(await ringOf(page, '#ask-send'), NO_RING, 'and not after');

  const other = await page.eval(() => {
    const button = document.createElement('button');
    button.textContent = 'Not yet'; // a button must have a name, or the page's own accessibility check fails the scene
    button.setAttribute('aria-disabled', 'true');
    document.querySelector('main').append(button);
    return getComputedStyle(button, '::after').content;
  });
  assert.equal(other, 'none', 'a button marked unavailable, but not waiting, has no ring');
});

// ---- the look, slice 2 (3 Dec 2026): the band holds one drawing (static/hero.svg), low on its right, where no word of the page ever is; it rises as the page opens, and a box that is ticked pops.
// Both stand still for a reader who asked for less motion. The drawing is a pseudo-element of the band, placed against the band's edges, so its box is worked out from the band's.
const heroOf = (page) => page.eval(() => {
  const band = document.querySelector('body > header');
  const style = getComputedStyle(band, '::after');
  const edges = (el) => { const { left, right, top, bottom } = el.getBoundingClientRect(); return { left, right, top, bottom }; };
  const b = edges(band);
  const right = b.right - Number.parseFloat(style.right);
  const bottom = b.bottom - Number.parseFloat(style.bottom);
  return {
    shown: style.content !== 'none' && style.content !== 'normal' && style.backgroundImage.includes('hero.svg'),
    rises: style.animationName === 'rise',
    box: { left: right - Number.parseFloat(style.width), right, top: bottom - Number.parseFloat(style.height), bottom },
    band: b,
    words: [...band.querySelectorAll('h1, .lang')].map(edges),
    bar: edges(document.getElementById('bar')),
    wider: document.documentElement.scrollWidth > document.documentElement.clientWidth,
  };
});
const meet = (a, b) => a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top;

for (const lang of ['en', 'hi']) {
  scene(`the drawing in the band stands low on its right, clear of the title, the language choice and the bar, on every width it is shown at, and under 22 rem it is not shown (${lang})`, async (page) => {
    for (const [width, height, mobile] of [[320, 640, true], [360, 740, true], [430, 900, true], [800, 600, false], [1280, 800, false]]) {
      await page.setViewport(width, height, mobile);
      const hero = await heroOf(page);
      const at = `at ${width} px`;
      assert.equal(hero.wider, false, `${at}: the page does not go sideways`);
      assert.equal(hero.shown, width >= 352, `${at}: the drawing is shown from 22 rem (352 px) up, and under that the band is left to its words`);
      if (!hero.shown) continue;
      assert.equal(hero.rises, true, `${at}: it rises as the page opens`);
      const { box, band, bar } = hero;
      assert.ok(box.left >= band.left && box.right <= band.right && box.top >= band.top && box.bottom <= band.bottom, `${at}: it is inside the band (${JSON.stringify(box)} in ${JSON.stringify(band)})`);
      assert.ok(box.bottom <= bar.top, `${at}: it ends where the bar begins, not under it (${box.bottom} to ${bar.top})`);
      assert.deepEqual(hero.words.filter((w) => meet(box, w)), [], `${at}: it does not cover the title or the language choice`);
      assert.ok(box.right - box.left >= 96, `${at}: it is big enough to be seen as a drawing`);
    }
  }, where(`/?lang=${lang}`));
}

scene('the drawing in the band stands still for a reader who asked for less motion, and the band is as tall before the page is drawn as after', async (page) => {
  assert.equal((await heroOf(page)).rises, true, 'it rises as the page opens');
  await page.media({ 'prefers-reduced-motion': 'reduce' });
  const still = await heroOf(page);
  assert.deepEqual([still.shown, still.rises], [true, false], 'for a reader who asked for less motion it stays, standing still');
  await page.media({ 'prefers-reduced-motion': 'no-preference' });
  const drawn = await page.eval(() => document.querySelector('body > header').getBoundingClientRect().height);
  const empty = await page.eval(() => { const band = document.querySelector('body > header'); const kept = [...band.childNodes]; band.replaceChildren(); const h = band.getBoundingClientRect().height; band.replaceChildren(...kept); return h; });
  assert.ok(drawn - empty < 8, `the band is ${empty} px high with nothing in it and ${drawn} px with its words, so the page does not jump when it is drawn`);
});

// The part of the bar that fills (::-webkit-progress-value) is the browser's own: a page cannot read its computed style (getComputedStyle with that pseudo-element gives the progress element's own style), so
// this reads what the style sheets declare for it: the last rule of that selector that applies now (a rule in a media block counts only while the media matches). That it is drawn moving is for the eye, on the phone.
const declared = (page, selector, property) => page.eval((s, p) => {
  let value = null;
  const walk = (rules) => {
    for (const rule of rules) {
      if (rule.media) { if (matchMedia(rule.media.mediaText).matches) walk(rule.cssRules); } else if (rule.selectorText?.split(',').map((x) => x.trim()).includes(s)) value = rule.style.getPropertyValue(p) || value;
    }
  };
  for (const sheet of document.styleSheets) walk(sheet.cssRules);
  return value;
}, selector, property);

scene('the bar of documents ready fills over a moment when a document is ticked, and jumps for a reader who asked for less motion', async (page) => {
  await planFor(page);
  const FILLS = '.ready progress::-webkit-progress-value';
  const fills = async () => [await declared(page, FILLS, 'transition-property'), await declared(page, FILLS, 'transition-duration')];
  assert.equal(await page.eval(() => document.querySelectorAll('#result .ready progress').length > 0), true, 'the plan has its bars');
  assert.equal(await declared(page, FILLS, 'background'), 'var(--navy)', 'the part that fills is the page\'s navy (so what is read below is the right rule)');
  assert.deepEqual(await fills(), ['width', '0.2s'], 'it fills over a fifth of a second when its value changes');
  await page.media({ 'prefers-reduced-motion': 'reduce' });
  assert.deepEqual(await fills(), ['none', '0s'], 'for a reader who asked for less motion it jumps');
  await page.media({ 'prefers-reduced-motion': 'no-preference' });
});

scene('a box that is ticked pops, and stays still for a reader who asked for less motion', async (page) => {
  await planFor(page);
  const pops = () => page.eval(() => getComputedStyle(document.querySelector('#result label.tick input')).animationName);
  assert.equal(await pops(), 'none', 'a box that is not ticked does not move');
  await page.click('#result label.tick');
  assert.equal(await pops(), 'pop', 'a box that has just been ticked pops');
  await page.click('#result label.tick');
  assert.equal(await pops(), 'none', 'and one that is cleared again does not');
  await page.media({ 'prefers-reduced-motion': 'reduce' });
  await page.click('#result label.tick');
  assert.equal(await pops(), 'none', 'for a reader who asked for less motion a ticked box does not move');
  await page.media({ 'prefers-reduced-motion': 'no-preference' });
});

// A phone's buzz is asked for through navigator.vibrate. The scene puts its own there, to see what is asked and when; a pattern is a list of lengths in milliseconds:
// buzz, pause, buzz, ... So the buzzes are the even places.
const listenForBuzz = (page) => page.eval(() => { window.buzzed = []; navigator.vibrate = (pattern) => { window.buzzed.push([pattern].flat()); return true; }; });
const buzzes = (page) => page.eval(() => window.buzzed.splice(0));
const buzzesIn = (pattern) => pattern.filter((_, i) => i % 2 === 0).length;
const lasts = (pattern) => pattern.reduce((sum, ms) => sum + ms, 0);
// The one kind of buzz: a single short one when a wait ends, whether what was asked for has come or has failed (the reader may be looking away; the screen says which). What the page says on the spot,
// with no wait to end (a box with nothing written, a tick not given, an amount that is not a number), buzzes nothing. There is no pattern of several buzzes: to a reader who is already anxious it feels
// like an alarm, and the screen says what went wrong anyway.
const buzzedOnce = (list, what) => {
  assert.equal(list.length, 1, `${what}: one buzz is asked for (${JSON.stringify(list)})`);
  assert.deepEqual([buzzesIn(list[0]), lasts(list[0]) <= 100], [1, true], `${what}: one buzz of 100 ms or less (${JSON.stringify(list[0])})`);
};

scene('a phone buzzes once, briefly, when the plan comes; what the reader does on their own, and what the page says on the spot with no wait to end, buzzes nothing', async (page) => {
  await listenForBuzz(page);
  await exampleCard(page);
  await page.choose('#lang', 'hi');
  await page.fill('#question', 'nominee kaun hota hai?');
  await page.fill('#question', '');
  assert.deepEqual(await buzzes(page), [], 'putting an example in, switching language and typing buzz nothing');

  const low = byId('/accounts/0/balance/low');
  const was = await page.eval((s) => document.querySelector(s).value, low);
  await page.fill(low, 'abc');
  await page.click('#submit');
  await page.until('the message', () => document.getElementById('problem') !== null);
  assert.deepEqual(await buzzes(page), [], 'an amount that is not a number is said on the spot, with no wait to end: no buzz');

  await page.fill(low, was);
  await page.click('#submit');
  await page.until('the plan', () => document.querySelector('#result') !== null);
  buzzedOnce(await buzzes(page), 'the plan');

  await page.click('#result input[type=checkbox]');
  assert.deepEqual(await buzzes(page), [], 'ticking a document buzzes nothing');
});

scene('a phone buzzes when a case the engine does not cover is said so, and not once more when the page is drawn again in another language', async (page) => {
  await listenForBuzz(page);
  await submitUncovered(page);
  buzzedOnce(await buzzes(page), 'a case that is not covered');
  await page.choose('#lang', 'hi');
  assert.deepEqual(await buzzes(page), [], 'drawing the same message in Hindi buzzes nothing');
}, REFUSED);

scene('a phone buzzes once when the words have been read into a card', async (page) => {
  await listenForBuzz(page);
  await readThe(page, TEXTS.found);
  await theCard(page);
  buzzedOnce(await buzzes(page), 'the card read from the words');
});

scene('a phone buzzes once when the words could not be read', async (page) => {
  await listenForBuzz(page);
  await readThe(page, TEXTS.unusable);
  await theMessage(page);
  buzzedOnce(await buzzes(page), 'words that could not be read');
}, { allow: ['status of 502 (Bad Gateway)'] }); // the words that cannot be read come back as a 502, which the browser logs

scene('a phone buzzes once when an answer comes, also when the documents do not answer, and also when the question could not be looked up', async (page) => {
  await listenForBuzz(page);
  await askThe(page, ASK.found);
  await theAnswer(page);
  buzzedOnce(await buzzes(page), 'an answer');
  await askThe(page, ASK.none);
  await page.until('the documents do not answer', (said) => document.getElementById('answer-h')?.innerText.trim() === said, en('ask.none'));
  buzzedOnce(await buzzes(page), 'the documents do not answer');
  await askThe(page, ASK.unusable);
  await page.until('the message', () => document.getElementById('answer')?.classList.contains('error'));
  buzzedOnce(await buzzes(page), 'a question that could not be looked up');
}, { allow: ['status of 502 (Bad Gateway)'] });

scene('a browser with no way to buzz is let be: the page works as it did', async (page) => {
  await page.eval(() => { navigator.vibrate = undefined; });
  await planFor(page);
  assert.equal(await planShown(page), true);
  await askThe(page, ASK.found);
  await theAnswer(page);
  assert.equal(await answerShown(page), true);
});

// ---- Listen (for readers who read little): a button in the bar that reads the screen's own fixed text aloud with the browser's own voice (speechSynthesis), one on each question that reads
// the same, and one under each account of a plan that reads that account alone (its title, its routes and its documents, by the page's own names). Never what a person wrote, an answer,
// a source, a note or a condition, and nothing is sent anywhere for it: an account is read only by a voice kept on the device, as it comes from the reader's own case and an online voice may send
// its words to its maker. A button is there only when the browser has a voice for the language of the page, and for Hindi only once the Hindi has been reviewed; in a browser with none the
// page is as it was. The browser's speech is a stand-in here (fakeSpeech).
const EN_VOICE = { name: 'Test English', lang: 'en-IN', localService: true };
const HI_VOICE = { name: 'Test Hindi', lang: 'hi-IN', localService: true };
const ONLINE_EN_VOICE = { name: 'Online English', lang: 'en-US', localService: false };
const barButtons = (page) => page.eval(() => [...document.querySelectorAll('#bar > button')].map((b) => b.id)); // the bar's own, not the step circles in its list
const readOut = (page) => page.eval(() => window.speech.said);
const speechState = (page) => page.eval(() => [window.speech.cancels, window.speech.waiting()]);
const FIRST = keysFor('first', { words: true }); // what the bar reads on the first screen of the test server, which has the box for the words
const LINES = (lines, voice) => lines.map((text) => ({ text, lang: voice.lang, voice: voice.name }));
const WORDS = (lang, voice, keys = FIRST) => LINES(keys.map((key) => t(key, lang)), voice);
// Which of these lines the screen does not say, as the reader sees its main part: none, when each is there.
const notOnScreen = async (page, lines) => {
  const seen = squash(await page.eval(() => document.getElementById('main').innerText));
  return lines.filter((line) => !seen.includes(squash(line)));
};
// The button as the reader meets it: its words, its drawing (first, and hidden from a screen reader), and whether the reader is on it. Null when it is not on the page, or is there and out of sight.
const listenFace = (page, id = 'bar-listen') => page.eval((id) => {
  const b = document.getElementById(id);
  return b === null || b.getClientRects().length === 0 ? null : { said: b.textContent.trim(), icon: b.querySelector(':scope > svg.ico')?.dataset.icon, first: b.firstElementChild?.tagName === 'svg', hidden: b.querySelector('svg')?.getAttribute('aria-hidden'), here: document.activeElement === b };
}, id);
const FACE = (say, which, here) => ({ said: say(`bar.${which}`), icon: `nav.${which}`, first: true, hidden: 'true', here });

scene('with a voice for the language of the page the bar gets a Listen button after the others, a speaker with its words, and nothing is read until it is pressed', async (page) => {
  assert.deepEqual(await barButtons(page), [...BAR, 'bar-listen']);
  assert.deepEqual(await listenFace(page), FACE(en, 'listen', false));
  assert.ok(has(await page.ax(), 'button', en('bar.listen')), 'a screen reader finds it by its words');
  assert.deepEqual(await readOut(page), [], 'nothing is read until the reader asks');
}, { speech: [EN_VOICE] });

scene('Listen reads the page\'s own fixed text in order, with a voice kept on the device before an online one; it says Stop meanwhile, the reader still on it, and Listen again when the last is read', async (page) => {
  const requests = page.requests().length;
  await page.click('#bar-listen');
  assert.deepEqual(await readOut(page), WORDS('en', EN_VOICE), 'the fixed text, in order, in the voice on the device');
  assert.deepEqual(await listenFace(page), FACE(en, 'stop', true), 'the same button says Stop, with a drawing of its own, and the reader is still on it');
  await page.eval((n) => window.speech.finish(n), FIRST.length - 1);
  assert.equal((await listenFace(page)).said, en('bar.stop'), 'still reading while the last is not read');
  await page.eval(() => window.speech.finish());
  assert.deepEqual(await listenFace(page), FACE(en, 'listen', true), 'Listen again when the last is read');
  assert.equal(page.requests().length, requests, 'nothing was asked of the server, or of anyone, for it');
  assert.deepEqual(await notOnScreen(page, FIRST.map((key) => en(key))), [], 'and each of the lines is on the first screen');
}, { speech: [ONLINE_EN_VOICE, EN_VOICE] });

scene('Stop ends the reading at once; a word that arrives late from a reading that was stopped does not end the next one', async (page) => {
  await page.eval(() => { window.speech.hold = true; });
  await page.click('#bar-listen');
  await page.click('#bar-listen');
  assert.deepEqual(await listenFace(page), FACE(en, 'listen', true), 'Listen again at once');
  assert.deepEqual(await speechState(page), [1, 0], 'the browser was told to stop, and nothing is left waiting');
  await page.click('#bar-listen');
  assert.equal((await readOut(page)).length, 2 * FIRST.length, 'read again, from the start');
  await page.eval(() => window.speech.release()); // the "canceled" of the first reading arrives only now
  assert.deepEqual(await listenFace(page), FACE(en, 'stop', true), 'the late word of the first reading does not end the second');
  await page.eval((n) => window.speech.finish(n), FIRST.length);
  assert.deepEqual(await listenFace(page), FACE(en, 'listen', true));
}, { speech: [EN_VOICE] });

scene('a browser that ends a stopped reading with an "end", not an error, is let be the same: the late word does not end the next reading', async (page) => {
  await page.eval(() => { window.speech.hold = true; window.speech.cancelWith = 'end'; });
  await page.click('#bar-listen');
  await page.click('#bar-listen');
  await page.click('#bar-listen');
  await page.eval(() => window.speech.release());
  assert.deepEqual(await listenFace(page), FACE(en, 'stop', true), 'the late end of the first reading does not end the second');
}, { speech: [EN_VOICE] });

scene('Listen can be started and stopped with the keyboard, and the reader stays on it', async (page) => {
  await page.focus('#bar-listen');
  await page.key('Enter');
  assert.deepEqual(await listenFace(page), FACE(en, 'stop', true));
  await page.key(' ');
  assert.deepEqual(await listenFace(page), FACE(en, 'listen', true));
  assert.deepEqual(await speechState(page), [1, 0]);
}, { speech: [EN_VOICE] });

scene('a voice that fails ends the reading: Listen again, what was left waiting let go, the page carries on', async (page) => {
  await page.click('#bar-listen');
  await page.eval(() => { window.speech.finish(2); window.speech.fail(); });
  assert.deepEqual(await listenFace(page), FACE(en, 'listen', true));
  assert.deepEqual(await speechState(page), [1, 0], 'the rest was cancelled');
  await page.click('#bar-listen');
  assert.equal((await listenFace(page)).said, en('bar.stop'), 'and it can be asked to read again');
}, { speech: [EN_VOICE] });

scene('voices that come after the page is drawn add the button in place, touching nothing else; voices that go take it away and stop the reading', async (page) => {
  assert.deepEqual(await barButtons(page), BAR, 'no voice yet, no button');
  await words(page, 'my father died');
  await page.eval((ids) => { window.mine = ids.map((id) => document.getElementById(id)); }, BAR);
  await page.eval((voices) => window.speech.arrive(voices), [EN_VOICE]);
  assert.deepEqual(await barButtons(page), [...BAR, 'bar-listen']);
  assert.equal(await page.eval((ids) => ids.map((id, i) => document.getElementById(id) === window.mine[i]).join(), BAR), BAR.map(() => 'true').join(), "the bar's buttons are the same buttons");
  assert.deepEqual(await page.eval(() => [document.activeElement.id, document.getElementById('situation').value]), ['situation', 'my father died'], 'the reader is where they were, and what they wrote is there');
  await page.eval((voices) => window.speech.arrive(voices), [EN_VOICE]); // a browser may say it again
  assert.deepEqual(await barButtons(page), [...BAR, 'bar-listen'], 'one button, not two');
  await page.click('#bar-listen');
  assert.equal((await listenFace(page)).said, en('bar.stop'));
  await page.eval((voices) => window.speech.arrive(voices), []);
  assert.deepEqual(await barButtons(page), BAR, 'the voices went, so does the button');
  assert.deepEqual(await speechState(page), [1, 0], 'and the reading stopped');
});

scene('voices that went without the page being told take the button away when it is pressed, and nothing is read', async (page) => {
  await page.eval(() => { window.speech.voices = []; }); // no "voiceschanged"
  await page.click('#bar-listen');
  assert.deepEqual(await barButtons(page), BAR, 'the button goes');
  assert.deepEqual(await readOut(page), [], 'and nothing is read');
}, { speech: [EN_VOICE] });

scene('drawing the page again (an example put in) ends the reading', async (page) => {
  await page.click('#bar-listen');
  await example(page);
  await page.until('the card', () => document.getElementById('card-h') !== null);
  assert.deepEqual(await listenFace(page), FACE(en, 'listen', false));
  assert.deepEqual(await speechState(page), [1, 0]);
}, { speech: [EN_VOICE] });

scene('a press on the voice control ends the reading, so that the microphone is not left to hear the page; a press anywhere else does not', async (page) => {
  await typing(page);
  await page.click('#bar-listen');
  await page.click('#situation');
  assert.deepEqual(await listenFace(page), FACE(en, 'stop', false), 'the reader went to the box where they write, and the reading goes on');
  await page.click('voice-input button:not([hidden])'); // "Agree", the first thing in the control
  assert.deepEqual(await listenFace(page), FACE(en, 'listen', false), 'the reading ended');
  assert.deepEqual(await speechState(page), [1, 0], 'the browser was told to stop, and nothing is left waiting');
}, { ...EXTRAS, speech: [EN_VOICE] });

scene('switching language ends the reading; the button is then as the other language has it: a voice for it, and for Hindi the review done', async (page) => {
  await page.click('#bar-listen');
  await page.choose('#lang', 'hi');
  await page.until('the page in Hindi', () => document.documentElement.lang === 'hi');
  assert.deepEqual(await speechState(page), [1, 0], 'the reading in English ended');
  if (!HINDI_REVIEWED) return assert.equal(await listenFace(page), null, 'the Hindi has not been reviewed: it is not read aloud');
  assert.deepEqual(await listenFace(page), FACE(hi, 'listen', false));
  await page.click('#bar-listen');
  assert.deepEqual((await readOut(page)).slice(FIRST.length), WORDS('hi', HI_VOICE), 'the Hindi, in the Hindi voice');
}, { speech: [EN_VOICE, HI_VOICE] });

scene('a Hindi voice alone gives no button on the English page; on the Hindi page it gives one only once the Hindi has been reviewed', async (page) => {
  assert.equal(await listenFace(page), null, 'a Hindi voice is not asked to read English');
  await page.choose('#lang', 'hi');
  await page.until('the page in Hindi', () => document.documentElement.lang === 'hi');
  assert.deepEqual(await listenFace(page), HINDI_REVIEWED ? FACE(hi, 'listen', false) : null);
}, { speech: [HI_VOICE] });

scene('an English voice alone gives no button on the Hindi page: it is not asked to read Hindi', async (page) => {
  assert.equal(await listenFace(page), null);
}, { ...where('/?lang=hi'), speech: [EN_VOICE] });

scene('on the card the bar reads the card\'s own fixed words, and for the made-up example that it is one: not what was written, not a plan, not an answer', async (page) => {
  await planFor(page);
  await askThe(page, ASK.found);
  await theAnswer(page);
  await page.fill('#question', 'SECRET-WORDS my father died');
  await page.click('#bar-listen');
  const keys = keysFor('card', { sample: true, folded: true }); // under a plan the card is folded to its line: its hint is not on the screen, so it is not read
  assert.deepEqual(await readOut(page), WORDS('en', EN_VOICE, keys));
  assert.deepEqual(await notOnScreen(page, keys.map((key) => en(key))), [], 'and each is on the screen');
}, { speech: [EN_VOICE] });

scene('on the box for the words the bar reads its heading, what not to type, the label and the hint, that the words go to an AI service and what the tick under it says: each is on the screen', async (page) => {
  await typing(page);
  await page.click('#bar-listen');
  const keys = keysFor('typing');
  assert.deepEqual(await readOut(page), WORDS('en', EN_VOICE, keys));
  assert.deepEqual(await notOnScreen(page, keys.map((key) => en(key))), []);
}, { speech: [EN_VOICE] });

// What the Listen button under an account reads (planLines in static/listen.js): its title, then each way the claim could go with its documents, by the page's own names. The scenes take it from
// the fixture of the example (engine/test_engine.py holds the engine to it), the page from what the server gave it.
const PLAN_LINES = (i, lang = 'en') => planLines(resultView(FIXTURE, lang, DOC_INFO).plans[i], i + 1, lang);
const planButtons = (page) => page.eval(() => [...document.querySelectorAll('#result [data-listen]')].map((b) => [b.id, b.dataset.listen, b.previousElementSibling?.id, b.getAttribute('aria-describedby')]));

scene('under the title of each account a Listen button reads that account: its title, its routes and its documents, in the voice on the device; the bar says Listen all the while', async (page) => {
  await planFor(page);
  assert.deepEqual(await planButtons(page), [['plan-0-listen', 'plan-0', 'plan-0', 'plan-0'], ['plan-1-listen', 'plan-1', 'plan-1', 'plan-1']], 'one right under each title, and described by it');
  for (const i of [0, 1]) assert.deepEqual(await listenFace(page, `plan-${i}-listen`), FACE(en, 'listen', false));
  await page.click('#plan-1-listen');
  assert.deepEqual(await readOut(page), LINES(PLAN_LINES(1), EN_VOICE), 'the second account, as the page names its routes and documents');
  assert.deepEqual(await listenFace(page, 'plan-1-listen'), FACE(en, 'stop', true), 'the one pressed says Stop and the reader is still on it');
  assert.deepEqual(await listenFace(page, 'plan-0-listen'), FACE(en, 'listen', false), 'the other account\'s says Listen');
  assert.deepEqual(await listenFace(page), FACE(en, 'listen', false), 'and so does the bar\'s: it is for the screen\'s words');
  await page.eval((n) => window.speech.finish(n), PLAN_LINES(1).length);
  assert.deepEqual(await listenFace(page, 'plan-1-listen'), FACE(en, 'listen', true), 'Listen again when the last line is read');
  await page.click('#plan-0-listen');
  await page.click('#plan-0-listen');
  assert.deepEqual(await listenFace(page, 'plan-0-listen'), FACE(en, 'listen', true), 'a second press stops it');
  assert.deepEqual(await speechState(page), [1, 0]);
}, { speech: [EN_VOICE] });

scene('an account is read by a voice kept on the device even when an online one comes first; with an online voice alone it has no button, and the bar\'s still reads the screen\'s own words', async (page) => {
  await planFor(page);
  await page.click('#plan-0-listen');
  assert.deepEqual(await readOut(page), LINES(PLAN_LINES(0), EN_VOICE), 'the voice on the device');
}, { speech: [ONLINE_EN_VOICE, EN_VOICE] });

scene('with an online voice alone an account has no Listen button: what comes from the reader\'s case is not for it; the bar\'s button is still there', async (page) => {
  await planFor(page);
  for (const i of [0, 1]) assert.equal(await listenFace(page, `plan-${i}-listen`), null);
  assert.deepEqual(await listenFace(page), FACE(en, 'listen', false));
  await page.click('#bar-listen');
  assert.deepEqual(await readOut(page), WORDS('en', ONLINE_EN_VOICE, keysFor('card', { sample: true, folded: true })), 'the online voice may read what the page itself says');
}, { speech: [ONLINE_EN_VOICE] });

scene('pressing the Listen of another account reads that one instead: the first reading is stopped, and its late end does not end the second', async (page) => {
  await planFor(page);
  await page.eval(() => { window.speech.hold = true; });
  await page.click('#plan-0-listen');
  await page.click('#plan-1-listen');
  assert.deepEqual(await listenFace(page, 'plan-0-listen'), FACE(en, 'listen', false));
  assert.deepEqual(await listenFace(page, 'plan-1-listen'), FACE(en, 'stop', true));
  assert.deepEqual(await readOut(page), [...LINES(PLAN_LINES(0), EN_VOICE), ...LINES(PLAN_LINES(1), EN_VOICE)], 'the first account, then the second from its start');
  assert.deepEqual(await speechState(page), [1, PLAN_LINES(1).length], 'the browser was told to stop the first, and only the second is waiting');
  await page.eval(() => window.speech.release()); // the "canceled" of the first reading arrives only now
  assert.deepEqual(await listenFace(page, 'plan-1-listen'), FACE(en, 'stop', true), 'the late word of the first does not end the second');
  await page.eval((n) => window.speech.finish(n), PLAN_LINES(1).length);
  assert.deepEqual(await listenFace(page, 'plan-1-listen'), FACE(en, 'listen', true));
}, { speech: [EN_VOICE] });

scene('the bar\'s Listen, pressed while an account is read, stops that reading and reads the screen\'s words; the same goes the other way', async (page) => {
  await planFor(page);
  await page.click('#plan-0-listen');
  await page.click('#bar-listen');
  assert.deepEqual(await listenFace(page, 'plan-0-listen'), FACE(en, 'listen', false));
  assert.deepEqual(await listenFace(page), FACE(en, 'stop', true));
  assert.deepEqual((await readOut(page)).slice(PLAN_LINES(0).length), WORDS('en', EN_VOICE, keysFor('card', { sample: true, folded: true })));
  await page.click('#plan-1-listen');
  assert.deepEqual(await listenFace(page), FACE(en, 'listen', false), 'the bar\'s reading was stopped for it');
  assert.deepEqual(await listenFace(page, 'plan-1-listen'), FACE(en, 'stop', true));
}, { speech: [EN_VOICE] });

scene('a plan that goes away (an answer it was worked out from is changed) takes the reading of its account with it', async (page) => {
  await planFor(page);
  await page.click('#plan-0-listen');
  await openAnswers(page);
  await page.click(byId('/will/yes'));
  assert.equal(await planShown(page), false);
  assert.deepEqual(await speechState(page), [1, 0], 'the reading of the old plan ended with it');
  assert.equal(await page.eval(() => document.querySelector('[data-listen^="plan-"]')), null, 'and no button of it is left');
}, { speech: [EN_VOICE] });

scene('the page drawn again in another language ends an account\'s reading', async (page) => {
  await planFor(page);
  await page.click('#plan-0-listen');
  await page.choose('#lang', 'hi');
  await page.until('the page in Hindi', () => document.documentElement.lang === 'hi');
  assert.deepEqual(await speechState(page), [1, 0]);
}, { speech: [EN_VOICE, HI_VOICE] });

scene('on the Hindi page an account\'s Listen button waits for the review of the Hindi, and then reads the account in Hindi', async (page) => {
  await planFor(page);
  assert.deepEqual(await listenFace(page, 'plan-0-listen'), HINDI_REVIEWED ? FACE(hi, 'listen', false) : null);
  if (!HINDI_REVIEWED) return;
  await page.click('#plan-0-listen');
  assert.deepEqual(await readOut(page), LINES(PLAN_LINES(0, 'hi'), HI_VOICE));
}, { ...where('/?lang=hi'), speech: [HI_VOICE] });

scene('a browser with no speech at all is let be: no button, no complaint, the bar as it was', async (page) => {
  assert.deepEqual(await barButtons(page), BAR);
  await planFor(page);
  assert.equal(await planShown(page), true);
}, { speech: null });

scene('at 320 px the bar holds with the Listen button, in each of its two faces', async (page) => {
  await page.setViewport(320, 640, true);
  const fits = () => page.eval(() => ({ wide: document.documentElement.scrollWidth <= document.documentElement.clientWidth, size: (({ width, height }) => [width, height])(document.getElementById('bar-listen').getBoundingClientRect()) }));
  const listening = await fits();
  assert.equal(listening.wide, true, 'the page is no wider than the screen');
  assert.ok(listening.size.every((n) => n >= 44), `a target of 44 px or more (${listening.size})`);
  await page.click('#bar-listen');
  assert.deepEqual((await fits()).wide, true, 'and no wider with Stop');
}, { speech: [EN_VOICE] });

// The bar at its narrowest: 320 px wide (the narrowest screen), 360 px (the commonest) and 430 px (the widest phones), with the steps as targets of 44 px, and with Listen when the browser has a voice.
// It is one row in each: Help and Listen put their drawing over their words under 33 rem (static/style.css), and each step puts its word under its circle, so they share a row of 80 px or less.
// A jump to a step leaves its heading clear of the bar (the page tells the style sheet how tall it is: static/app.js, keepClearOfBar).
for (const width of [320, 360, 430]) {
  for (const lang of ['en', 'hi']) {
    for (const speech of [null, [lang === 'en' ? EN_VOICE : HI_VOICE]]) {
      scene(`at ${width} px the bar is one slim row with the steps in it, and a jump to a step leaves its heading clear of the bar (${lang}, ${speech ? 'with a voice' : 'no voice'})`, async (page) => {
        await page.setViewport(width, 640, true);
        await planFor(page);
        // A row is where the middles are: the steps are centred against the taller Help and Listen buttons beside them, so their tops differ from theirs.
        const laid = await page.eval(() => [...document.querySelectorAll('#bar > button, #steps > li')].map((el) => { const r = el.getBoundingClientRect(); return [el.id || el.tagName, Math.round(r.left), Math.round(r.width), Math.round(r.top + r.height / 2)]; }));
        const listens = speech !== null && (lang === 'en' || HINDI_REVIEWED); // a Hindi page is read aloud only once its lines are reviewed (static/strings.js): until then it has no Listen
        assert.deepEqual(laid.map((box) => box[0]), [...BAR, ...(listens ? ['bar-listen'] : []), 'LI', 'LI', 'LI'], `Help, Listen when there is a voice to read the page, and the three steps, in that order: ${JSON.stringify(laid)}`);
        const middles = laid.map((box) => box[3]);
        assert.ok(Math.max(...middles) - Math.min(...middles) <= 4, `all of them are on one row: ${JSON.stringify(laid)}`);
        const height = await page.eval(() => Math.round(document.getElementById('bar').getBoundingClientRect().height));
        assert.ok(height <= 80, `a slim bar, not two rows (${height} px)`);
        for (const i of [2, 1]) {
          await page.click(`#steps > li:nth-child(${i + 1}) > button`);
          const gap = await page.eval((id) => Math.round(document.getElementById(id).getBoundingClientRect().top - document.getElementById('bar').getBoundingClientRect().bottom), STEP_HEADS[i]);
          assert.ok(gap >= 0, `the heading "${STEP_HEADS[i]}" starts ${-gap} px under the bar`);
        }
        assert.equal(await page.eval(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth), true, 'the page is no wider than the screen');
      }, { ...where(`/?lang=${lang}`), speech });
    }
  }
}

// ---- picture questions (for readers who read little): the details card asked one question at a time, each with a picture, the question in its own words and "Not sure".
// They fill in the same details card, which the reader still checks before any plan; they work with no model on the server and send nothing. The screens and their order are
// static/flow.js (its own tests: web_tests/flow.test.mjs); what is drawn is static/flow-view.js, which the page loads only when the reader asks for the questions.
const flowAt = (page) => page.eval(() => document.getElementById('flow')?.dataset.screen ?? null);
// The answers on the screen as a reader meets them: id, words, and whether it is marked as the answer given (null: nothing is marked).
const choicesOf = (page) => page.eval(() => [...document.querySelectorAll('#flow .choices button')].map((b) => [b.id, b.textContent.trim(), b.getAttribute('aria-pressed')]));
const marks = async (page) => (await choicesOf(page)).map(([, , marked]) => marked);
const progressOf = (page) => page.eval(() => document.getElementById('flow-progress')?.textContent ?? null);
const movedFrom = (page, was) => page.until(`the question after ${was}`, (from) => (document.getElementById('flow')?.dataset.screen ?? null) !== from, was);
const startPictures = async (page) => {
  await page.click('#pictures');
  await page.until('the first picture question', () => document.getElementById('flow') !== null);
};
// A press, and the wait until the page is on another question (or on the card, after the last).
const pressAnswer = async (page, id) => {
  const was = await flowAt(page);
  await page.click(id);
  await movedFrom(page, was);
};
// What a reader gives on a screen, in the form the screen takes it (static/flow.js, `answer`): a press on an answer, the two boxes and "Next", or the ticks and "Next".
async function give(page, screen, given) {
  if (screen.kind === 'another') return page.click(`#flow-opt-${given ? 'yes' : 'no'}`);
  if (screen.kind === 'balance') {
    await page.fill(byId(`${screen.id}/low`), given.low);
    await page.fill(byId(`${screen.id}/high`), given.high);
    return page.click('#flow-next');
  }
  if (screen.field.control === 'check') {
    for (const option of given) await page.click(`#flow-opt-${option}`);
    return page.click('#flow-next');
  }
  return page.click(given === '' || given === 'unknown' ? '#flow-unsure' : `#flow-opt-${given}`);
}
// Answers every question as `want` (the card's values) has it, stopping at the question `until` (or when the questions end in the card). Gives the values the answers make
// by flow.js, which is how the walk knows what the page should ask next: a question that is not the one it works out fails the scene. `each` is run on every screen first. `gives` is a way of its own
// to answer a question (by its id: a function of the page, the screen and what `want` says), for an answer that is pressed where `want` holds the figures the press puts.
async function walkThrough(page, want, { until = null, each = null, gives = {} } = {}) {
  let values = blankValues();
  for (;;) {
    const at = await flowAt(page);
    if (at === null || at === until) return values;
    const screen = screens(values).find((s) => s.id === at);
    assert.ok(screen, `the page asks ${at}, which is not among the questions for the answers given so far`);
    if (each) await each(at, screen);
    const given = answerFrom(want, screen);
    await (gives[at] ?? give)(page, screen, given);
    values = answer(values, screen, given);
    await movedFrom(page, at);
  }
}
// The case with the answers the engine needs for one SBI savings account, and the rest as a new card has it.
const smallCase = () => {
  const want = blankValues();
  Object.assign(want, { claimant_role: 'legal_heir', will: 'no', dispute: 'no', restraining_order: 'no' });
  Object.assign(want.accounts[0], { bank: 'sbi', kind: 'savings', holders: 'single', nominee: 'no' });
  return want;
};

// ---- motion that answers a tap (static/flow.css): the next picture question slides in over a moment when an answer is pressed. Only a move forward from one question to the next is the answer to a tap: the
// first question, a question reached by Back and a question drawn again for a new language are just there, and so is the card at the end. A reader who asked for less motion has none of it.
const slideOf = (page) => page.eval(() => {
  const style = getComputedStyle(document.getElementById('flow'));
  return { name: style.animationName, ms: Math.round(parseFloat(style.animationDuration) * (style.animationDuration.endsWith('ms') ? 1 : 1000)) };
});
const hasKeyframes = (page, name) => page.eval((n) => [...document.styleSheets].some((sheet) => {
  try { return [...sheet.cssRules].some((rule) => rule.type === CSSRule.KEYFRAMES_RULE && rule.name === n); } catch { return false; }
}), name);

scene('the next question slides in over a moment when an answer is pressed; the first question, a question reached by Back and one drawn again in another language do not slide', async (page) => {
  await startPictures(page);
  assert.equal((await slideOf(page)).name, 'none', 'the first question is just there');
  await pressAnswer(page, '#flow-opt-sbi');
  const slid = await slideOf(page);
  assert.equal(slid.name, 'flow-slide', 'the next question slides in');
  assert.ok(slid.ms >= 150 && slid.ms <= 200, `in 150 to 200 ms (it is ${slid.ms} ms)`);
  assert.equal(await hasKeyframes(page, 'flow-slide'), true, 'and the slide is defined, so something moves');
  await pressAnswer(page, '#flow-back');
  assert.equal((await slideOf(page)).name, 'none', 'Back shows the question that was left, without a slide');
  await pressAnswer(page, '#flow-opt-sbi');
  assert.equal((await slideOf(page)).name, 'flow-slide', 'forward again slides again');
  await page.choose('#lang', 'hi');
  await page.until('the page in Hindi', () => document.documentElement.lang === 'hi');
  assert.equal((await slideOf(page)).name, 'none', 'the same question drawn again in another language does not slide');
});

scene('every question after the first slides in, whatever it asks: a choice, a list to tick, the amount and "another account"; the card at the end is not a question and does not', async (page) => {
  await startPictures(page);
  const seen = [];
  await walkThrough(page, smallCase(), { each: async (at, screen) => { seen.push({ at, kind: screen.kind === 'field' ? screen.field.control : screen.kind, slide: (await slideOf(page)).name }); } });
  assert.deepEqual([...new Set(seen.map((s) => s.kind))].sort(), ['another', 'balance', 'check', 'radio', 'select'], 'the walk went through every kind of question');
  assert.deepEqual(seen.map((s) => s.slide), seen.map((_, i) => (i === 0 ? 'none' : 'flow-slide')), `the first question does not slide and each after it does (${JSON.stringify(seen)})`);
  assert.equal(await page.eval(() => [document.getElementById('flow'), document.querySelector('form#card') !== null]).then(([flow, card]) => flow === null && card), true, 'the walk ended on the card');
});

scene('a reader who asked for less motion sees the next question at once, with no slide', async (page) => {
  await page.media({ 'prefers-reduced-motion': 'reduce' });
  await startPictures(page);
  await pressAnswer(page, '#flow-opt-sbi');
  assert.equal((await slideOf(page)).name, 'none', 'nothing slides');
  await page.media({ 'prefers-reduced-motion': 'no-preference' });
  await pressAnswer(page, '#flow-opt-savings');
  assert.equal((await slideOf(page)).name, 'flow-slide', 'and the slide is back for a reader who did not ask');
});

for (const [what, url] of [['a model reads the words', PAGE_URL], ['no model on the server', BARE_URL]]) {
  scene(`"Answer the questions" is the big button of the first screen, the first button after the two language tiles; it opens the first question and sends nothing (${what})`, async (page) => {
    assert.ok(has(await page.ax(), 'button', en('flow.start')), 'a button, with its words');
    assert.equal(await page.eval(() => document.querySelector('main button:not(#tiles button)').id), 'pictures', 'before the other buttons');
    assert.equal(await flowAt(page), null, 'no question until it is pressed');

    await startPictures(page);
    assert.equal(await flowAt(page), '/accounts/0/bank', 'the bank is asked first');
    assert.equal(await focused(page), 'flow-h', 'the reader is on the question');
    assert.equal(await page.eval(() => ['tiles', 'words', 'more', 'situation', 'read', 'sample', 'pictures', 'question', 'ask-send'].filter((id) => document.getElementById(id) !== null).join()), '', 'the page is the question, and nothing else of the page');
    assert.equal(await page.eval(() => document.querySelector('form#card')), null, 'no card yet');
    assert.deepEqual(posted(page), [], 'nothing was sent');
  }, { url });
}

scene('a picture question is one screen: how far the reader is, which account, the question in its own words with a picture, each answer with a picture and its words, and "Not sure"', async (page) => {
  await startPictures(page);
  assert.ok((await page.ax()).some((n) => n.role === 'heading' && n.name === en('q.bank') && n.props.level === 2), 'the question is the heading');
  assert.equal(await progressOf(page), en('flow.progress', { n: 1, total: 11 }), 'says how far the reader is');
  assert.equal(await page.eval(() => document.getElementById('flow-account')?.textContent), en('card.account', { n: 1 }), 'and which account the question is about');
  assert.deepEqual(await choicesOf(page), [['flow-opt-sbi', en('opt.sbi'), null], ['flow-opt-hdfc', en('opt.hdfc'), null], ['flow-opt-icici', en('opt.icici'), null], ['flow-unsure', en('opt.unknown'), null]]);
  assert.equal(await page.eval(() => document.getElementById('flow-back')), null, 'there is nothing to go back to');
  // A picture is for the eye: hidden from a screen reader, which has the words. A drawing first in each answer; the question's own is a picture made for the page (its scene says more).
  const pictures = await page.eval(() => [...document.querySelectorAll('#flow svg')].map((s) => [s.getAttribute('aria-hidden'), s.textContent, s.querySelector('title') === null, s.closest('button') === null || s.closest('button').firstElementChild === s]));
  assert.deepEqual(pictures, Array(4).fill(['true', '', true, true]));
  assert.equal(await page.eval(() => document.querySelectorAll('#flow .flow-ask img[alt=""]').length), 1, 'one picture made for the page, for the eye only, above the question');
});

// ---- the pictures made for the page (static/art-*.webp, 5 Dec 2026): four objects with no words in them. The bank, the kind of account and who is claiming each show one above the question, in place of the small
// drawing, and the card shows one while it is open. A picture is asked for when the screen that shows it is drawn and the next screen's while this one is read, so none is waited for and a visit that does not
// ask for the questions fetches none. The small drawing stays for the questions that have no picture of their own, and for a picture that does not come.
const ART_FILES = ['/static/art-building.webp', '/static/art-docs.webp', '/static/art-family.webp', '/static/art-passbook.webp'];
const artsFetched = (page) => [...new Set(page.requests().map((r) => new URL(r.url).pathname).filter((p) => p.endsWith('.webp')))].sort();
const artOnItsWay = (page, file) => waitFor(() => artsFetched(page).includes(`/static/${file}`), `/static/${file} to be asked for`);
// What stands at the head of the question on the screen: the picture (its address and alternative text) or the drawing.
const artOnScreen = (page) => page.eval(() => {
  const ask = document.querySelector('#flow .flow-ask');
  const img = ask.querySelector('img');
  return { src: img && new URL(img.src).pathname, alt: img && img.getAttribute('alt'), drawings: ask.querySelectorAll('svg').length, first: ask.firstElementChild.tagName.toLowerCase() };
});
const artIn = (page, selector) => page.until('the picture is in', (s) => { const i = document.querySelector(s); return i !== null && i.complete && i.naturalWidth > 0; }, selector);

scene('the bank and the kind of account each show a picture made for the page above the question, in place of the small drawing; a question with none of its own keeps its drawing', async (page) => {
  await startPictures(page);
  await artIn(page, '#flow .flow-ask img');
  assert.deepEqual(await artOnScreen(page), { src: '/static/art-building.webp', alt: '', drawings: 0, first: 'img' }, 'the bank question shows the building');
  assert.deepEqual((await page.ax()).filter((n) => n.role === 'image' || n.role === 'img').map((n) => n.name), ['Questions', 'Check', 'Plan'], 'a screen reader has the words, not the picture: the only images it is given are the bar\'s three step marks');
  await pressAnswer(page, '#flow-opt-sbi');
  await artIn(page, '#flow .flow-ask img');
  assert.deepEqual(await artOnScreen(page), { src: '/static/art-passbook.webp', alt: '', drawings: 0, first: 'img' }, 'the kind of account shows the passbook');
  await pressAnswer(page, '#flow-opt-savings');
  assert.deepEqual(await artOnScreen(page), { src: null, alt: null, drawings: 1, first: 'svg' }, 'who holds the account has no picture of its own, so it has its drawing');
  assert.equal(await page.eval(() => document.querySelectorAll('#flow .choices img').length), 0, 'and no answer has a picture made for the page: they keep their drawings');
});

scene('who is claiming shows a family above the question, and the question after it is back to its drawing', async (page) => {
  await startPictures(page);
  await walkThrough(page, smallCase(), { until: '/claimant_role' });
  await artIn(page, '#flow .flow-ask img');
  assert.deepEqual(await artOnScreen(page), { src: '/static/art-family.webp', alt: '', drawings: 0, first: 'img' });
  await pressAnswer(page, '#flow-opt-legal_heir');
  assert.deepEqual(await artOnScreen(page), { src: null, alt: null, drawings: 1, first: 'svg' });
});

scene('no picture made for the page is asked for until the questions are; then the next one while this one is read, the card\'s while the last question is, and none twice', async (page) => {
  assert.deepEqual(artsFetched(page), [], 'a visit that does not ask for the questions fetches none');
  await startPictures(page);
  await artOnItsWay(page, 'art-passbook.webp');
  assert.deepEqual(artsFetched(page), ['/static/art-building.webp', '/static/art-passbook.webp'], 'the question on the screen and the one after');
  const last = screens(smallCase()).at(-1).id;
  await walkThrough(page, smallCase(), {
    until: last,
    each: async (at) => {
      if (at !== '/accounts/0/another') return;
      await artOnItsWay(page, 'art-family.webp');
      assert.ok(!artsFetched(page).includes('/static/art-docs.webp'), 'the card\'s picture is not asked for before the last question');
    },
  });
  await artOnItsWay(page, 'art-docs.webp');
  await page.click('#flow-next');
  await theCard(page);
  await artIn(page, '#answers img');
  assert.deepEqual(artsFetched(page), ART_FILES, 'the four, and no other');
  const answered = page.responses().filter((r) => r.url.endsWith('.webp'));
  assert.deepEqual(answered.map((r) => new URL(r.url).pathname).sort(), ART_FILES, 'each came over the network once');
  assert.ok(answered.every((r) => r.status === 200 && r.encoding === undefined), 'whole, and not packed again');
});

scene('a picture that does not come is replaced by the question\'s small drawing, and the question is answered all the same', async (page) => {
  await startPictures(page);
  await artIn(page, '#flow .flow-ask img');
  await page.eval(() => document.querySelector('#flow .flow-ask img').dispatchEvent(new Event('error')));
  assert.deepEqual(await artOnScreen(page), { src: null, alt: null, drawings: 1, first: 'svg' });
  assert.equal(await page.eval(() => document.querySelector('#flow .flow-ask').classList.contains('has-art')), false, 'and the row is laid out as a question with a drawing is');
  await pressAnswer(page, '#flow-opt-sbi');
  assert.equal(await flowAt(page), '/accounts/0/kind');
});

scene('the card shows the docs picture while it is open, from the example as from the questions, and a plan folds the card and the picture with it', async (page) => {
  await example(page);
  await theCard(page);
  await artIn(page, '#answers img');
  const look = () => page.eval(() => {
    const i = document.querySelector('#answers img');
    return { src: new URL(i.src).pathname, alt: i.getAttribute('alt'), lazy: i.getAttribute('loading'), shown: i.checkVisibility(), after: i.previousElementSibling.tagName.toLowerCase() };
  });
  assert.deepEqual(await look(), { src: '/static/art-docs.webp', alt: '', lazy: 'lazy', shown: true, after: 'summary' });
  await page.click('#submit');
  await page.until('the plan', () => document.querySelector('#result') !== null);
  assert.equal((await look()).shown, false, 'the folded card holds no picture on the screen');
});

for (const [what, url] of [['English', PAGE_URL], ['Hindi', new URL('/?lang=hi', PAGE_URL).href]]) {
  scene(`in ${what}, a picture made for the page is one height, and the first answer is still on the first screen of a 360 by 640 phone, and the widest picture fits 320 px`, async (page) => {
    await page.setViewport(360, 640, true);
    await startPictures(page);
    await artIn(page, '#flow .flow-ask img');
    const at = await page.eval(() => {
      const img = document.querySelector('#flow .flow-ask img').getBoundingClientRect();
      const first = document.querySelector('#flow .choices button').getBoundingClientRect();
      const root = document.documentElement;
      return { height: Math.round(img.height), first: Math.ceil(first.bottom), screen: innerHeight, sideways: root.scrollWidth > root.clientWidth };
    });
    assert.equal(at.height, 128, 'eight rem of 16 px');
    assert.ok(at.first <= at.screen, `the first answer ends ${at.first} px down a screen ${at.screen} px high`);
    assert.equal(at.sideways, false);
    await walkThrough(page, smallCase(), { until: '/claimant_role' });
    await artIn(page, '#flow .flow-ask img');
    assert.deepEqual(await faults(page), []);
    assert.deepEqual(await reflow(page), [], 'the family, the widest, goes down at 320 px, not sideways');
  }, { url });
}

scene('pressing an answer records it and moves on, the reader on the new question; Back shows the answer that was given, and another press changes it', async (page) => {
  await startPictures(page);
  await pressAnswer(page, '#flow-opt-hdfc');
  assert.equal(await flowAt(page), '/accounts/0/kind');
  assert.equal(await focused(page), 'flow-h', 'the reader is on the new question');
  assert.equal(await progressOf(page), en('flow.progress', { n: 2, total: 11 }));
  assert.deepEqual(await choicesOf(page), [['flow-opt-savings', en('opt.savings'), null], ['flow-opt-term_deposit', en('opt.term_deposit'), null], ['flow-opt-recurring_deposit', en('opt.recurring_deposit'), null], ['flow-unsure', en('opt.unknown'), null]]);

  await pressAnswer(page, '#flow-back');
  assert.equal(await flowAt(page), '/accounts/0/bank');
  assert.equal(await focused(page), 'flow-h');
  assert.deepEqual(await marks(page), ['false', 'true', 'false', 'false'], 'HDFC is marked as the answer given');
  await pressAnswer(page, '#flow-opt-icici');
  await pressAnswer(page, '#flow-back');
  assert.deepEqual(await marks(page), ['false', 'false', 'true', 'false'], 'and the change is what is kept');
  await pressAnswer(page, '#flow-unsure');
  await pressAnswer(page, '#flow-back');
  assert.deepEqual(await marks(page), ['false', 'false', 'false', 'true'], '"Not sure" is an answer too');
  assert.deepEqual(posted(page), []);
});

scene('a joint account brings the two questions about it right after the one that calls for them; going back and answering differently takes them out again', async (page) => {
  await startPictures(page);
  const want = blankValues();
  Object.assign(want.accounts[0], { bank: 'sbi', kind: 'savings', holders: 'joint' });
  await walkThrough(page, want, { until: '/accounts/0/nominee' });
  assert.equal(await progressOf(page), en('flow.progress', { n: 4, total: 11 }), 'two more questions about a joint account, and none about a will or a dispute, which nothing in its plan uses: the total is the one for one name');
  await pressAnswer(page, '#flow-opt-no');
  assert.equal(await flowAt(page), '/accounts/0/survivorship');
  await pressAnswer(page, '#flow-opt-yes');
  assert.equal(await flowAt(page), '/accounts/0/other_holder_alive');
  // On to the questions about the claim: who is claiming and a court order come next, and a will and a dispute are not asked of a joint account.
  const onward = [];
  for (const id of ['#flow-opt-yes', '#flow-unsure', '#flow-opt-no', '#flow-unsure']) { await pressAnswer(page, id); onward.push(await flowAt(page)); }
  assert.deepEqual(onward, ['/accounts/0/balance', '/accounts/0/another', '/claimant_role', '/restraining_order']);
  for (let i = 0; i < 4; i++) await pressAnswer(page, '#flow-back');
  assert.equal(await flowAt(page), '/accounts/0/other_holder_alive');
  for (let i = 0; i < 3; i++) await pressAnswer(page, '#flow-back');
  assert.equal(await flowAt(page), '/accounts/0/holders');
  await pressAnswer(page, '#flow-opt-single');
  assert.equal(await flowAt(page), '/accounts/0/nominee');
  assert.equal(await progressOf(page), en('flow.progress', { n: 4, total: 11 }), 'the two questions are gone, and the will and the dispute are asked again');
  await pressAnswer(page, '#flow-opt-no');
  assert.equal(await flowAt(page), '/accounts/0/balance', 'nothing about survivorship is asked of a single account');
});

scene('the two questions only the bank can settle, the nominee and the survivor clause of a joint account, say "Ask the bank branch." under the question, and Listen reads it right after the question; no other question says it', async (page) => {
  await startPictures(page);
  const hint = () => page.eval(() => document.getElementById('flow-branch')?.textContent.trim() ?? null);
  const want = blankValues();
  Object.assign(want.accounts[0], { bank: 'sbi', kind: 'savings', holders: 'joint' });
  const seen = {};
  await walkThrough(page, want, { until: '/accounts/0/nominee', each: async (at) => { seen[at] = await hint(); } });
  assert.deepEqual(seen, { '/accounts/0/bank': null, '/accounts/0/kind': null, '/accounts/0/holders': null }, 'what the family can tell from the papers at home is not sent to the branch');
  assert.equal(await hint(), en('open.ask'), 'only the bank holds the register of nominees');
  assert.equal(await page.eval(() => document.getElementById('flow-branch').previousElementSibling.className), 'flow-ask', 'it stands under the question');
  assert.equal(await page.eval(() => document.getElementById('flow-branch').nextElementSibling.className), 'choices', 'and above the answers');
  const answers = (await choicesOf(page)).map(([, words]) => words);
  await page.click('#bar-listen');
  assert.deepEqual(await readOut(page), LINES([en('card.account', { n: 1 }), en('q.nominee'), en('open.ask'), ...answers], EN_VOICE), 'read right after the question, before the answers');
  await pressAnswer(page, '#flow-opt-no');
  assert.equal(await flowAt(page), '/accounts/0/survivorship');
  assert.equal(await hint(), en('open.ask'), 'only the bank has the record of a survivor clause');
  await pressAnswer(page, '#flow-opt-yes');
  assert.equal(await flowAt(page), '/accounts/0/other_holder_alive');
  assert.equal(await hint(), null, 'whether the other holder is alive is for the family to say');
}, { speech: [EN_VOICE] });

scene('on the Hindi page the nominee question says it in Hindi, in the same words as the plan', async (page) => {
  await startPictures(page);
  const want = blankValues();
  Object.assign(want.accounts[0], { bank: 'sbi', kind: 'savings', holders: 'single' });
  await walkThrough(page, want, { until: '/accounts/0/nominee' });
  assert.equal(await page.eval(() => document.getElementById('flow-branch')?.textContent.trim() ?? null), hi('open.ask'));
}, where('/?lang=hi'));

scene('the amount is asked in the card\'s own two boxes; an amount that is wrong is said in the card\'s own words and the reader stays; what was typed is there on the way back', async (page) => {
  await startPictures(page);
  await walkThrough(page, smallCase(), { until: '/accounts/0/balance' });
  const [low, high] = ['low', 'high'].map((end) => `/accounts/0/balance/${end}`);
  const boxes = () => page.eval((ids) => ids.map((id) => document.getElementById(id).value), [low, high]);
  const tree = await page.ax();
  assert.ok(tree.some((n) => n.role === 'heading' && n.name === en('card.balance') && n.props.level === 2), 'the question is the heading');
  for (const key of ['card.balance.from', 'card.balance.to']) assert.ok(has(tree, 'textbox', en(key)), `a box named ${key}`);
  assert.ok(squash(await page.eval(() => document.getElementById('flow').innerText)).includes(squash(en('card.balance.hint'))), 'says what to do when the amount is not known');
  const limit = `₹15 ${en('amount.lakh')}`;
  assert.deepEqual(await choicesOf(page), [['flow-opt-less', en('amount.less', { limit }), null], ['flow-opt-more', en('amount.more', { limit }), null], ['flow-unsure', en('opt.unknown'), null]], 'the limit of the bank, and "Not sure"');

  await page.fill(byId(low), 'lots');
  await page.click('#flow-next');
  assert.equal(await page.eval(() => document.getElementById('flow-error').textContent), en('amount.number'), 'the card\'s own words for an amount that is not a number');
  assert.equal(await flowAt(page), '/accounts/0/balance', 'the reader stays');
  assert.equal(await focused(page), low, 'on the box that is wrong');
  await page.fill(byId(low), '500');
  await page.fill(byId(high), '100');
  await page.click('#flow-next');
  assert.equal(await page.eval(() => document.getElementById('flow-error').textContent), en('amount.order'));
  assert.equal(await focused(page), high);
  await page.fill(byId(high), '1,50,000');
  await pressAnswer(page, '#flow-next');
  assert.equal(await flowAt(page), '/accounts/0/another');
  await pressAnswer(page, '#flow-back');
  assert.deepEqual(await boxes(), ['500', '1,50,000'], 'what was typed is there on the way back');
  assert.equal(await page.eval(() => document.getElementById('flow-error').textContent), '', 'and no complaint');
  await pressAnswer(page, '#flow-unsure');
  await pressAnswer(page, '#flow-back');
  assert.deepEqual(await boxes(), ['', ''], '"Not sure" leaves both empty');
});

// ---- an amount said back under its box as it is typed (static/card.js, echoRupees): Indian grouping, and lakh or crore when the amount is a whole number of them.
const echoesOf = (page, ids) => page.eval((list) => list.map((id) => document.getElementById(`${id}/echo`)?.textContent ?? null), ids);
const describedBy = (page, id) => page.eval((i) => document.getElementById(i).getAttribute('aria-describedby').split(' '), id);

scene('an amount typed in the picture questions is said back under its box as it is typed, and is there on the way back', async (page) => {
  await startPictures(page);
  await walkThrough(page, smallCase(), { until: '/accounts/0/balance' });
  const ids = ['low', 'high'].map((end) => `/accounts/0/balance/${end}`);
  assert.deepEqual(await echoesOf(page, ids), ['', ''], 'a line under each box, empty until something is typed');
  for (const id of ids) assert.ok((await describedBy(page, id)).includes(`${id}/echo`), `${id} names its line`);
  await page.fill(byId(ids[0]), '1500000');
  await page.fill(byId(ids[1]), '2,00,00,000');
  assert.deepEqual(await echoesOf(page, ids), [`₹15,00,000 = 15 ${en('amount.lakh')}`, `₹2,00,00,000 = 2 ${en('amount.crore')}`], 'the amount in lakh and in crore');
  await page.fill(byId(ids[0]), '85000');
  assert.equal((await echoesOf(page, ids))[0], '₹85,000', 'the rupees only, when it is not a whole number of lakh');
  await page.fill(byId(ids[0]), 'lots');
  assert.equal((await echoesOf(page, ids))[0], '', 'nothing for what the card would refuse');
  await page.fill(byId(ids[0]), '1500000');
  await pressAnswer(page, '#flow-next');
  await pressAnswer(page, '#flow-back');
  assert.deepEqual(await echoesOf(page, ids), [`₹15,00,000 = 15 ${en('amount.lakh')}`, `₹2,00,00,000 = 2 ${en('amount.crore')}`], 'what was typed is said back again on the way back');
});

scene('in Hindi an amount is said back with the Hindi words for lakh and crore', async (page) => {
  await startPictures(page);
  await walkThrough(page, smallCase(), { until: '/accounts/0/balance' });
  const ids = ['low', 'high'].map((end) => `/accounts/0/balance/${end}`);
  await page.fill(byId(ids[0]), '1500000');
  await page.fill(byId(ids[1]), '20000000');
  assert.deepEqual(await echoesOf(page, ids), [`₹15,00,000 = 15 ${hi('amount.lakh')}`, `₹2,00,00,000 = 2 ${hi('amount.crore')}`]);
}, where('/?lang=hi'));

scene('the details card says an amount back under its box too, as it is typed', async (page) => {
  await exampleCard(page);
  const ids = ['low', 'high'].map((end) => `/accounts/0/balance/${end}`);
  assert.deepEqual(await echoesOf(page, ids), ['', ''], 'the example gives no amount (zero and no ceiling show as empty boxes), so nothing is said');
  for (const id of ids) assert.ok((await describedBy(page, id)).includes(`${id}/echo`), `${id} names its line`);
  await page.fill(byId(ids[0]), '2000000');
  assert.equal((await echoesOf(page, ids))[0], `₹20,00,000 = 20 ${en('amount.lakh')}`);
  await page.fill(byId(ids[0]), '');
  assert.equal((await echoesOf(page, ids))[0], '', 'a box emptied says nothing');
});

// ---- the amount asked as a limit (static/card.js: LIMITS and sides; static/flow-view.js; 5 Dec 2026): each bank draws a limit, so the page first asks whether the account holds less than it or more, with "Not sure" as
// before, and the exact amount is for the card's own two boxes, in a group of its own under the answers. An answer puts a figure a rupee short of the limit in the boxes (exactly the limit is for the boxes).
const BALANCE = '/accounts/0/balance';
const LIMIT_OF = { sbi: (say) => `₹15 ${say('amount.lakh')}`, hdfc: (say) => `₹15 ${say('amount.lakh')}`, icici: (say) => `₹2 ${say('amount.crore')}` };
const LIMIT_N = { sbi: 1500000, hdfc: 1500000, icici: 20000000 };
const amountBoxes = (page) => page.eval(() => ['low', 'high'].map((end) => document.getElementById(`/accounts/0/balance/${end}`).value));
// The first account is at `bank` ('' = not known); the page is on its amount.
async function amountAt(page, bank) {
  await startPictures(page);
  const want = smallCase();
  want.accounts[0].bank = bank;
  await walkThrough(page, want, { until: BALANCE });
}
// Where the group of the exact amount stands on the screen: its heading, its boxes, whether the line for what is wrong is in it, and whether it is under the answers and above Back and Next.
const exactAmountGroup = (page) => page.eval(() => {
  const g = document.querySelector('#flow fieldset');
  const after = (a, b) => Boolean(a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING);
  return g && { heading: g.querySelector('legend').textContent, boxes: [...g.querySelectorAll('input')].map((i) => i.id), error: g.contains(document.getElementById('flow-error')),
    under: after(document.querySelector('#flow .choices'), g), above: after(g, document.querySelector('#flow .actions')) };
});

for (const bank of ['sbi', 'hdfc', 'icici']) {
  scene(`the amount at ${bank} is asked as less than or more than the bank's limit, with "Not sure", and the exact amount is a group of its own under them; each answer puts a figure a rupee short of the limit in the boxes`, async (page) => {
    await amountAt(page, bank);
    const limit = LIMIT_OF[bank](en);
    assert.deepEqual(await choicesOf(page), [['flow-opt-less', en('amount.less', { limit }), null], ['flow-opt-more', en('amount.more', { limit }), null], ['flow-unsure', en('opt.unknown'), null]]);
    assert.deepEqual(await exactAmountGroup(page), { heading: en('amount.know'), boxes: [`${BALANCE}/low`, `${BALANCE}/high`], error: true, under: true, above: true });
    assert.ok(has(await page.ax(), 'group', en('amount.know')), 'a screen reader hears the group by its heading');
    await pressAnswer(page, '#flow-opt-less');
    await pressAnswer(page, '#flow-back');
    assert.deepEqual([await marks(page), await amountBoxes(page)], [['true', 'false', 'false'], ['', String(LIMIT_N[bank] - 1)]], 'less than: a ceiling a rupee under the limit, and the answer is marked');
    await pressAnswer(page, '#flow-opt-more');
    await pressAnswer(page, '#flow-back');
    assert.deepEqual([await marks(page), await amountBoxes(page)], [['false', 'true', 'false'], [String(LIMIT_N[bank] + 1), '']], 'more than: a floor a rupee over it, and the answer is marked');
  });
}

scene('"Not sure" and an amount typed in the boxes stay as they are on the way back; an amount that is exactly the limit is neither answer', async (page) => {
  await amountAt(page, 'sbi');
  await pressAnswer(page, '#flow-unsure');
  await pressAnswer(page, '#flow-back');
  assert.deepEqual([await marks(page), await amountBoxes(page)], [['false', 'false', 'true'], ['', '']], '"Not sure" is marked and leaves both boxes empty');
  await page.fill(byId(`${BALANCE}/low`), '15,00,000');
  await page.fill(byId(`${BALANCE}/high`), '15,00,000');
  await pressAnswer(page, '#flow-next');
  await pressAnswer(page, '#flow-back');
  assert.deepEqual([await marks(page), await amountBoxes(page)], [['false', 'false', 'false'], ['15,00,000', '15,00,000']], 'exactly the limit, as it was written, and none of the answers marked');
});

for (const [pressed, boxes] of [['less', ['', '1499999']], ['more', ['1500001', '']]]) {
  scene(`after "${pressed === 'less' ? 'Less' : 'More'} than" the limit the card at the end holds that figure in its two boxes`, async (page) => {
    await startPictures(page);
    const want = smallCase();
    Object.assign(want.accounts[0], { low: boxes[0], high: boxes[1] });
    await walkThrough(page, want, { gives: { [BALANCE]: (p) => p.click(`#flow-opt-${pressed}`) } });
    await theCard(page);
    assert.deepEqual(await amountBoxes(page), boxes);
  });
}

scene('when the bank is not known there is no limit to ask about: "Not sure" and the exact amount are what the amount question has', async (page) => {
  await amountAt(page, '');
  assert.deepEqual(await choicesOf(page), [['flow-unsure', en('opt.unknown'), null]]);
  assert.equal((await exactAmountGroup(page)).heading, en('amount.know'), 'the exact amount is still a group of its own');
});

scene('on the Hindi page the amount question asks about the limit in Hindi, with the units in Hindi', async (page) => {
  await amountAt(page, 'icici');
  const limit = LIMIT_OF.icici(hi);
  assert.deepEqual(await choicesOf(page), [['flow-opt-less', hi('amount.less', { limit }), null], ['flow-opt-more', hi('amount.more', { limit }), null], ['flow-unsure', hi('opt.unknown'), null]]);
  assert.ok(has(await page.ax(), 'group', hi('amount.know')), 'and the group of the exact amount has its heading in Hindi');
}, where('/?lang=hi'));

scene('on the amount question Listen reads the account, the question, the answers about the limit and "Not sure", then the exact amount heading, what helps and its two boxes, in the order they stand', async (page) => {
  await amountAt(page, 'icici');
  const limit = LIMIT_OF.icici(en);
  const said = [['card.account', { n: 1 }], ['card.balance'], ['amount.less', { limit }], ['amount.more', { limit }], ['opt.unknown'], ['amount.know'], ['card.balance.hint'], ['card.balance.from'], ['card.balance.to']].map(([key, vars]) => en(key, vars));
  await page.click('#bar-listen');
  assert.deepEqual(await readOut(page), LINES(said, EN_VOICE));
}, { speech: [EN_VOICE] });

scene('at 320 px in Hindi, the longest of the words, the amount question fits the screen and holds up for a reader with no mouse, no sight or poor sight', async (page) => {
  await page.setViewport(320, 640, true);
  await amountAt(page, 'icici');
  assert.deepEqual(await faults(page), []);
  assert.deepEqual(await reflow(page), []);
  assert.deepEqual(await keyboard(page), []);
}, where('/?lang=hi'));

scene('the last question is a list to tick: a press ticks, another unticks, "Next" ends the questions; "Not sure" all the way gives a card with nothing answered but the ticks', async (page) => {
  await startPictures(page);
  await walkThrough(page, blankValues(), { until: '/out_of_scope' });
  assert.equal(await progressOf(page), en('flow.progress', { n: 11, total: 11 }));
  const lastQuestion = squash(await page.eval(() => document.getElementById('main').innerText));
  assert.ok(has(await page.ax(), 'heading', en('q.out_of_scope')), 'the question is the heading');
  assert.deepEqual(LIMITS_SAID.filter((p) => p.test(lastQuestion)).map(String), [], 'the question asks and says no more: nothing about what this page does not cover');
  const options = ['current_account', 'locker', 'safe_custody', 'loan', 'other'];
  assert.deepEqual(await choicesOf(page), options.map((o) => [`flow-opt-${o}`, en(`opt.${o}`), 'false']), 'five to tick and none ticked; no "Not sure", as ticking nothing says it');
  for (const o of ['loan', 'locker', 'other', 'other']) await page.click(`#flow-opt-${o}`);
  assert.deepEqual(await marks(page), ['false', 'true', 'false', 'true', 'false']);
  assert.equal(await flowAt(page), '/out_of_scope', 'ticking does not move on');

  await page.click('#flow-next');
  await page.until('the card', () => document.querySelector('form#card') !== null);
  assert.equal(await focused(page), 'card-h', 'the reader is taken to the card');
  assert.deepEqual(valuesOf(await answersOn(page)), { ...blankValues(), out_of_scope: ['locker', 'loan'] }, 'the card holds the answers, the ticks in the card\'s order');
  assert.deepEqual(posted(page), []);
});

scene('after each account the reader is asked whether there is another: yes brings that account\'s questions, no goes on to the claim, and going back changes the answer', async (page) => {
  await startPictures(page);
  await walkThrough(page, draftToValues(SAMPLE.draft), { until: '/accounts/0/another' });
  assert.equal(await progressOf(page), en('flow.progress', { n: 6, total: 11 }));
  assert.ok((await page.ax()).some((n) => n.role === 'heading' && n.name === en('flow.another') && n.props.level === 2), 'the question is the heading');
  assert.deepEqual(await choicesOf(page), [['flow-opt-yes', en('opt.yes'), null], ['flow-opt-no', en('opt.no'), null]], 'yes or no; not answering is no');

  await pressAnswer(page, '#flow-opt-yes');
  assert.equal(await flowAt(page), '/accounts/1/bank');
  assert.equal(await page.eval(() => document.getElementById('flow-account').textContent), en('card.account', { n: 2 }), 'the second account says so');
  assert.equal(await progressOf(page), en('flow.progress', { n: 7, total: 17 }));
  assert.deepEqual(await marks(page), [null, null, null, null], 'a new account has nothing answered');
  await pressAnswer(page, '#flow-back');
  assert.deepEqual(await marks(page), ['true', 'false'], 'yes is marked as the answer given');
  await pressAnswer(page, '#flow-opt-no');
  assert.equal(await flowAt(page), '/claimant_role');
  assert.equal(await progressOf(page), en('flow.progress', { n: 7, total: 11 }), 'one account');
  assert.equal(await page.eval(() => document.getElementById('flow-account')), null, 'a question about the claim is not about an account');
});

scene('answering with the example\'s answers gives the example\'s card, for the reader to check; the plan from it is the example\'s plan', async (page) => {
  await startPictures(page);
  await walkThrough(page, draftToValues(SAMPLE.draft));
  await page.until('the card', () => document.querySelector('form#card') !== null);
  assert.equal(await focused(page), 'card-h', 'the reader is taken to the card');
  assert.deepEqual(valuesOf(await answersOn(page)), draftToValues(SAMPLE.draft), 'every answer on the card is the one given');
  assert.equal(await page.eval(() => document.querySelectorAll('form#card .quote').length), 0, 'no words are shown behind an answer: none were written');
  assert.equal(squash(await page.eval(() => document.body.innerText)).includes(squash(en('sample.note'))), false, 'and the card does not say it is an example');
  assert.deepEqual(posted(page), [], 'nothing was sent');

  await page.click('#submit');
  await page.until('the plan', () => document.querySelector('#result') !== null);
  const tree = await page.ax();
  FIXTURE.plans.forEach((plan, i) => assert.ok(has(tree, 'region', titleOf(plan, i)), `a plan titled "${titleOf(plan, i)}"`));
  assert.deepEqual(posted(page), ['/api/case', '/api/route']);
});

scene('with no model on the server the questions work as ever: a walk through them, the card, and a plan', async (page) => {
  await startPictures(page);
  await walkThrough(page, smallCase());
  await page.until('the card', () => document.querySelector('form#card') !== null);
  assert.equal(await focused(page), 'card-h', 'the reader is taken to the card');
  assert.deepEqual(valuesOf(await answersOn(page)), smallCase());
  assert.equal(await page.eval(() => document.querySelectorAll('form#card .quote').length), 0, 'no words are shown behind an answer');
  assert.equal(squash(await page.eval(() => document.body.innerText)).includes(squash(en('sample.note'))), false, 'and it does not say the case is an example');
  await page.click('#submit');
  await page.until('the plan', () => document.querySelector('#result') !== null);
  assert.ok(has(await page.ax(), 'heading', titleOf({ bank: 'sbi', kind: 'savings' }, 0)), 'a plan for the account that was answered');
  assert.deepEqual(posted(page), ['/api/case', '/api/route'], 'the server was asked for the case and then the route, and nothing else');
}, { url: BARE_URL });

scene('"Start again" is at the end of the page on the picture questions too', async (page) => {
  await startPictures(page);
  assert.deepEqual(await againFace(page), againIs(en));
});

scene('"Start again" at the end of the page on the first question, with nothing answered, takes the reader back to the page they began on, and asks nothing', async (page) => {
  await startPictures(page);
  await page.click('#again');
  assert.equal(await asked(page), null);
  assert.equal(await flowAt(page), null, 'the questions are gone');
  assert.equal(await page.eval(() => ['tiles', 'pictures', 'words', 'more', 'sample'].every((id) => document.getElementById(id) !== null)), true, 'the page is as it was at the start');
  assert.deepEqual([await page.eval(() => scrollY), await focused(page)], [0, 'main'], 'at the top, on the page\'s main part');
  assert.deepEqual(posted(page), []);
});

scene('"Start again" at the end of the page after an answer asks first: keeping stays on the same question, clearing gives the page as new', async (page) => {
  await startPictures(page);
  await pressAnswer(page, '#flow-opt-sbi');
  await page.click('#again');
  assert.deepEqual(await asked(page), askedIn(en, 'confirm.clear', 'card.reset'));
  assert.equal(await focused(page), 'confirm-keep', 'with the reader on the answer that loses nothing');
  await page.click('#confirm-keep');
  await answered(page);
  assert.equal(await focused(page), 'again', 'the reader is back on the button they pressed');
  assert.equal(await flowAt(page), '/accounts/0/kind', 'on the question they were on');

  await page.click('#again');
  await page.click('#confirm-yes');
  await page.until('the page to start again', () => document.getElementById('pictures') !== null && document.getElementById('flow') === null && !document.querySelector('main').hasAttribute('aria-busy'));
  assert.equal(await page.eval(() => location.search), '?lang=en', 'in the language it was in');
});

scene('switching the language in the middle keeps the question, how far the reader is and the answers given, and draws the screen in the other language', async (page) => {
  await startPictures(page);
  await pressAnswer(page, '#flow-opt-hdfc');
  await page.choose('#lang', 'hi');
  await page.until('the page in Hindi', () => document.documentElement.lang === 'hi');
  assert.equal(await flowAt(page), '/accounts/0/kind', 'the same question');
  assert.equal(await progressOf(page), hi('flow.progress', { n: 2, total: 11 }));
  assert.ok(has(await page.ax(), 'heading', hi('q.kind')), 'its words in Hindi');
  assert.deepEqual((await choicesOf(page)).map(([, said]) => said), ['opt.savings', 'opt.term_deposit', 'opt.recurring_deposit', 'opt.unknown'].map((key) => hi(key)));
  await pressAnswer(page, '#flow-back');
  assert.deepEqual(await marks(page), ['false', 'true', 'false', 'false'], 'the answer given in English is still the answer');
  await page.choose('#lang', 'en');
  await page.until('the page in English', () => document.documentElement.lang === 'en');
  assert.equal(await flowAt(page), '/accounts/0/bank');
});

scene('the Hindi page has no notice about its review on the questions either', async (page) => {
  await startPictures(page);
  const hindiMain = squash(await page.eval(() => document.getElementById('main').innerText));
  assert.deepEqual(LIMITS_SAID.filter((p) => p.test(hindiMain)).map(String), [], 'a limit of the project is stated on the first question');
}, where('/?lang=hi'));

scene('on a picture question Listen reads the account, the question and each answer in the voice on the device; the next question ends the reading', async (page) => {
  await startPictures(page);
  const words = (keys) => keys.map(([key, vars]) => ({ text: en(key, vars), lang: EN_VOICE.lang, voice: EN_VOICE.name }));
  const bank = [['card.account', { n: 1 }], ['q.bank'], ['opt.sbi'], ['opt.hdfc'], ['opt.icici'], ['opt.unknown']];
  await page.click('#bar-listen');
  assert.deepEqual(await readOut(page), words(bank), 'what is on the screen, in the order it stands, and not how far the reader is');
  assert.deepEqual(await listenFace(page), FACE(en, 'stop', true));
  await pressAnswer(page, '#flow-opt-sbi');
  assert.deepEqual(await speechState(page), [1, 0], 'the reading of the old question ended');
  assert.deepEqual(await listenFace(page), FACE(en, 'listen', false), 'Listen is ready for the new one');
  await page.click('#bar-listen');
  assert.deepEqual((await readOut(page)).slice(bank.length), words([['card.account', { n: 1 }], ['q.kind'], ['opt.savings'], ['opt.term_deposit'], ['opt.recurring_deposit'], ['opt.unknown']]));
}, { speech: [EN_VOICE] });

scene('each question has a Listen button of its own on the row of how far the reader is: it reads what the bar\'s reads, both say Stop meanwhile, and the keyboard works it', async (page) => {
  await startPictures(page);
  const lines = [['card.account', { n: 1 }], ['q.bank'], ['opt.sbi'], ['opt.hdfc'], ['opt.icici'], ['opt.unknown']].map(([key, vars]) => en(key, vars));
  assert.deepEqual(await listenFace(page, 'flow-listen'), FACE(en, 'listen', false));
  assert.equal(await page.eval(() => document.getElementById('flow-listen').parentElement === document.getElementById('flow-progress').parentElement), true, 'beside how far the reader is');
  await page.focus('#flow-listen');
  await page.key('Enter');
  assert.deepEqual(await readOut(page), LINES(lines, EN_VOICE), 'the account, the question and each answer');
  assert.deepEqual(await listenFace(page, 'flow-listen'), FACE(en, 'stop', true), 'the reader is still on it');
  assert.deepEqual(await listenFace(page), FACE(en, 'stop', false), 'one reading, so the bar\'s button says Stop as well');
  await page.key(' ');
  assert.deepEqual(await listenFace(page, 'flow-listen'), FACE(en, 'listen', true));
  assert.deepEqual(await listenFace(page), FACE(en, 'listen', false));
  assert.deepEqual(await speechState(page), [1, 0]);
  await page.key('Enter');
  await pressAnswer(page, '#flow-opt-sbi');
  assert.deepEqual(await speechState(page), [2, 0], 'the next question ends the reading');
  assert.deepEqual(await listenFace(page, 'flow-listen'), FACE(en, 'listen', false), 'and its Listen is ready');
}, { speech: [EN_VOICE] });

scene('the bar\'s Listen on a question is the question\'s: pressed while the question\'s own button reads, it stops it', async (page) => {
  await startPictures(page);
  await page.click('#flow-listen');
  await page.click('#bar-listen');
  assert.deepEqual(await listenFace(page, 'flow-listen'), FACE(en, 'listen', false));
  assert.deepEqual(await listenFace(page), FACE(en, 'listen', true));
  assert.deepEqual(await speechState(page), [1, 0]);
}, { speech: [EN_VOICE] });

scene('the question\'s Listen button is there only with a voice: none, no button; a voice that comes after the page is drawn adds it in place; one that goes takes it away and stops the reading', async (page) => {
  await startPictures(page);
  assert.equal(await listenFace(page, 'flow-listen'), null);
  await page.eval((voices) => window.speech.arrive(voices), [EN_VOICE]);
  assert.deepEqual(await listenFace(page, 'flow-listen'), FACE(en, 'listen', false));
  await page.click('#flow-listen');
  await page.eval((voices) => window.speech.arrive(voices), []);
  assert.equal(await listenFace(page, 'flow-listen'), null);
  assert.deepEqual(await speechState(page), [1, 0], 'and the reading stopped');
});

scene('with no speech at all the questions are as they were: no button, no complaint', async (page) => {
  await startPictures(page);
  assert.equal(await page.eval(() => document.getElementById('flow-listen')?.hidden), true);
  await pressAnswer(page, '#flow-opt-sbi');
  assert.equal(await flowAt(page), '/accounts/0/kind');
}, { speech: null });

scene('with a voice, each button of Listen is at least 52 px high and wide, as every button is: the bar\'s and the one under each account', async (page) => {
  await planFor(page);
  const small = await page.eval(() => [...document.querySelectorAll('[data-listen]')].filter((el) => el.checkVisibility())
    .map((el) => [el, el.getBoundingClientRect()]).filter(([, r]) => r.width < 52 || r.height < 52).map(([el, r]) => `${el.id} is ${Math.round(r.width)} by ${Math.round(r.height)} px`));
  assert.ok(await page.eval(() => [...document.querySelectorAll('[data-listen]')].filter((el) => el.checkVisibility()).length) >= 2, 'the buttons are there to measure');
  assert.deepEqual(small, [], 'too small to tap with a thumb');
}, { speech: [EN_VOICE] });

for (const width of [320, 360]) {
  for (const lang of ['en', 'hi']) {
    scene(`at ${width} px a question's Listen button is a target of 52 px or more on the row of how far the reader is, in each of its two faces, and the page is no wider than the screen (${lang})`, async (page) => {
      await page.setViewport(width, 640, true);
      await startPictures(page);
      if (lang === 'hi' && !HINDI_REVIEWED) return assert.equal(await listenFace(page, 'flow-listen'), null, 'the Hindi has not been reviewed: no button');
      const fits = () => page.eval(() => {
        const box = (id) => document.getElementById(id).getBoundingClientRect();
        const [listen, progress] = [box('flow-listen'), box('flow-progress')];
        return { wide: document.documentElement.scrollWidth <= document.documentElement.clientWidth, size: [listen.width, listen.height], row: Math.abs((listen.top + listen.bottom) / 2 - (progress.top + progress.bottom) / 2) <= 8 };
      });
      const listening = await fits();
      assert.equal(listening.wide, true, 'the page is no wider than the screen');
      assert.ok(listening.size.every((n) => n >= 52), `a target of 52 px or more, as every button is (${listening.size})`);
      assert.equal(listening.row, true, 'on the row of how far the reader is');
      await page.click('#flow-listen');
      const stopping = await fits();
      assert.deepEqual([stopping.wide, stopping.row], [true, true], 'and the same with Stop');
    }, { ...where(`/?lang=${lang}`), speech: [lang === 'en' ? EN_VOICE : HI_VOICE] });
  }
}

scene('on a card made from the questions the bar reads only the card\'s heading and hint: the note that the example is invented is for the example', async (page) => {
  await startPictures(page);
  await walkThrough(page, smallCase());
  await page.click('#bar-listen');
  const keys = keysFor('card');
  assert.deepEqual(await readOut(page), WORDS('en', EN_VOICE, keys));
  assert.deepEqual(await notOnScreen(page, keys.map((key) => en(key))), []);
  assert.equal(squash(await page.eval(() => document.getElementById('main').innerText)).includes(squash(en('sample.note'))), false, 'the screen has no such note');
}, { speech: [EN_VOICE] });

scene('on the Hindi page a question\'s Listen button waits for the review of the Hindi, and then reads the question in Hindi', async (page) => {
  await startPictures(page);
  assert.deepEqual(await listenFace(page, 'flow-listen'), HINDI_REVIEWED ? FACE(hi, 'listen', false) : null);
  if (!HINDI_REVIEWED) return;
  await page.click('#flow-listen');
  assert.deepEqual(await readOut(page), LINES([hi('card.account', { n: 1 }), hi('q.bank'), hi('opt.sbi'), hi('opt.hdfc'), hi('opt.icici'), hi('opt.unknown')], HI_VOICE));
}, { ...where('/?lang=hi'), speech: [HI_VOICE] });

scene('at 320 px each kind of question fits the screen and holds up for a reader with no mouse, no sight or poor sight', async (page) => {
  await page.setViewport(320, 640, true);
  await startPictures(page);
  const seen = new Set();
  await walkThrough(page, draftToValues(SAMPLE.draft), {
    each: async (at, screen) => {
      const kind = screen.kind === 'field' ? screen.field.control : screen.kind;
      if (seen.has(kind)) return;
      seen.add(kind);
      assert.deepEqual(await faults(page), [], `the ${kind} question ${at}`);
      assert.deepEqual(await reflow(page), [], `the ${kind} question ${at}`);
      if (kind === 'select' || kind === 'balance') assert.deepEqual(await keyboard(page), [], `the ${kind} question ${at}`);
    },
  });
  assert.deepEqual([...seen].sort(), ['another', 'balance', 'check', 'radio', 'select']);
});

scene('the questions can be answered with the keyboard alone: an answer is reached with Tab and pressed with Enter or Space', async (page) => {
  await startPictures(page);
  await page.focus('#flow-opt-hdfc');
  await page.key('Enter');
  await movedFrom(page, '/accounts/0/bank');
  assert.equal(await flowAt(page), '/accounts/0/kind');
  await page.focus('#flow-opt-savings');
  await page.key(' ');
  await movedFrom(page, '/accounts/0/kind');
  assert.equal(await flowAt(page), '/accounts/0/holders');
});

scene('the picture questions are loaded when they are asked for, so a visit that does not ask for them is no heavier', async (page) => {
  const loaded = () => page.requests().map((r) => new URL(r.url).pathname.split('/').pop()).filter((file) => ['flow.js', 'flow-view.js', 'pictures.js', 'flow.css'].includes(file)).sort();
  assert.deepEqual(loaded(), [], 'nothing of them before the reader asks');
  await startPictures(page);
  assert.deepEqual(loaded(), ['flow-view.js', 'flow.css', 'flow.js', 'pictures.js']);
  // Their style sheet is in before the first question is drawn, so that no question is ever seen bare.
  assert.equal(await page.eval(() => getComputedStyle(document.querySelector('.choices')).display), 'flex');
});

// ---- the phone's Back button: one step for each screen, as on any page of the web. The page draws its screens itself, so it makes the steps itself (static/app.js); the cases are the ways a reader
// meets a screen: by a question, by the words, by the example. The letter box is none of them.
scene('the phone\'s Back button goes to the question before, one press for each, and from the first question to the first screen; the answers given are as they were and nothing is sent', async (page) => {
  const before = await steps(page);
  await startPictures(page);
  await pressAnswer(page, '#flow-opt-hdfc');
  await pressAnswer(page, '#flow-opt-savings');
  assert.equal(await flowAt(page), '/accounts/0/holders');
  assert.equal(await steps(page), before + 3, 'each question is a step of its own');

  await phoneBack(page);
  await movedFrom(page, '/accounts/0/holders');
  assert.equal(await flowAt(page), '/accounts/0/kind');
  assert.equal(await focused(page), 'flow-h', 'the reader is on the question');
  assert.deepEqual(await marks(page), ['true', 'false', 'false', 'false'], 'the answer given is marked');
  await phoneBack(page);
  await movedFrom(page, '/accounts/0/kind');
  assert.equal(await flowAt(page), '/accounts/0/bank');
  assert.deepEqual(await marks(page), ['false', 'true', 'false', 'false'], 'HDFC is the answer given');

  await phoneBack(page);
  await firstScreenAgain(page);
  assert.equal(await flowAt(page), null, 'the questions are gone');
  assert.equal(await focused(page), 'pictures', 'the reader is on the button that began them');
  assert.equal(await steps(page), before + 3, 'going back makes no step');
  assert.deepEqual(posted(page), []);
});

scene('a question\'s own Back button is the same step as the phone\'s, and Forward after it goes to the question it came from', async (page) => {
  await startPictures(page);
  await pressAnswer(page, '#flow-opt-hdfc');
  await pressAnswer(page, '#flow-back');
  assert.equal(await flowAt(page), '/accounts/0/bank');
  await phoneForward(page);
  await movedFrom(page, '/accounts/0/bank');
  assert.equal(await flowAt(page), '/accounts/0/kind');
  assert.equal(await focused(page), 'flow-h');
  assert.deepEqual(await marks(page), [null, null, null, null], 'a question not answered yet has no mark');
});

scene('a language switched on the way is not a step, and the Back after it keeps the language and says it in the address', async (page) => {
  await startPictures(page);
  await pressAnswer(page, '#flow-opt-hdfc');
  const before = await steps(page);
  await page.choose('#lang', 'hi');
  assert.equal(await steps(page), before, 'a switch makes no step');

  await phoneBack(page);
  await movedFrom(page, '/accounts/0/kind');
  assert.equal(await flowAt(page), '/accounts/0/bank');
  assert.deepEqual(await page.eval(() => [document.documentElement.lang, location.search]), ['hi', '?lang=hi'], 'still in Hindi, and the address says so');
  await phoneBack(page);
  await firstScreenAgain(page);
  assert.deepEqual(await page.eval(() => [document.documentElement.lang, location.search]), ['hi', '?lang=hi'], 'and on the first screen');
});

scene('Back from the card the questions made goes to the last question, the answers as they were, and what was changed on the card goes with the reader', async (page) => {
  await startPictures(page);
  await walkThrough(page, smallCase());
  await theCard(page);
  await page.choose(byId('/accounts/0/bank'), 'icici');
  await phoneBack(page);
  await page.until('the last question', () => document.getElementById('flow') !== null);
  assert.equal(await flowAt(page), '/out_of_scope');
  assert.equal(await focused(page), 'flow-h', 'the reader is on the question');
  assert.deepEqual(await page.eval(() => [document.querySelector('form#card'), document.getElementById('result')]), [null, null], 'the card is not on the page');
  await page.click('#flow-next');
  await theCard(page);
  const want = smallCase();
  want.accounts[0].bank = 'icici';
  assert.deepEqual(valuesOf(await answersOn(page)), want, 'the answers are as they were given, with the bank changed on the card');
  assert.deepEqual(posted(page), []);
});

scene('Back from the card read from the words goes to the box for the words, with the words in it, and from there to the first screen', async (page) => {
  await readThe(page, TEXTS.found);
  await theCard(page);
  await phoneBack(page);
  await page.until('the box for the words', () => document.getElementById('situation') !== null);
  assert.equal(await page.eval(() => document.getElementById('situation').value), TEXTS.found, 'what was written is there');
  assert.equal(await focused(page), 'intake-h', 'the reader is at the top of the screen');
  assert.equal(await page.eval(() => document.querySelector('form#card')), null, 'the card is not on the page');
  await phoneBack(page);
  await firstScreenAgain(page);
  assert.equal(await focused(page), 'words', 'the reader is on the button that opened the box');
  assert.deepEqual(posted(page), ['/api/intake']);
});

scene('Back from the example goes to the first screen, and the example\'s words are not in the box for the words', async (page) => {
  await example(page);
  await theCard(page);
  await phoneBack(page);
  await firstScreenAgain(page);
  assert.equal(await page.eval(() => document.querySelector('form#card')), null, 'the card is not on the page');
  assert.equal(await focused(page), 'pictures');
  await typing(page);
  assert.equal(await page.eval(() => document.getElementById('situation').value), '', 'the example was not written by the reader');
});

scene('a plan is not a step of its own: Back from it goes where Back from the card goes, and the card made again asks for a new plan', async (page) => {
  await startPictures(page);
  await walkThrough(page, smallCase());
  await theCard(page);
  const before = await steps(page);
  await page.click('#submit');
  await page.until('the plan', () => document.querySelector('#result') !== null);
  assert.equal(await steps(page), before, 'a plan makes no step');

  await phoneBack(page);
  await page.until('the last question', () => document.getElementById('flow') !== null);
  assert.equal(await flowAt(page), '/out_of_scope');
  assert.deepEqual(await page.eval(() => [document.querySelector('form#card'), document.getElementById('result')]), [null, null], 'neither the card nor the plan is on the page');
  await page.click('#flow-next');
  await theCard(page);
  assert.equal(await page.eval(() => document.getElementById('result')), null, 'a plan is for the answers it was worked out from, so there is none until it is asked for');
});

scene('the phone\'s Back from the box for the words, while the words are being read, goes to the first screen, and the reading that comes back is not shown', async (page) => {
  await holdRequests(page);
  await readThe(page, TEXTS.found);
  await page.until('the words to be sent', () => window.held.length === 1);
  await phoneBack(page);
  await firstScreenAgain(page);
  assert.equal(await focused(page), 'words');
  await letGo(page);
  await settle();
  assert.deepEqual(await page.eval(() => [document.querySelector('form#card'), document.getElementById('reading'), document.getElementById('pictures') !== null]), [null, null, true], 'the late reading changes nothing');
});

scene('a jump to a place on the page (a link to it) is not a screen: the Back after it leaves the card and the plan as they are', async (page) => {
  await planFor(page);
  await page.eval(() => { location.hash = '#card-h'; });
  await phoneBack(page);
  await settle();
  assert.deepEqual(await page.eval(() => [document.querySelector('form#card') !== null, document.getElementById('result') !== null]), [true, true]);
});

scene('"Start again" with nothing to lose, on the first question or on the box for the words, takes the reader to the first screen and makes no step', async (page) => {
  await startPictures(page);
  const before = await steps(page);
  await page.click('#again');
  await firstScreenAgain(page);
  assert.equal(await steps(page), before, 'no step on the first question');
  await typing(page);
  const typingAt = await steps(page);
  await page.click('#again');
  await firstScreenAgain(page);
  assert.equal(await steps(page), typingAt, 'and none from the box for the words');
});

scene('opening the letter box is no step of the phone\'s Back, and what was written in it stays: Back goes to the screen before, and the box is as it was left', async (page) => {
  await words(page, 'my father died');
  const before = await steps(page);
  await openLetter(page);
  await page.fill('#letter-input', 'half written');
  assert.equal(await steps(page), before, 'opening the box and writing in it made no step');
  await phoneBack(page);
  await firstScreenAgain(page);
  assert.equal(await letterIsOpen(page), true, 'the box is as it was left');
  assert.equal(await letterBox(page), 'half written', 'with what was written in it');
});

// ---- what the tab keeps until it is closed (static/keep.js): the reader's answers to the questions and their ticks, as one note under one key. A phone's browser often loads a tab again after a trip
// to another app, and without the note every answer and tick would be gone; with it the page comes back to the question, the card or the plan it was on. The words the reader typed, the quotes read
// from them, a question, a letter and the plan itself are never put in it (the plan is asked for again from the answers), the example is nobody's case, and "Start again" takes the note
// away. What is in it is read back through cleaners (static/card.js, flow.js and keep.js: web_tests/keep.test.mjs), so a note put there by hand comes back as no more than the card can hold.
const NOTE = 'haqdaar';
const kept = (page) => page.eval((key) => ({ keys: Object.keys(sessionStorage), note: sessionStorage.getItem(key) }), NOTE);
const noteOf = async (page) => { const { note } = await kept(page); return note === null ? null : JSON.parse(note).d; };
// The page loaded again, as a phone's browser does after a trip to another app: the answer is a new page that has drawn itself (the old one is told apart by a mark it carries).
async function reloaded(page) {
  await page.eval(() => { window.oldPage = true; setTimeout(() => location.reload(), 0); });
  await page.until('a new page', () => window.oldPage === undefined && document.readyState === 'complete');
  await page.until('the page to be ready', () => { const m = document.querySelector('main'); return m !== null && !m.hasAttribute('aria-busy'); });
  await page.until('the voice control to have its answer', () => [...document.querySelectorAll('voice-input')].every((v) => v.dataset.phase !== 'checking'));
}
// The page told that it is going out of sight, as it is when the reader leaves for another app: the last moment to say what it holds.
const goesAway = (page) => page.eval(() => {
  Object.defineProperty(document, 'visibilityState', { value: 'hidden', configurable: true });
  document.dispatchEvent(new Event('visibilitychange'));
  delete document.visibilityState;
  window.dispatchEvent(new Event('pagehide'));
});
// A note put in the tab by hand, as another page of this address, an older version of this one or a curious reader could. It is passed through a second key to the next page that loads, which sets it
// down before the page's own scripts run (the old page, on its way out, takes its own note away, so the note cannot be put there directly).
const plants = (page) => page.before(() => {
  const note = sessionStorage.getItem('planted-note');
  if (note !== null) { sessionStorage.setItem('haqdaar', note); sessionStorage.removeItem('planted-note'); }
});
async function plantedAndReloaded(page, note) {
  await page.eval((n) => sessionStorage.setItem('planted-note', n), typeof note === 'string' ? note : JSON.stringify(note));
  await reloaded(page);
}
const onFirstScreen = (page) => page.eval(() => document.getElementById('pictures') !== null && document.getElementById('flow') === null && document.querySelector('form#card') === null);

scene('the first screen, the box for the words and the example keep nothing in the tab, whatever the page is told on its way out', async (page) => {
  await goesAway(page);
  assert.deepEqual((await kept(page)).keys, [], 'the first screen');
  await words(page, TEXTS.found);
  await goesAway(page);
  assert.deepEqual((await kept(page)).keys, [], 'the words typed are not kept');
  await backToStart(page);
  await example(page);
  await theCard(page);
  await goesAway(page);
  assert.deepEqual((await kept(page)).keys, [], 'the example is nobody\'s own case');
  await page.click('#submit');
  await page.until('the plan', () => document.querySelector('#result') !== null);
  await page.click('#result input[type=checkbox]');
  await goesAway(page);
  assert.deepEqual((await kept(page)).keys, [], 'nor are its plan and its ticks');
});

scene('the answers to the questions are kept in the tab as one note and nowhere else in the browser: no cookie, no other storage, no database, no cache, and nothing sent', async (page) => {
  await startPictures(page);
  assert.deepEqual((await kept(page)).keys, [], 'nothing before there is an answer');
  await pressAnswer(page, '#flow-opt-hdfc');
  await pressAnswer(page, '#flow-opt-savings');
  assert.deepEqual((await kept(page)).keys, [NOTE], 'one note, and no other key');
  const note = await noteOf(page);
  assert.equal(note.at, 'q', 'the reader is on a question');
  assert.equal(note.flow.at, '/accounts/0/holders', 'which one');
  assert.deepEqual([note.flow.values.accounts[0].bank, note.flow.values.accounts[0].kind], ['hdfc', 'savings'], 'and what has been answered');
  assert.equal(await page.eval(() => localStorage.length), 0, 'no other storage');
  assert.deepEqual(await page.cookies(), [], 'no cookies');
  assert.equal(await page.eval(async () => (await indexedDB.databases()).length), 0, 'no database of the page\'s own');
  assert.equal(await page.eval(async () => (typeof caches === 'undefined' ? 0 : (await caches.keys()).length)), 0, 'and no cache');
  assert.deepEqual(posted(page), [], 'nothing was sent');
});

for (const lang of ['en', 'hi']) {
  scene(`a page loaded again on a question comes back to that question, in the same language, with the answers given (${lang})`, async (page) => {
    const say = (key, vars) => t(key, lang, vars);
    await startPictures(page);
    await pressAnswer(page, '#flow-opt-hdfc');
    await pressAnswer(page, '#flow-opt-savings');
    await reloaded(page);
    assert.equal(await flowAt(page), '/accounts/0/holders', 'the same question');
    assert.equal(await progressOf(page), say('flow.progress', { n: 3, total: 11 }), 'at the same place');
    assert.equal(await focused(page), 'flow-h', 'the reader is on the question');
    assert.equal(await page.eval(() => document.documentElement.lang), lang);
    await pressAnswer(page, '#flow-back');
    assert.equal(await flowAt(page), '/accounts/0/kind');
    assert.deepEqual(await marks(page), ['true', 'false', 'false', 'false'], 'savings is marked as the answer given');
    await pressAnswer(page, '#flow-back');
    assert.deepEqual(await marks(page), ['false', 'true', 'false', 'false'], 'and HDFC');
    assert.deepEqual(posted(page), [], 'nothing was sent');
  }, where(`/?lang=${lang}`));
}

scene('after a page is loaded again the phone\'s Back goes back one question at a time to the first screen, and there the tab keeps nothing', async (page) => {
  await startPictures(page);
  await pressAnswer(page, '#flow-opt-hdfc');
  await pressAnswer(page, '#flow-opt-savings');
  await reloaded(page);
  for (const [id, mark] of [['/accounts/0/kind', ['true', 'false', 'false', 'false']], ['/accounts/0/bank', ['false', 'true', 'false', 'false']]]) {
    await phoneBack(page);
    await page.until(`the question ${id}`, (want) => document.getElementById('flow')?.dataset.screen === want, id);
    assert.deepEqual(await marks(page), mark, `${id}: the answer given`);
  }
  await phoneBack(page);
  await firstScreenAgain(page);
  assert.deepEqual((await kept(page)).keys, [], 'the first screen holds nothing');
  assert.deepEqual(posted(page), [], 'nothing was sent');
});

scene('a page loaded again on the card comes back to the card with what the reader changed on it, an amount typed and not yet left included, and Back goes to the last question', async (page) => {
  await startPictures(page);
  await walkThrough(page, smallCase());
  await theCard(page);
  await page.choose(byId('/accounts/0/bank'), 'icici');
  assert.equal((await noteOf(page)).values.accounts[0].bank, 'icici', 'a change on the card is kept as it is made');
  await page.fill(byId('/accounts/0/balance/low'), '15,00,000'); // the box is not left, so only what the page says on its way out holds it
  const before = valuesOf(await answersOn(page));
  assert.deepEqual([before.accounts[0].bank, before.accounts[0].low], ['icici', '15,00,000']);
  await reloaded(page);
  await theCard(page);
  assert.deepEqual(valuesOf(await answersOn(page)), before, 'the card as it was left');
  assert.equal(await focused(page), 'card-h', 'the reader is at the top of the card');
  assert.equal(await page.eval(() => document.getElementById('result')), null, 'no plan until one is asked for');
  await phoneBack(page);
  await page.until('the last question', () => document.getElementById('flow') !== null);
  assert.equal(await flowAt(page), '/out_of_scope');
  assert.deepEqual(posted(page), [], 'nothing was sent');
});

scene('a page loaded again on a plan asks for the plan again from the answers and brings back the ticks; the note holds the answers and the ticks, none of the plan', async (page) => {
  await startPictures(page);
  await walkThrough(page, smallCase());
  await theCard(page);
  await page.click('#submit');
  await page.until('the plan', () => document.querySelector('#result') !== null);
  await page.click('#result input[type=checkbox]');
  const ticked = await tickedKeys(page);
  assert.equal(ticked[0].length, 1, 'a document is ticked');
  const counted = await readyNow(page);
  assert.ok(counted.some(([done]) => done === 1), 'and a route counts it');
  const note = await noteOf(page);
  assert.deepEqual(Object.keys(note).sort(), ['at', 'flow', 'notices', 'ticked', 'values']);
  assert.equal(note.at, 'plan');
  assert.equal(note.ticked.length, 1, 'the tick');
  const text = (await kept(page)).note;
  const labels = await page.eval(() => [...document.querySelectorAll('#result .doc-label')].map((el) => el.textContent.trim()));
  assert.ok(labels.length > 5, 'the scene found the documents');
  assert.deepEqual(labels.filter((label) => label.length > 6 && text.includes(label)), [], 'no document of the plan is in the note');
  const asked = posted(page).length;
  await reloaded(page);
  await page.until('the plan', () => document.querySelector('#result') !== null);
  assert.deepEqual(await tickedKeys(page), ticked, 'the ticks are back');
  assert.deepEqual(await readyNow(page), counted, 'and so are the counts');
  assert.deepEqual(posted(page).slice(asked), ['/api/case', '/api/route'], 'the plan was asked for again, from the answers');
  assert.equal(await focused(page), 'result-h', 'the reader is on the plan');
  assert.notEqual(await page.eval(() => document.querySelector('form#card')), null, 'the card is above it');
  assert.deepEqual(await answersNow(page), { open: false, line: en('card.answers'), form: false }, 'folded to its line, as it was under the plan');
});

scene('what the reader typed to describe the case is not in the note: a card read from the words comes back with its answers, without the words and without the quotes', async (page) => {
  await readThe(page, TEXTS.found);
  await theCard(page);
  assert.ok(Object.keys(await quotesShown(page)).length > 0, 'the card shows the words behind its answers');
  await page.fill('#question', ASK.found);
  await page.fill(byId('/accounts/0/balance/low'), 'my father Ramesh died');
  await goesAway(page);
  const text = (await kept(page)).note;
  for (const word of ['papa', 'guzar', 'unka', 'beta', 'nahi', 'savings account', 'depositor', 'settle', 'Ramesh', 'father']) assert.equal(text.includes(word), false, `"${word}" is not in the note`);
  const note = JSON.parse(text).d;
  assert.equal(note.at, 'card');
  assert.equal(note.values.accounts[0].bank, 'sbi', 'the answers are');
  const before = valuesOf(await answersOn(page));
  before.accounts[0].low = ''; // words in the box for an amount are not an amount
  await reloaded(page);
  await theCard(page);
  assert.deepEqual(valuesOf(await answersOn(page)), before, 'the card, with the answers and without the words');
  assert.deepEqual(await quotesShown(page), {}, 'the words behind the answers are not kept');
  assert.equal(await page.eval(() => document.getElementById('question')?.value ?? ''), '', 'nor is a question');
});

scene('the notes under a card read from the words come back with the card', async (page) => {
  await readThe(page, TEXTS.unmatched);
  await theCard(page);
  const before = await notices(page);
  assert.ok(before !== null && before.length > 0, 'the card has a note: a quote that is not in the words');
  await reloaded(page);
  await theCard(page);
  assert.deepEqual(await notices(page), before, 'the same notes');
});

scene('"Start again" takes the note away, and a page loaded again after it is the first screen', async (page) => {
  await startPictures(page);
  await pressAnswer(page, '#flow-opt-hdfc');
  assert.deepEqual((await kept(page)).keys, [NOTE]);
  await page.eval(() => { window.oldPage = true; });
  await page.click('#again');
  await page.until('the question', () => document.getElementById('confirm') !== null);
  await page.click('#confirm-yes');
  await page.until('the first screen of a new page', () => window.oldPage === undefined && document.getElementById('pictures') !== null);
  assert.deepEqual((await kept(page)).keys, [], 'the note is gone, and what the old page said on its way out did not bring it back');
  await reloaded(page);
  assert.equal(await onFirstScreen(page), true, 'a page loaded again is the first screen');
});

scene('a note that is not the page\'s own, or holds nothing to come back to, is taken away and the page is the first screen', async (page) => {
  await plants(page);
  for (const note of ['not json', '{"v":2,"d":{"at":"card"}}', {}, { v: 1 }, { v: 1, d: {} }, { v: 1, d: { at: 'plan' } }, { v: 1, d: { at: 'q', flow: { values: { accounts: [] } } } }, { v: 1, d: { at: 'card', values: { accounts: [] } } }]) {
    await plantedAndReloaded(page, note);
    assert.equal(await onFirstScreen(page), true, `${JSON.stringify(note)}: the first screen`);
    assert.deepEqual((await kept(page)).keys, [], `${JSON.stringify(note)}: nothing is left`);
  }
  assert.deepEqual(posted(page), [], 'nothing was sent');
});

scene('a card put in the tab by hand comes back as no more than the card can hold: no markup, no choice it does not offer, no words in an amount, no note it does not know', async (page) => {
  await plants(page);
  await plantedAndReloaded(page, { v: 1, d: { at: 'card', flow: null, ticked: ['<b>/x'], notices: ['<b>', 'nothing_like_this'],
    values: { will: '<img src=x onerror=alert(1)>', claimant_role: 'the king', accounts: [{ bank: 'not-a-bank', kind: '<b>', low: '<b>big</b>', high: 'lots' }] } } });
  await theCard(page);
  assert.deepEqual(valuesOf(await answersOn(page)), blankValues(), 'nothing of it was held by the card');
  assert.deepEqual(await page.eval(() => [document.querySelector('img[src="x"], [onerror]'), document.getElementById('notices')]), [null, null], 'no markup and no note');
  assert.deepEqual(posted(page), [], 'nothing was sent');
});

scene('a plan put in the tab by hand brings back only the ticks that belong to a document of the plan', async (page) => {
  await plants(page);
  await plantedAndReloaded(page, { v: 1, d: { at: 'plan', flow: null, notices: ['<b>'], ticked: ['<b>/x', 'no-such-plan/claim_form', 7, null], values: smallCase() } });
  await page.until('the plan', () => document.querySelector('#result') !== null);
  assert.deepEqual((await tickedKeys(page)).flat(), [], 'nothing is ticked');
  assert.equal(await page.eval(() => document.getElementById('notices')), null, 'no note');
  assert.deepEqual(posted(page), ['/api/case', '/api/route'], 'the plan was asked for from the answers');
});

for (const [what, ahead] of [
  ['a browser that does not let the page see its session storage', () => Object.defineProperty(window, 'sessionStorage', { get() { throw new DOMException('denied', 'SecurityError'); }, configurable: true })],
  ['a store that is full', () => { Storage.prototype.setItem = () => { throw new DOMException('full', 'QuotaExceededError'); }; }],
]) {
  scene(`with ${what} the page works as before, and a page loaded again is the first screen`, async (page) => {
    await startPictures(page);
    await pressAnswer(page, '#flow-opt-hdfc');
    await pressAnswer(page, '#flow-opt-savings');
    assert.equal(await flowAt(page), '/accounts/0/holders');
    await reloaded(page);
    assert.equal(await onFirstScreen(page), true);
  }, { before: ahead });
}

scene('what was changed on the card is still there after the letter box under it was opened and closed', async (page) => {
  await exampleCard(page);
  await page.choose(byId('/accounts/0/bank'), 'icici');
  const before = await answersOn(page);
  await openLetter(page);
  await closeLetter(page);
  assert.deepEqual(await answersOn(page), before, 'the card as it was left');
});

// ---- the letter box: a bank's letter read for what it asks the family for, in a fold of its own at the end of the page, under the questions (a button with a drawing and the words "Read a letter from the
// bank" opens it). The reader chooses the bank, writes or pastes the letter and presses the button; the box shows each thing the letter asks for in the letter's own words, the document it is and what
// the bank's papers and the RBI say on it in their own words (or that they do not mention it), then a draft reply to copy. The page's one tick, under the question, stands for the letter as for the
// question. static/letter.js is its data (web_tests/letter.test.mjs), static/letter-view.js what is drawn: the page loads both, and the style sheet, only when the reader opens the box. A letter goes to
// /api/decode and counts against the same allowance.
const LETTER = JSON.parse(LETTER_TEXTS);
const LETTERS = JSON.parse(LETTER_ANSWERS);
const LETTER_FILES = ['letter-view.js', 'letter.css', 'letter.js'];
const letterFetched = (page) => page.requests().map((r) => new URL(r.url).pathname.split('/').pop()).filter((file) => LETTER_FILES.includes(file)).sort();
async function openLetter(page) {
  await page.click('#letter-h');
  await page.until('the letter box', () => document.getElementById('letter-box').open && document.getElementById('letter') !== null);
}
async function closeLetter(page) {
  await page.click('#letter-h');
  await page.until('the letter box to close', () => !document.getElementById('letter-box').open);
}
const letterIsOpen = (page) => page.eval(() => document.getElementById('letter-box').open);
// The reader's part: the bank chosen (null: none), the page's tick given, the words written, the button pressed.
async function readLetter(page, words, bank = 'sbi') {
  if (bank !== null) await page.click(`#letter-bank input[value=${bank}]`);
  await agree(page, 'question');
  await page.fill('#letter-input', words);
  await page.click('#letter-send');
}
// The place for saying it is reading (null: no such place, '': it is there and empty), the button, the box, the bank chosen, and the message under the form (a refusal or a failure; null when there is none).
const letterStatus = (page) => page.eval(() => { const el = document.getElementById('letter-status'); return el === null ? null : el.innerText.trim(); });
const letterBusy = (page) => page.eval(() => document.getElementById('letter-send').getAttribute('aria-disabled') === 'true');
const letterBox = (page) => page.eval(() => document.getElementById('letter-input').value);
const letterBank = (page) => page.eval(() => document.querySelector('#letter-bank input:checked')?.value ?? null);
const letterMessage = (page) => page.eval(() => { const el = document.getElementById('letter-error'); return el === null ? null : el.innerText.replace(/\s+/g, ' ').trim(); });
const letterMessageShown = (page) => page.until('the message', () => document.getElementById('letter-error') !== null);
const letterShown = (page) => page.until('the reading', () => document.getElementById('letter-result') !== null);
const letterSays = (page, id) => page.eval((root) => document.getElementById(root).innerText.replace(/\s+/g, ' ').trim(), id); // what a part of the page says, in one line
// What the reading shows, a request at a time as a reader meets it: the letter's own words (and the language they are marked as), the document named, its drawing, how many passages stand under it,
// and the line that says the documents do not mention it.
const requestsShown = (page) => page.eval(() => [...document.querySelectorAll('#letter-requests > li')].map((li) => ({
  quote: li.querySelector('q')?.textContent ?? null,
  lang: li.querySelector('q')?.lang ?? null,
  icon: li.querySelector('.doc svg.ico')?.dataset.icon ?? null,
  doc: li.querySelector('.doc')?.innerText.replace(/\s+/g, ' ').trim() ?? null,
  figures: li.querySelectorAll('figure').length,
  none: li.querySelector('.nopassage')?.innerText.replace(/\s+/g, ' ').trim() ?? null,
})));
// A request as the page should show it, from what the server sent: the document by the contract's own name for it, in the language of the page.
const requestView = (r, lang, quoteLang = 'en') => ({
  quote: r.quote,
  lang: quoteLang,
  icon: r.doc,
  doc: r.doc === null ? null : squash(`${t('letter.doc', lang)} ${DOC_INFO[r.doc].label[lang]}`),
  figures: r.passages.length,
  none: r.passages.length === 0 ? squash(t('letter.nopassage', lang)) : null,
});
const requestsAre = (answer, lang, quoteLang) => answer.requests.map((r) => requestView(r, lang, quoteLang));
// The draft reply as a reader meets it: a box to copy from, in English.
const replyShown = (page) => page.eval(() => { const el = document.getElementById('letter-reply'); return el === null ? null : { text: el.value, lang: el.lang, readOnly: el.readOnly }; });

for (const [what, url] of [['no model at all', BARE_URL], ['the extras on but no model', NO_MODEL_URL]]) {
  scene(`with ${what} the page has no letter box, and nothing of its code is asked for`, async (page) => {
    assert.equal(await page.eval(() => document.getElementById('letter-box')), null);
    assert.deepEqual(await barButtons(page), BAR, 'the bar is as it is');
    assert.deepEqual(letterFetched(page), []);
  }, { url });
}

scene('the letter box comes only when it is asked for: closed, with nothing of its code before the reader opens it, then its code, its words and its style, the style in before the form is drawn', async (page) => {
  assert.equal(await letterIsOpen(page), false, 'the box is closed');
  assert.equal(await page.eval(() => document.getElementById('letter')), null, 'with no form in it');
  assert.deepEqual(letterFetched(page), [], 'nothing of it before the reader asks');
  await openLetter(page);
  assert.deepEqual(letterFetched(page), LETTER_FILES);
  assert.equal(await page.eval(() => getComputedStyle(document.getElementById('letter')).display), 'flex', 'its style sheet is in, so the form is never seen bare');
});

scene('the letter box is a fold under the questions, named by its words, with its drawing first; open, it holds a form with the banks to choose from (none chosen for the reader), one box named by its label with what it does, where the letter goes and what is hidden first, and a button to read; it has no heading, no way back and no tick of its own, and the page around it stays', async (page) => {
  assert.ok((await page.ax()).some((n) => n.name === en('letter.heading')), 'the fold is named by its words before it is opened');
  assert.deepEqual(await page.eval(() => {
    const summary = document.getElementById('letter-h');
    const drawing = summary.firstElementChild;
    return [summary.tagName, summary.closest('details').id, drawing.tagName.toLowerCase(), drawing.dataset.icon, drawing.getAttribute('aria-hidden')];
  }), ['SUMMARY', 'letter-box', 'svg', 'nav.letter', 'true'], 'a button of the fold, its drawing first and hidden from a screen reader');
  await openLetter(page);
  const tree = await page.ax();
  assert.ok(has(tree, 'region', en('letter.heading')), 'the form is a region named by the words of the button');
  assert.ok(has(tree, 'group', en('letter.bank')), 'the banks are a group named by the question');
  assert.deepEqual(['opt.sbi', 'opt.hdfc', 'opt.icici'].map((key) => has(tree, 'radio', en(key))), [true, true, true], 'a radio button for each bank, named by it');
  assert.ok(has(tree, 'textbox', en('letter.label')), 'the box for the letter, named by its label');
  assert.ok(has(tree, 'button', en('letter.send')), 'the button that reads');
  assert.deepEqual(await page.eval(() => document.getElementById('letter-input').getAttribute('aria-describedby').split(' ').map((id) => document.getElementById(id).innerText.trim())),
    [en('letter.hint'), en('letter.ai'), en('letter.hides')], 'what is done, where the letter goes and what is hidden first are tied to the box');
  assert.equal(await letterStatus(page), '', 'the place for the message is on the page before it is needed, so a screen reader will say what is put in it');
  assert.equal(await letterBank(page), null, 'the reader chooses the bank: none is chosen for them');
  assert.equal(await letterBox(page), '');
  assert.equal(await focused(page), 'letter-h', 'the reader stays on the button that opened it');
  assert.deepEqual(await page.eval(() => ['letter-back', 'consent-letter', 'consent-letter-box'].map((id) => document.getElementById(id))), [null, null, null], 'it has no way back and no tick of its own');
  assert.equal(await page.eval(() => document.querySelector('#letter h2')), null, 'and no heading: the words on the button are its title');
  assert.deepEqual(await page.eval(() => [...document.querySelectorAll('.consent')].map((c) => c.id)), ['consent-question'], 'the page has one tick, under the question');
  assert.equal(await page.eval(() => document.getElementById('pictures') !== null && document.getElementById('question') !== null), true, 'the page around the box is still there');
  assert.deepEqual(await barButtons(page), BAR, 'the bar is as it was');
  assert.deepEqual(posted(page), [], 'nothing is sent until the button is pressed');
});

scene('a letter read: what it asks for in its own words, the document each is, what the documents say with where each passage comes from or that they do not mention it, a draft reply to copy; the letter and the bank stay, and the reader is taken to the reading', async (page) => {
  await openLetter(page);
  await readLetter(page, LETTER.found);
  await letterShown(page);
  assert.equal(await page.eval(() => document.getElementById('letter-result-h').innerText.trim()), en('letter.asks'));
  assert.deepEqual(await requestsShown(page), requestsAre(LETTERS.found, 'en'));
  // The passages of each request, one request at a time:
  for (const [i, r] of LETTERS.found.requests.entries()) {
    assert.deepEqual(await passagesShown(page, `#letter-requests > li:nth-child(${i + 1})`), r.passages.map((p) => passageView(p, 'en')), `request ${i + 1}: each passage as the server sent it, in its order, marked English, with its source`);
  }
  assert.deepEqual(await replyShown(page), { text: LETTERS.found.reply, lang: 'en', readOnly: true }, 'the draft is the server\'s, in English, in a box that can be copied from but not changed');
  assert.ok(has(await page.ax(), 'textbox', en('letter.reply')), 'the draft is a box named by its heading');
  assert.equal(await page.eval(() => document.getElementById('letter-reply').getAttribute('aria-describedby').split(' ').map((id) => document.getElementById(id).innerText.trim()).join()), en('letter.reply.hint'), 'and tied to what to do with it');
  assert.equal(await page.eval(() => document.getElementById('letter-hidden')), null, 'nothing was hidden, so nothing is said of it');
  assert.equal((await letterSays(page, 'letter-result')).includes(squash(en('hindi.fallback'))), false, 'on the English page there is no notice about English');
  assert.equal(await focused(page), 'letter-result-h', 'the reader is taken to the reading');
  assert.equal(await letterBox(page), LETTER.found, 'the letter is still in the box');
  assert.equal(await letterBank(page), 'sbi', 'and the bank is still chosen');
  assert.equal(await letterStatus(page), '', 'it no longer says it is reading');
  assert.equal(await letterBusy(page), false, 'and the button is available again');
  assert.equal(await letterMessage(page), null);
  assert.deepEqual(posted(page), ['/api/decode'], 'the server was given the letter, and nothing else');
});

scene('the letter goes to the server with the bank that was chosen and the words as written without the blanks at their ends, and nothing else', async (page) => {
  await openLetter(page);
  await page.eval(() => {
    const real = window.fetch;
    window.sent = [];
    window.fetch = (url, init) => { if (String(url).endsWith('/api/decode')) window.sent.push(JSON.parse(init.body)); return real(url, init); };
  });
  await readLetter(page, `  ${LETTER.nothing}\n\n`, 'icici');
  await letterShown(page);
  assert.deepEqual(await page.eval(() => window.sent), [{ letter: LETTER.nothing, bank: 'icici' }]);
});

scene('a letter with a long number in it is read, the page says how many were hidden before the letter went to the AI service, and the number is nowhere in the reading', async (page) => {
  await openLetter(page);
  await readLetter(page, LETTER.hidden);
  await letterShown(page);
  assert.equal(LETTERS.hidden.hidden, 1, 'the server hid the one number');
  assert.equal(await letterSays(page, 'letter-hidden'), squash(en('letter.hidden', { n: LETTERS.hidden.hidden })));
  assert.deepEqual(await requestsShown(page), requestsAre(LETTERS.hidden, 'en'));
  assert.equal((await page.eval(() => document.getElementById('letter-result').innerText + document.getElementById('letter-reply').value)).includes('7'.repeat(12)), false, 'the number is not in the reading or the draft');
});

scene('a letter that asks for nothing is not a failure: the page says so, shows no list and no draft, and says what the reader can do', async (page) => {
  await listenForBuzz(page);
  await openLetter(page);
  await readLetter(page, LETTER.nothing);
  await letterShown(page);
  assert.equal(await letterSays(page, 'letter-result'), squash(`${en('letter.asks')} ${en('letter.empty')}`));
  assert.deepEqual(await page.eval(() => ['letter-requests', 'letter-reply', 'letter-hidden', 'letter-error'].map((id) => document.getElementById(id))), [null, null, null, null]);
  assert.equal(await focused(page), 'letter-result-h');
  buzzedOnce(await buzzes(page), 'a letter that asks for nothing');
});

for (const [what, bank, words, key] of [['no bank chosen', null, LETTER.found, 'reject.no_bank'], ['nothing written', 'sbi', '', 'reject.empty'], ['only blanks written', 'sbi', '   ', 'reject.empty']]) {
  scene(`a letter the page turns back (${what}) is told so at once, with the reason, and nothing is asked of the server`, async (page) => {
    await listenForBuzz(page);
    await openLetter(page);
    await readLetter(page, words, bank);
    await letterMessageShown(page);
    assert.equal(await letterMessage(page), squash(`${en('error.rejected')} ${en(key)}`));
    assert.equal(await focused(page), 'letter-error-h', 'the reader is taken to the message');
    assert.equal(await letterBusy(page), false);
    assert.deepEqual(posted(page), [], 'nothing was sent, so nothing was spent');
    assert.deepEqual(await buzzes(page), [], `${what} is said on the spot, with no wait to end: no buzz`);

    await readLetter(page, LETTER.found);
    await letterShown(page);
    assert.equal(await letterMessage(page), null, 'the message goes when the letter is read');
    assert.deepEqual(posted(page), ['/api/decode']);
  });
}

scene('a letter longer than the server takes is turned back with the reason and the length it takes, and what was written and the bank are kept', async (page) => {
  const words = 'a'.repeat(MAX_LETTER + 1);
  await openLetter(page);
  await readLetter(page, words);
  await letterMessageShown(page);
  assert.equal(await letterMessage(page), squash(`${en('error.rejected')} ${en('reject.too_long', { max: MAX_LETTER })}`));
  assert.equal(await focused(page), 'letter-error-h', 'the reader is taken to the message');
  assert.equal(await letterBox(page), words, 'their letter is still in the box');
  assert.equal(await letterBank(page), 'sbi', 'and the bank is still chosen');
  assert.deepEqual(posted(page), ['/api/decode']);
}, REFUSED);

scene('a letter the server could not read is said so under the form, what was written is kept, nothing is shown for it, the phone buzzes once, and it can be read again', async (page) => {
  await listenForBuzz(page);
  await openLetter(page);
  await readLetter(page, LETTER.unusable);
  await letterMessageShown(page);
  assert.equal(await letterMessage(page), squash(en('error.decode_failed')));
  assert.equal(await focused(page), 'letter-error-h', 'the reader is taken to the message');
  assert.equal(await letterBox(page), LETTER.unusable, 'their letter is still in the box');
  assert.equal(await page.eval(() => document.getElementById('letter-result')), null, 'a failure is not a reading');
  assert.equal(await letterStatus(page), '', 'it no longer says it is reading');
  assert.equal(await letterBusy(page), false, 'and the button is available again');
  buzzedOnce(await buzzes(page), 'a letter that could not be read');

  await readLetter(page, LETTER.found);
  await letterShown(page);
  assert.equal(await letterMessage(page), null, 'the message goes when the next letter is read');
  assert.deepEqual(await requestsShown(page), requestsAre(LETTERS.found, 'en'));
}, { allow: ['status of 502 (Bad Gateway)'] });

scene('the phone buzzes once when a reading of a letter comes, and opening the box or choosing a bank buzzes nothing', async (page) => {
  await listenForBuzz(page);
  await openLetter(page);
  await page.click('#letter-bank input[value=hdfc]');
  await page.fill('#letter-input', LETTER.found);
  assert.deepEqual(await buzzes(page), [], 'opening the box, choosing a bank and writing buzz nothing');
  await page.click('#letter-bank input[value=sbi]');
  await agree(page, 'question');
  assert.deepEqual(await buzzes(page), [], 'ticking the box buzzes nothing either');
  await page.click('#letter-send');
  await letterShown(page);
  buzzedOnce(await buzzes(page), 'a reading');
});

for (const [what, url, key] of [['a minute', LETTER_MINUTE_CAP_URL, 'error.rate_limited'], ['a day', LETTER_DAY_CAP_URL, 'error.daily_limit']]) {
  scene(`a letter over the allowance for ${what} is turned back with the reason, in either language; the bank and the letter are kept, and it can be sent again`, async (page) => {
    await openLetter(page);
    await readLetter(page, LETTER.found);
    await letterShown(page);
    await readLetter(page, LETTER.nothing);
    await letterMessageShown(page);
    assert.equal(await letterMessage(page), squash(en(key)));
    assert.equal(await focused(page), 'letter-error-h', 'the reader is taken to the message');
    assert.equal(await letterBox(page), LETTER.nothing, 'their letter is still in the box');
    assert.equal(await letterBank(page), 'sbi');
    assert.equal(await page.eval(() => document.getElementById('letter-result')), null, 'the reading shown is always the one of the letter last sent');

    await page.choose('#lang', 'hi');
    assert.equal(await letterMessage(page), squash(hi(key)), 'a switch says it in Hindi');
    await page.choose('#lang', 'en');
    assert.equal(await letterMessage(page), squash(en(key)), 'and back in English');

    await page.click('#letter-send');
    await page.until('the third letter', () => performance.getEntriesByType('resource').filter((r) => r.name.endsWith('/api/decode')).length === 3);
    assert.deepEqual(posted(page), ['/api/decode', '/api/decode', '/api/decode']);
  }, { url, ...TOO_MANY });
}

scene('while a letter is read the page says so and keeps the button where it is, the box and the banks can not be changed, and pressing the button again sends nothing more', async (page) => {
  await openLetter(page);
  await holdRequests(page);
  await readLetter(page, LETTER.found);
  await page.until('the letter to be sent', () => window.held.length === 1);
  assert.equal(await letterStatus(page), en('letter.working'), 'it says it is reading');
  assert.equal(await letterBusy(page), true, 'the button is marked as not available');
  assert.equal(await focused(page), 'letter-send', 'and the reader is not moved off it');
  assert.equal(await letterBox(page), LETTER.found, 'the words stay in the box until the reading is in');
  assert.deepEqual(await page.eval(() => [document.getElementById('letter-input').readOnly, document.getElementById('letter-bank').disabled]), [true, true], 'and neither the words nor the bank can be changed meanwhile');

  await page.click('#letter-send');
  await settle(150);
  assert.equal(await heldNow(page), 1, 'a second press sends nothing more');

  await letGo(page);
  await letterShown(page);
  assert.equal(await letterStatus(page), '', 'the message goes when the reading comes');
  assert.equal(await letterBusy(page), false, 'and the button is available again');
  assert.deepEqual(await page.eval(() => [document.getElementById('letter-input').readOnly, document.getElementById('letter-bank').disabled]), [false, false]);
});

scene('the letter box can be used with the keyboard alone: Enter opens it, the bank with the arrow keys, the letter written, Enter on the button before the tick leads to the page\'s tick, the space bar ticks it, Enter on the button reads the letter', async (page) => {
  await page.focus('#letter-h');
  await page.key('Enter');
  await page.until('the letter box', () => document.getElementById('letter') !== null);
  assert.equal(await focused(page), 'letter-h', 'the reader stays on the button that opened it');
  await page.key('Tab');
  assert.equal(await focused(page), 'letter-bank-sbi', 'Tab goes into the box, to the banks');
  await page.key(' ');
  assert.equal(await letterBank(page), 'sbi', 'the space bar chooses the bank');
  await page.key('ArrowDown');
  assert.equal(await letterBank(page), 'hdfc', 'an arrow key moves to the next');
  await page.key('ArrowUp');
  await page.key('Tab');
  assert.equal(await focused(page), 'letter-input', 'Tab leaves the banks for the box');
  await page.type(LETTER.found);
  await page.key('Tab');
  assert.equal(await focused(page), 'letter-send');
  await page.key('Enter');
  assert.equal(await focused(page), 'consent-question-box', 'before the tick the button leads the reader to the tick, which is under the question');
  assert.deepEqual(posted(page), [], 'and sends nothing');
  await page.key(' ');
  assert.equal((await consentIn(page, 'question')).ticked, true, 'the space bar ticks it');
  const way = [];
  while (way.at(-1) !== 'letter-send' && way.length < 8) {
    await page.key('Tab');
    way.push(await focused(page));
  }
  assert.deepEqual(way, ['ask-send', 'letter-h', 'letter-bank-sbi', 'letter-input', 'letter-send'], 'Tab goes on in the order of the page, back to the button');
  await page.key('Enter');
  await letterShown(page);
  assert.equal(await focused(page), 'letter-result-h');
  assert.deepEqual(await requestsShown(page), requestsAre(LETTERS.found, 'en'));
});

scene('a request that is one long word is kept inside the screen in the letter box, at 320 px as well, and the letter is shown as it was written', async (page) => {
  await page.setViewport(320, 640, true);
  await openLetter(page);
  await readLetter(page, LETTER.word);
  await letterShown(page);
  assert.deepEqual(await requestsShown(page), requestsAre(LETTERS.word, 'en'));
  assert.equal(await page.eval(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth), true, 'the page is no wider than the screen');
});

scene('a letter written in Hindi is read like any other: its words as written and marked Hindi, the document named in the language of the page', async (page) => {
  await openLetter(page);
  await readLetter(page, LETTER.hindi);
  await letterShown(page);
  assert.deepEqual(await requestsShown(page), requestsAre(LETTERS.hindi, 'en', 'hi'));
});

scene('choosing Hindi draws the letter box in Hindi: its button, its words, the banks, the documents named in Hindi, the passages stay English and marked, with a notice; and it says nothing of the review of its Hindi', async (page) => {
  assert.ok((await page.ax()).some((n) => n.name === hi('letter.heading')), 'the button of the fold is in Hindi');
  await openLetter(page);
  const tree = await page.ax();
  assert.ok(has(tree, 'region', hi('letter.heading')) && has(tree, 'group', hi('letter.bank')) && has(tree, 'textbox', hi('letter.label')) && has(tree, 'button', hi('letter.send')), 'and so are the form, the question, the box and the button');
  const hindiMain = squash(await page.eval(() => document.getElementById('main').innerText));
  assert.deepEqual(LIMITS_SAID.filter((p) => p.test(hindiMain)).map(String), [], 'the page states no limit of the project, and no notice about its Hindi');
  await readLetter(page, LETTER.found);
  await letterShown(page);
  assert.equal(await page.eval(() => document.getElementById('letter-result-h').innerText.trim()), hi('letter.asks'));
  assert.deepEqual(await requestsShown(page), requestsAre(LETTERS.found, 'hi'));
  assert.deepEqual(await passagesShown(page, '#letter-requests > li:nth-child(1)'), LETTERS.found.requests[0].passages.map((p) => passageView(p, 'hi')));
  assert.ok((await letterSays(page, 'letter-result')).includes(squash(hi('hindi.fallback'))), 'it says some of the text is only in English');
  assert.deepEqual(await replyShown(page), { text: LETTERS.found.reply, lang: 'en', readOnly: true }, 'the draft stays English, marked so');
  assert.equal(await page.eval(() => document.getElementById('letter-reply').getAttribute('aria-describedby').split(' ').map((id) => document.getElementById(id).innerText.trim()).join()), hi('letter.reply.hint'));
}, where('/?lang=hi'));

scene('switching language with the letter box open draws it again in the new language, keeps it open, and keeps the bank, the letter, the reading and what is changed in the box', async (page) => {
  await openLetter(page);
  await readLetter(page, LETTER.found);
  await letterShown(page);
  await page.fill('#letter-input', `${LETTER.found} More words.`);
  await page.choose('#lang', 'hi');
  assert.equal(await letterIsOpen(page), true, 'the box is still open');
  assert.deepEqual(await requestsShown(page), requestsAre(LETTERS.found, 'hi'));
  assert.deepEqual(await passagesShown(page, '#letter-requests > li:nth-child(2)'), LETTERS.found.requests[1].passages.map((p) => passageView(p, 'hi')));
  assert.equal(await page.eval(() => document.getElementById('letter-h').innerText.trim()), hi('letter.heading'));
  assert.equal(await letterBox(page), `${LETTER.found} More words.`);
  assert.equal(await letterBank(page), 'sbi');
  await page.choose('#lang', 'en');
  assert.deepEqual(await requestsShown(page), requestsAre(LETTERS.found, 'en'));
  assert.equal((await letterSays(page, 'letter-result')).includes(squash(en('hindi.fallback'))), false, 'back in English the notice goes');
  assert.equal(await letterBox(page), `${LETTER.found} More words.`);
});

scene('closing the letter box keeps everything: the bank, the words and the reading stay for when it is opened again, the reader is on the button they pressed, and closing sends nothing', async (page) => {
  await words(page, 'my father died');
  await openLetter(page);
  await readLetter(page, LETTER.found);
  await letterShown(page);
  await page.fill('#letter-input', `${LETTER.found} More words.`);
  await closeLetter(page);
  assert.equal(await focused(page), 'letter-h', 'the reader is on the button they pressed');
  assert.equal(await page.eval(() => document.getElementById('situation').value), 'my father died', 'what they wrote above is still there');
  assert.deepEqual(posted(page), ['/api/decode'], 'closing it sent nothing');

  await openLetter(page);
  assert.equal(await letterBank(page), 'sbi');
  assert.equal(await letterBox(page), `${LETTER.found} More words.`);
  assert.deepEqual(await requestsShown(page), requestsAre(LETTERS.found, 'en'), 'the reading is still there');
});

scene('"Start again" with a letter in the box asks first, as on the page: keeping changes nothing, clearing gives the page as new and takes the letter and the reading with it', async (page) => {
  await openLetter(page);
  await readLetter(page, LETTER.found);
  await letterShown(page);
  await page.click('#again');
  assert.deepEqual(await asked(page), askedIn(en, 'confirm.clear', 'card.reset'), 'it asks, as it does for a page with something on it');
  await page.click('#confirm-keep');
  await answered(page);
  assert.equal(await focused(page), 'again', 'the reader is back on the button they pressed');
  assert.deepEqual([await letterBox(page), await letterBank(page), (await requestsShown(page)).length], [LETTER.found, 'sbi', 3], 'nothing was cleared');

  await page.click('#again');
  await page.click('#confirm-yes');
  await page.until('the page to start again', () => document.getElementById('pictures') !== null && document.getElementById('letter-box') !== null && !document.getElementById('letter-box').open && !document.querySelector('main').hasAttribute('aria-busy'));
  assert.equal(await page.eval(() => location.search), '?lang=en', 'in the language it was in');
  await openLetter(page);
  assert.deepEqual([await letterBox(page), await letterBank(page), await page.eval(() => document.getElementById('letter-result'))], ['', null, null], 'the letter went with the rest');
});

scene('"Start again" with nothing written in the letter box, only a bank chosen, only closes it and goes to the top: there is nothing to lose, so nothing is asked, and the bank is forgotten with the box', async (page) => {
  await openLetter(page);
  await page.click('#letter-bank input[value=hdfc]');
  await page.click('#again');
  await page.until('the box to close', () => !document.getElementById('letter-box').open);
  assert.equal(await asked(page), null);
  assert.deepEqual(await page.eval(() => [scrollY, document.activeElement.id]), [0, 'main'], 'at the top, on the page\'s main part');
  assert.deepEqual(posted(page), []);
  await openLetter(page);
  assert.equal(await letterBank(page), null, 'the bank went with the box');
});

scene('"Help" works with the letter box open and puts the reader back on its button, with the letter they were writing', async (page) => {
  await openLetter(page);
  await page.fill('#letter-input', 'half written');
  await page.click('#bar-help');
  await page.until('the box', () => document.getElementById('help') !== null);
  await page.click('#help-close');
  await page.until('the box to close', () => document.getElementById('help') === null);
  assert.equal(await focused(page), 'bar-help', 'the reader is back on the button they pressed');
  assert.equal(await letterBox(page), 'half written');
  assert.equal(await letterIsOpen(page), true, 'the letter box is still open');
});

scene('Listen reads the page as it does without the letter box: its fixed words only, never the box, a letter, a reading or what is written in it', async (page) => {
  await openLetter(page);
  await readLetter(page, LETTER.found);
  await letterShown(page);
  await page.fill('#letter-input', 'SECRET-WORDS half written');
  await page.click('#bar-listen');
  assert.deepEqual(await readOut(page), WORDS('en', EN_VOICE));
}, { speech: [EN_VOICE] });

scene('a reading that comes back after the reader closed the box is kept quietly and is there when they open it again: nothing buzzes, and nothing on the page moves meanwhile', async (page) => {
  await listenForBuzz(page);
  await openLetter(page);
  await holdRequests(page);
  await readLetter(page, LETTER.found);
  await page.until('the letter to be sent', () => window.held.length === 1);
  await closeLetter(page);
  await letGo(page);
  await settle();
  assert.deepEqual(await page.eval(() => [document.getElementById('letter-box').open, document.activeElement.id]), [false, 'letter-h'], 'the box is closed, and the reader is where they were');
  assert.deepEqual(await buzzes(page), [], 'a reading nobody is looking at buzzes nothing');
  await openLetter(page);
  assert.deepEqual(await requestsShown(page), requestsAre(LETTERS.found, 'en'), 'the reading is there');
  assert.equal(await letterStatus(page), '');
  assert.equal(await letterBusy(page), false);
});

scene('over the picture questions there is no letter box, and leaving them brings it back', async (page) => {
  assert.equal(await page.eval(() => document.getElementById('letter-box') !== null), true);
  await startPictures(page);
  assert.equal(await page.eval(() => document.getElementById('letter-box')), null, 'one view at a time');
  await page.click('#again');
  await page.until('the page', () => document.getElementById('flow') === null);
  assert.equal(await page.eval(() => document.getElementById('letter-box') !== null), true);
});

scene('the letter box has no microphone, even where the box for a question has one: what is read of a letter is what was written, not what was heard', async (page) => {
  await page.until('the voice control to have its answer', () => [...document.querySelectorAll('voice-input')].every((v) => v.dataset.phase !== 'checking'));
  assert.equal(await page.eval(() => document.querySelectorAll('voice-input').length), 1, 'the question has its microphone');
  await openLetter(page);
  assert.equal(await page.eval(() => document.querySelectorAll('voice-input').length), 1, 'and opening the letter box adds none');
  assert.equal(await page.eval(() => document.getElementById('letter-box').querySelector('voice-input')), null);
}, EXTRAS);

// What a reader on a poor connection meets: the letter box's code does not come. Blocking its address stands in for that, so this is not a scene (a scene is held to a page that has no failed load).
test('when the letter box\'s code does not come the reader is told the site could not be reached, taken to the message, and what they wrote is kept', async () => {
  const page = await browser.newPage();
  try {
    await page.before(fakeSpeech, []);
    await page.before(noWorkers);
    await page.goto(PAGE_URL);
    await pageReady(page);
    await page.cdp('Network.setBlockedURLs', { urls: ['*/static/letter-view.js'] });
    await words(page, 'my father died');
    await page.click('#letter-h');
    await page.until('the message', () => document.getElementById('problem') !== null);
    assert.equal(await problemSays(page), en('error.network'), 'it says the site could not be reached, and nothing more');
    assert.equal(await focused(page), 'problem-h', 'the reader is taken to the message');
    assert.equal(await page.eval(() => document.getElementById('situation').value), 'my father died', 'their words are still in the box');
    assert.equal(await page.eval(() => document.getElementById('letter')), null, 'no half a form');
    assert.equal(await letterIsOpen(page), false, 'and the box stays closed');
    assert.deepEqual(page.problems({ allow: ['ERR_BLOCKED_BY_CLIENT', 'request failed:  inspector'] }), [], 'the browser complained of nothing but the file that was blocked');
  } finally {
    await page.close();
  }
});

// ---- the tick-box (static/consent.js): the notice under each box that takes words says they go to a third-party AI service, and a box under the notice asks the reader to agree to that before
// the button sends anything. It is not ticked at any load of the page. One tick is a tick on every form of the page (the words to be read, a question, a letter: the letter box has no box of its own and
// uses the one under the question), and taking it away takes it from all of them. A press before the tick sends nothing, changes nothing (not the words, not the card, and it comes before the question about replacing answers), says so beside the box, buzzes
// nothing (the page answers on the spot, with no wait to end) and puts the reader on the box. The tick is the page's memory and goes with the page: nothing is kept in the browser, and nothing says the reader ticked it.
const consentIn = (page, where) => page.eval((w) => {
  const part = document.getElementById(`consent-${w}`);
  if (part === null) return null;
  const input = part.querySelector('input');
  return { type: input.type, id: input.id, ticked: input.checked, label: part.querySelector('label').innerText.trim(), described: input.getAttribute('aria-describedby'), status: part.querySelector('[role="status"]').innerText.trim() };
}, where);
const tickOf = (where) => `#consent-${where}-box`;
const FORMS = [
  { where: 'situation', notice: 'situation-ai', follows: 'situation-ai', what: 'the words to be read', words: TEXTS.found, send: '#read', posts: ['/api/intake'],
    open: typing, write: (page, words) => page.fill('#situation', words), kept: (page) => page.eval(() => document.getElementById('situation').value), arrived: theCard },
  { where: 'question', notice: 'question-ai', follows: 'question-ai', what: 'a question', words: ASK.found, send: '#ask-send', posts: ['/api/ask'],
    open: async () => {}, write: (page, words) => page.fill('#question', words), kept: questionIn, arrived: theAnswer },
];

for (const form of FORMS) {
  scene(`${form.what}: the box under the notice is not ticked at the start; a press before the tick sends nothing, says so beside the box, puts the reader on it and keeps what was written; after the tick the press sends`, async (page) => {
    await form.open(page);
    assert.deepEqual(await consentIn(page, form.where), {
      type: 'checkbox', id: `consent-${form.where}-box`, ticked: false, label: en('consent.label'), described: form.notice, status: '',
    }, 'a box to tick, with the words that say what is agreed to, described by the notice, and a place of its own for a message that is on the page empty from the start');
    assert.equal(await page.eval((id) => document.getElementById(id).nextElementSibling?.id, form.follows), `consent-${form.where}`, 'it is right under the notice');
    await listenForBuzz(page);
    await form.write(page, form.words);
    await page.click(form.send);
    assert.deepEqual(posted(page), [], 'nothing was sent');
    assert.equal((await consentIn(page, form.where)).status, en('consent.needed'), 'the page says why, beside the box');
    assert.equal(await focused(page), `consent-${form.where}-box`, 'and puts the reader on the box');
    assert.deepEqual(await buzzes(page), [], 'a press that was turned back is said on the spot, with no wait to end: no buzz');
    assert.equal(await form.kept(page), form.words, 'what was written is still in its box');
    assert.equal(await page.eval((id) => document.getElementById(id)?.getAttribute('aria-disabled') ?? null, form.send.slice(1)), null, 'the button is free');

    await page.click(tickOf(form.where));
    assert.deepEqual([(await consentIn(page, form.where)).ticked, (await consentIn(page, form.where)).status], [true, ''], 'ticking takes the message away');
    assert.deepEqual(posted(page), [], 'and sends nothing by itself');
    await page.click(form.send);
    await form.arrived(page);
    assert.deepEqual(posted(page), form.posts, 'the press after the tick sent it');
  });
}

scene('a letter pressed before the tick sends nothing, says so beside the page\'s box under the question, puts the reader on it and keeps the bank, the words and the open box; after the tick the press sends', async (page) => {
  await openLetter(page);
  await page.click('#letter-bank input[value=sbi]'); // the bank the scenes' fake reader has passages for
  await page.fill('#letter-input', LETTER.found);
  await listenForBuzz(page);
  await page.click('#letter-send');
  assert.deepEqual(posted(page), [], 'nothing was sent');
  assert.equal((await consentIn(page, 'question')).status, en('consent.needed'), 'the page says why, beside its box under the question');
  assert.equal(await focused(page), 'consent-question-box', 'and puts the reader on the box');
  assert.deepEqual(await buzzes(page), [], 'a press that was turned back is said on the spot, with no wait to end: no buzz');
  assert.deepEqual([await letterIsOpen(page), await letterBank(page), await letterBox(page)], [true, 'sbi', LETTER.found], 'the box is open, with the bank and the words as they were');
  assert.equal(await page.eval(() => document.getElementById('letter-send').getAttribute('aria-disabled')), null, 'the button is free');

  await page.click(tickOf('question'));
  assert.deepEqual([(await consentIn(page, 'question')).ticked, (await consentIn(page, 'question')).status], [true, ''], 'ticking takes the message away');
  assert.deepEqual(posted(page), [], 'and sends nothing by itself');
  await page.click('#letter-send');
  await letterShown(page);
  assert.deepEqual(posted(page), ['/api/decode'], 'the press after the tick sent it');
});

scene('one tick covers the page: the tick under the words to be read is the tick under the question, taking it away takes it from both, and the letter box has none of its own and goes with it', async (page) => {
  await typing(page);
  assert.deepEqual([(await consentIn(page, 'situation')).ticked, (await consentIn(page, 'question')).ticked], [false, false], 'neither is ticked at the start');
  await page.click(tickOf('situation'));
  assert.deepEqual([(await consentIn(page, 'situation')).ticked, (await consentIn(page, 'question')).ticked], [true, true], 'one tick is on both');
  await openLetter(page);
  assert.deepEqual(await page.eval(() => [...document.querySelectorAll('.consent')].map((c) => c.id)), ['consent-situation', 'consent-question'], 'the letter box brings no tick of its own');
  await page.click('#letter-bank input[value=sbi]');
  await page.fill('#letter-input', LETTER.found);
  await page.click('#letter-send');
  await letterShown(page);
  assert.deepEqual(posted(page), ['/api/decode'], 'the tick given under the words to be read stands for the letter');

  await page.click(tickOf('question'));
  assert.deepEqual([(await consentIn(page, 'situation')).ticked, (await consentIn(page, 'question')).ticked], [false, false], 'taken away under the question, it is gone from both');
  await page.click('#letter-send');
  assert.equal(await focused(page), 'consent-question-box', 'a press on the letter then leads to the box under the question');
  assert.equal((await consentIn(page, 'question')).status, en('consent.needed'));
  await page.fill('#situation', TEXTS.found);
  await page.click('#read');
  assert.equal((await consentIn(page, 'situation')).status, en('consent.needed'), 'and a press under the words to be read says why there');
  assert.deepEqual(posted(page), ['/api/decode'], 'and nothing more was sent');
});

scene('on a screen with the plan the page has one tick, under the question, and nothing else on it asks for one', async (page) => {
  await planFor(page);
  assert.deepEqual(await page.eval(() => [...document.querySelectorAll('.consent')].map((c) => c.id)), ['consent-question']);
}, EXTRAS);

scene('the tick is in the language of the page, and a switch of language keeps it', async (page) => {
  await typing(page);
  await page.click(tickOf('situation'));
  await page.choose('#lang', 'hi');
  const box = await consentIn(page, 'situation');
  assert.deepEqual([box.ticked, box.label], [true, hi('consent.label')], 'ticked, with its words in Hindi');
  await page.click(tickOf('situation'));
  await page.fill('#situation', TEXTS.found);
  await page.click('#read');
  assert.equal((await consentIn(page, 'situation')).status, hi('consent.needed'), 'the message is in Hindi');
  assert.deepEqual(posted(page), [], 'and nothing was sent');
  await page.choose('#lang', 'en');
  assert.deepEqual([(await consentIn(page, 'situation')).ticked, (await consentIn(page, 'situation')).label], [false, en('consent.label')], 'switched back, the box is as it was left, in English');
});

scene('the tick is the page\'s memory only: nothing is kept in the browser, and a page loaded again is not ticked', async (page) => {
  await typing(page);
  await page.click(tickOf('situation'));
  assert.deepEqual(await page.eval(() => ({ local: localStorage.length, session: sessionStorage.length, cookies: document.cookie })), { local: 0, session: 0, cookies: '' }, 'it is written nowhere');
  await page.goto(PAGE_URL);
  await pageReady(page);
  await typing(page);
  assert.deepEqual([(await consentIn(page, 'situation')).ticked, (await consentIn(page, 'question')).ticked], [false, false], 'the page loaded again starts as it did the first time');
});

// ---- the copy the browser keeps of the page's own files (static/floor.js asks for it once the page has loaded, app/sw.js is the worker that keeps it), so that the page opens when the
// connection has dropped. It holds the page's code, wording and styles, and nothing of the case. These scenes are the only ones whose browser has workers (`worker` in scene()).
// What the worker lists: the files it keeps, as addresses (the server writes the list into /sw.js).
const listed = async (origin) => JSON.parse(/^const FILES = (.*);$/m.exec(await (await fetch(`${origin}/sw.js`)).text())[1]);
// Waits until the worker has kept every file, removed the copies of older versions and taken over the page (it takes over last).
const copyKept = (page) => waitFor(() => page.eval(() => navigator.serviceWorker.controller !== null), 'the browser to keep its copy', 15000);
const VERSIONED = /^haqdaar-[0-9a-f]{16}$/;
const offline = (page) => page.cdp('Network.emulateNetworkConditions', { offline: true, latency: 0, downloadThroughput: -1, uploadThroughput: -1 });
const NO_CONNECTION = ['ERR_INTERNET_DISCONNECTED']; // what the browser logs for each request of the page's that the network cannot carry
const pageReady = (page) => page.until('the page to be ready', () => { const m = document.querySelector('main'); return m !== null && !m.hasAttribute('aria-busy'); });

// Puts a mark in the copy the browser holds of one of the two pages, so that a page that comes back marked is the copy's and nobody else's: the worker's own requests to the server
// are not held back by what the page is told about its connection, so a page that merely opened would prove nothing.
const MARK = 'from the copy';
const markCopy = (page, path) => page.eval(async (p, mark) => {
  const cache = await caches.open((await caches.keys())[0]);
  const kept = await cache.match(p, { ignoreVary: true });
  const headers = new Headers(kept.headers);
  headers.delete('content-encoding');
  headers.delete('content-length');
  await cache.put(p, new Response(`${await kept.text()}\n<!-- ${mark} -->`, { headers }));
}, path, MARK);
const fromCopy = (page) => page.eval((mark) => [...document.childNodes].some((n) => n.nodeType === Node.COMMENT_NODE && n.data.includes(mark)), MARK);

for (const [what, url] of [['the page', PAGE_URL], ['the page with every extra on', EXTRAS_URL]]) {
  scene(`the browser keeps a copy of ${what}'s own files, as the server sends them and named for the version, and nothing of the case`, async (page) => {
    await copyKept(page);
    const origin = new URL(url).origin;
    const files = await listed(origin);
    assert.ok(files.length >= 14 && files[0] === '/' && files[1] === '/privacy', `the list begins with the two pages and goes on with each file (${files.length} in all)`);
    const copies = () => page.eval(async () => {
      const found = {};
      for (const name of await caches.keys()) {
        const cache = await caches.open(name);
        found[name] = {};
        for (const request of await cache.keys()) found[name][new URL(request.url).pathname] = await (await cache.match(request, { ignoreVary: true })).text();
      }
      return found;
    });
    const kept = await copies();
    const [name, ...others] = Object.keys(kept);
    assert.ok(VERSIONED.test(name) && others.length === 0, `one copy, named for its version (${Object.keys(kept)})`);
    assert.deepEqual(Object.keys(kept[name]).sort(), [...files].sort(), 'it holds each file the worker lists, and nothing else');
    for (const [path, body] of Object.entries(kept[name])) assert.equal(body, await (await fetch(origin + path)).text(), `${path} is kept as the server sends it`);
    const needed = new Set(page.requests().map((r) => new URL(r.url).pathname).filter((p) => !p.startsWith('/api/') && p !== '/sw.js'));
    assert.deepEqual([...needed].filter((p) => !(p in kept[name])), [], 'every file the page itself asked for is in the copy');

    await planFor(page); // a case goes to the server and a plan comes back
    await page.goto(url); // and the page is opened again, through the worker, which leaves the server's own answers alone
    await pageReady(page);
    assert.deepEqual(Object.keys((await copies())[name]).filter((p) => p.startsWith('/api/')), [], 'nothing the page asks of the server, which is where the case goes, is kept');
    assert.deepEqual(await page.cookies(), [], 'no cookies');
    assert.deepEqual(await page.eval(async () => [localStorage.length, sessionStorage.length, (await indexedDB.databases()).length]), [0, 0, 0], 'nothing else is kept in the browser');

    await page.eval(async (n) => (await caches.open(n)).put('/static/favicon.svg', new Response('<svg xmlns="http://www.w3.org/2000/svg"><title>from the copy</title></svg>', { headers: { 'Content-Type': 'image/svg+xml' } })), name);
    assert.ok((await page.eval(async () => (await fetch('/static/favicon.svg')).text())).includes('from the copy'), 'a file the copy holds is answered from the copy, not asked of the server');
  }, { url, worker: true });
}

// With no connection the page the browser holds opens, and where it used to say that reading the words and answering questions were switched off (the page had asked the server what it
// can do and got no answer) it says that the site could not be reached. The example still fills in the card, which needs no connection; the plan asks for one.
for (const lang of ['en', 'hi']) {
  const say = (key) => t(key, lang);
  const home = new URL(`/?lang=${lang}`, PAGE_URL).href;
  scene(`with no connection the page opens from the copy and says the site could not be reached, where it said reading and questions were switched off (${lang})`, async (page) => {
    await copyKept(page);
    await markCopy(page, '/');
    await offline(page);
    await page.goto(home);
    await pageReady(page);
    assert.equal(await fromCopy(page), true, 'the page that opened is the copy\'s');
    const said = await page_says(page);
    assert.equal(said.split(squash(say('error.network'))).length - 1, 1, 'it says the site could not be reached once, where the questions would be asked');
    assert.equal(await page.eval(() => document.getElementById('words')), null, 'and has no way to the words, which need the site');
    for (const key of ['error.ask_unavailable']) assert.equal(said.includes(squash(say(key))), false, `and not "${key}", which says the site has switched them off`);
    await example(page);
    await page.until('the details card', () => document.querySelector('form#card') !== null);
    assert.equal(await page.eval(() => document.getElementById('card-h') === document.activeElement), true, 'the example still fills in the card');
  }, { url: home, worker: true, allow: NO_CONNECTION });
}

const PRIVACY = new URL('/privacy', PAGE_URL).href;
scene('with no connection the privacy page opens from the copy too, and says what the copy is', async (page) => {
  await copyKept(page);
  await markCopy(page, '/privacy');
  await offline(page);
  await page.goto(PRIVACY);
  await pageReady(page);
  assert.equal(await fromCopy(page), true, 'the page that opened is the copy\'s');
  assert.ok((await page_says(page)).includes(squash(en('privacy.keeps.copy'))), 'and it says what the copy is');
}, { url: PRIVACY, worker: true });

scene('the copy of an older version is removed when the new one takes over, and a cache that is not the page\'s is left alone', async (page) => {
  await copyKept(page);
  const names = (await page.eval(() => caches.keys())).sort();
  assert.equal(names.length, 2, `the older copy is gone and the other cache is not (${names})`);
  assert.ok(VERSIONED.test(names[0]) && names[1] === 'other-thing', `what is left is this version's copy and the other cache (${names})`);
}, { worker: true, before: () => { caches.open('haqdaar-older'); caches.open('other-thing'); } });

// A file changed on the server reaches a browser that holds the old copy. Opening the page is what makes the browser ask the server for the worker again, and the worker's own text changes
// with any file it keeps, so the browser installs the new worker: it keeps the new files beside the old, and then replaces the old copy at once. The page that found the change was
// shown the old files; the next one is shown the new ones.
scene('a page that has changed on the server replaces the old copy the browser holds', async (page) => {
  await copyKept(page);
  const [first] = await page.eval(() => caches.keys());
  const file = join(UPDATE_DIR, 'favicon.svg');
  const before = readFileSync(file, 'utf8');
  const second = 'the second version';
  const kept = () => page.eval(async () => (await fetch('/static/favicon.svg')).text());
  assert.equal(await kept(), before, 'the copy begins as the file is');
  writeFileSync(file, before.replace('</svg>', `<!-- ${second} --></svg>`));
  await page.goto(UPDATE_URL);
  const [name, ...left] = await waitFor(async () => {
    const names = await page.eval(() => caches.keys());
    return names.length === 1 && names[0] !== first ? names : null;
  }, 'the new copy to take over from the old', 15000);
  assert.ok(VERSIONED.test(name) && left.length === 0, `one copy is left, named for the new version (${name})`);
  assert.ok((await kept()).includes(second), 'and it holds the changed file');
  await page.goto(UPDATE_URL);
  await pageReady(page);
  assert.ok((await kept()).includes(second), 'the next visit is shown the changed file');
}, { url: UPDATE_URL, worker: true });

// The page, driven in a real headless browser (see cdp.mjs) against the real app with fake model clients.
// app/test_browser.py serves the app and runs this file, with PAGE_URL (intake and Q&A on), BARE_URL (no model at all), BROWSER, READ_TEXTS
// (as JSON: the texts the fake intake model has a reading for, by name), ASK_TEXTS (the questions the fake Q&A model has passages for, by name)
// and ASK_ANSWERS (what the app answers to each of those it can answer, as its API sends it). EXTRAS_URL is the app with every extra switched on
// (a fake voice transcriber and a scripted copilot that always asks the rules about a dispute, then says COPILOT_SENTENCE); NO_MODEL_URL is the
// same with no model for reading words or for questions, and no copilot. MINUTE_CAP_URL and DAY_CAP_URL are PAGE_URL's app with an allowance of one call
// to the model for each address, for a minute and for a day.
// NAVIGATOR_SHOTS=<folder> saves a full-page screenshot of every scene, for looking at.
// Not named *.test.mjs on purpose: it needs a server and a browser, so a plain `node --test` leaves it alone.
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { launch } from './cdp.mjs';
import { MAX_TEXT, SAMPLE, blankValues, buildDraft, draftToValues, valuesFromFormData } from '../../static/card.js';
import { HINDI_REVIEWED, t } from '../../static/strings.js';
import { TEXT as COPILOT_TEXT } from '../../static/extras/copilot/strings.js';
import { fmtDate, resultView } from '../../static/view.js';

const { PAGE_URL, BARE_URL, EXTRAS_URL, NO_MODEL_URL, MINUTE_CAP_URL, DAY_CAP_URL, COPILOT_SENTENCE, BROWSER, NAVIGATOR_SHOTS, READ_TEXTS, ASK_TEXTS, ASK_ANSWERS } = process.env;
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
const useHelpers = (page) => page.eval(`window.a11y = (${HELPERS})()`);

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
      // (a quote on the card is the person's own words, in whatever language they wrote; the names of a service and the passbook's own phrase are proper names, which WCAG 3.1.2 leaves unmarked)
      const bare = said.replace(/Amazon Web Services|Amazon Bedrock|Amazon|Either or Survivor/g, '');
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
      const style = getComputedStyle(el);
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

/** One scene: a fresh page in a fresh browser context, opened at `url` and given time to ask the server what it can do;
 *  whatever the browser complained about fails it, except what `allow` names (the browser logs a refusal from the server as a failed load).
 *  Wherever the scene ends, no stray word is written on the page, and it holds up for a reader who cannot see it, has no mouse or sees poorly. */
function scene(name, fn, { url = PAGE_URL, allow = [] } = {}) {
  test(name, async () => {
    const page = await browser.newPage();
    try {
      await page.goto(url);
      await page.until('the page to be ready', () => { const m = document.querySelector('main'); return m !== null && !m.hasAttribute('aria-busy'); });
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

scene('the page opens with its purpose, its notices and the three ways to start', async (page) => {
  assert.equal(await page.eval(() => document.title), en('app.title'));
  assert.equal(await page.eval(() => document.documentElement.lang), 'en');

  const tree = await page.ax();
  const named = (role, name) => tree.some((n) => n.role === role && n.name === name);
  assert.deepEqual(tree.filter((n) => n.role === 'heading' && n.props.level === 1).map((n) => n.name), [en('app.title')], 'one top heading');

  const said = squash(await page.eval(() => document.body.innerText));
  for (const key of ['app.purpose', 'app.scope', 'app.how', 'app.nosave', 'app.notice.guide', 'app.notice.affiliation', 'app.notice.privacy']) {
    assert.ok(said.includes(squash(en(key))), `the page does not say ${key}`);
  }

  assert.ok(named('textbox', en('intake.label')), 'the box for the situation, named by its label');
  for (const key of ['intake.read', 'intake.sample', 'intake.manual']) assert.ok(named('button', en(key)), `the button ${key}`);
  assert.ok(named('combobox', en('lang.label')), 'the language choice');
  assert.ok(named('link', en('nav.skip')), 'the skip link');

  const origin = new URL(PAGE_URL).origin;
  assert.deepEqual(page.requests().filter((r) => new URL(r.url).origin !== origin), [], 'everything comes from the page\'s own server');
  assert.deepEqual(await page.cookies(), [], 'no cookies');
  assert.equal(await page.eval(() => localStorage.length + sessionStorage.length), 0, 'nothing kept in the browser');
});

const has = (tree, role, name) => tree.some((n) => n.role === role && n.name === name);

scene('an example fills in the details card, says it is invented, and moves you to it', async (page) => {
  assert.equal(await page.eval(() => document.querySelector('form#card')), null, 'no details card before one of the three ways is used');
  await page.click('#sample');
  await page.until('the details card', () => document.querySelector('form#card') !== null);

  assert.equal(await page.eval(() => document.querySelector('#situation').value), SAMPLE.text, 'the example text is in the box');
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
  await page.click('#sample');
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

scene('an answer you change loses the words you wrote behind it, and the others keep theirs', async (page) => {
  await page.click('#sample');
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
  await page.click('#sample');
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

scene('a plan goes away as soon as an answer it was worked out from is changed', async (page) => {
  await planFor(page);
  await page.click(byId('/will/yes'));
  assert.equal(await planShown(page), false, 'a plan for the old answers is not left standing under the new ones');
});

scene('starting again with the example takes the old plan away', async (page) => {
  await planFor(page);
  await page.click('#sample');
  assert.equal(await planShown(page), false);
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
// A source mark is a space and a bracketed number; what a line says without them is its own words.
const unmarked = (s) => s?.replace(/ \[\d+\]/g, '');
// Each condition is one line: its own words, then how sure it is, and not the other word.
function checkConditions(where, found, expected) {
  for (const c of expected) {
    const now = en(`status.${c.status}`);
    assert.equal(unmarked(itemAbout(found, c.text.en)), squash(`${c.text.en} ${now}`), `${where}: "${c.text.en}" says "${now}"`);
  }
}

scene('each plan says what its limit is, and whether the bank or only the RBI set the figure', async (page) => {
  await planFor(page);
  for (const [i, plan] of FIXTURE.plans.entries()) {
    const said = await blockSaid(page, `plan-${i}`);
    const th = plan.threshold;
    for (const part of [en('threshold.label'), '₹15,00,000', en(`basis.${th.basis}`), th.text.en]) assert.ok(said.includes(squash(part)), `plan ${i + 1} says: ${part}`);
    const other = th.basis === 'bank_stated' ? 'rbi_floor' : 'bank_stated';
    assert.ok(!said.includes(squash(en(`basis.${other}`))), `plan ${i + 1} does not claim the figure is ${other}`);
    const check = await itemsUnder(page, `plan-${i}`, en('group.check'));
    for (const n of plan.notes) assert.ok(itemAbout(check, n.text.en), `plan ${i + 1}: "${n.kind}" is listed as something to check with the bank`);
    assert.deepEqual(await groupHeadings(page, `plan-${i}`, 4), expectedGroups(plan.notes), `plan ${i + 1}: a heading for each group of notes it has, and none for a group it has none in`);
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
    const check = await itemsUnder(page, branchId(i, j), en('group.check'));
    for (const n of b.notes) assert.ok(itemAbout(check, n.text.en), `${where}: "${n.kind}" is listed as something to check with the bank`);
    assert.deepEqual(await groupHeadings(page, branchId(i, j), 5), expectedGroups(b.notes), `${where}: a heading for each group of notes it has, and none for a group it has none in`);
  }
});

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

  await page.click('#sample');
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
  for (const key of ['result.several', 'threshold.label', 'branch.packages']) assert.ok(!said.includes(squash(en(key))), `says nothing of "${en(key)}": there is no choice of route, no limit and no set of documents`);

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

  await page.click('#sample');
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
  assert.ok((await blockSaid(page, 'plan-0')).includes(squash(en('threshold.label'))), 'the first account shows its limit');
  assert.ok(!(await blockSaid(page, 'plan-1')).includes(squash(en('threshold.label'))), 'the second has no limit to show');
  assert.ok(itemAbout(await itemsUnder(page, 'plan-1', en('group.check')), result.plans[1].notes[0].text.en), 'what could not be worked out is listed as something to check with the bank');
  assert.deepEqual(await groupHeadings(page, 'plan-1', 4), [en('group.check')], 'under the one heading it needs');
  assert.deepEqual(await page.eval(() => [...document.querySelectorAll('#result [id$="-sources"]')].map((x) => x.id)), ['plan-0-sources'],
    'a list of sources for the account that has routes, and none for the one that rests on none');
});

scene('a product the person also had, which this page does not cover, is named in the plan, above the accounts', async (page) => {
  const withLocker = structuredClone(SAMPLE.draft);
  withLocker.out_of_scope = ['locker'];
  const note = (await engineSays(withLocker)).notes.find((n) => n.kind === 'out_of_scope');
  assert.ok(note, 'the engine says what the guidance does not cover');

  await page.click('#sample');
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

// What a plan has to put marks on, in the order they stand (view.js numbers in this order): its limit, its notes, then for each route the route as a whole,
// its conditions, its documents (its own, then the sets) and its notes. Words with no source have no mark.
function claimsOf(plan) {
  const docs = (groups) => groups.flatMap((g) => g.items.flatMap((it) => it.docs));
  const said = (d) => `${d.label.text} ${en('doc.name')} ${d.name}`;
  return [
    plan.threshold && { says: plan.threshold.text.text, refs: plan.threshold.refs },
    ...plan.notes.map((n) => ({ says: n.text.text, refs: n.refs })),
    ...plan.branches.flatMap((b) => [
      { says: `${en('sources.heading')}:`, refs: b.refs },
      ...b.conditions.map((c) => ({ says: c.text.text, refs: c.refs })),
      ...[...docs(b.needs), ...b.packages.flatMap(docs)].map((d) => ({ says: said(d), refs: d.refs })),
      ...b.notes.map((n) => ({ says: n.text.text, refs: n.refs })),
    ]),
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
    const first = FIXTURE.plans[i].threshold.citations[0];
    assert.ok(listed[0].startsWith(squash(`${first.source_title}, ${first.locator}`)), `${where}: and the first is what its limit rests on first`);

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
      const own = await page.eval((r) => { const p = document.getElementById(r).nextElementSibling; return p?.matches('p.route-sources') ? p.textContent.replace(/\s+/g, ' ').trim() : null; }, branchId(i, j));
      assert.equal(own, `${en('sources.heading')}: ${marked(b.refs)}`, `${where}, route ${j + 1}: says under its heading which sources the whole route rests on`);
    }
    const langs = await page.eval((r) => [...document.getElementById(r).parentElement.querySelectorAll('.src-title, .src-locator')].map((x) => x.lang), `plan-${i}`);
    assert.deepEqual(langs, plan.sources.flatMap(() => ['en', 'en']), `${where}: a source's title and place in it are marked as English`);
  }

  const names = new Set(view.plans.flatMap((p) => p.sources.map((s) => en('ref.label', { n: s.n }))));
  const shown = view.plans.reduce((sum, p) => sum + claimsOf(p).reduce((k, c) => k + c.refs.length, 0), 0);
  assert.equal((await page.ax()).filter((n) => n.role === 'link' && names.has(n.name)).length, shown, 'every mark is a link with a name');
  assert.equal(await page.eval(() => document.getElementById('result-sources') !== null), false, 'no list for the whole case when nothing said about it rests on a source');
  await page.click('#result a.ref');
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

scene('a note about the whole case that rests on sources has them listed and numbered, above the accounts', async (page) => {
  const said = 'The two sources give different figures.';
  const result = structuredClone(FIXTURE);
  result.notes.push({ kind: 'sources_differ', text: { en: said }, citations: FIXTURE.plans[0].threshold.citations });
  const view = resultView(result, 'en', DOC_INFO);
  assert.equal(view.noticeSources.length, 2, 'the note rests on two sources');
  await renderedIn(page, result, 'en');

  const listed = await page.eval(() => [...document.querySelectorAll('ol[aria-labelledby="result-sources"] > li')].map((li) => li.innerText.replace(/\s+/g, ' ').trim()));
  assert.deepEqual(listed, view.noticeSources.map(noted), 'lists the two sources, once each');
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
// The example filled in and its details card in front of the reader; then the same with an answer the engine does not cover, submitted.
async function exampleCard(page) {
  await page.click('#sample');
  await page.until('the details card', () => document.querySelector('form#card') !== null);
}
async function submitUncovered(page) {
  await exampleCard(page);
  await page.click(byId('/will/yes'));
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
  asked.will = 'yes';
  const refusal = await engineSays(asked);
  assert.equal(refusal.error, 'not_covered', 'the engine does not cover the example with a will');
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
  await page.click(byId('/will/no'));
  assert.equal(await problemShown(page), false, 'the message was about the old answers');
}, REFUSED);

scene('starting again with the example takes the message away', async (page) => {
  await submitUncovered(page);
  await page.click('#sample');
  assert.equal(await problemShown(page), false, 'the example is a new start');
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
  await page.click(byId('/will/yes')); // an answer the engine does not cover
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

// The notice that the Hindi has not been reviewed shows on a Hindi page exactly while HINDI_REVIEWED in static/strings.js is false (web_tests/strings.test.mjs pins the flag).
scene('choosing Hindi puts the page in Hindi, with the notice about its review only while it is not reviewed; choosing English puts the English back', async (page) => {
  await page.choose('#lang', 'hi');
  assert.deepEqual(await page.eval(() => ({ html: document.documentElement.lang, title: document.title, chosen: document.getElementById('lang').value })),
    { html: 'hi', title: hi('app.title'), chosen: 'hi' }, 'the page says it is Hindi, in its title too, and the choice shows what was chosen');
  assert.ok((await page.ax()).some((n) => n.role === 'heading' && n.name === hi('app.title') && n.props.level === 1), 'the main heading is Hindi');
  const said = await page_says(page);
  const at = (s) => said.indexOf(squash(s));
  assert.equal(at(hi('hindi.unreviewed')) >= 0, !HINDI_REVIEWED, 'the notice that the Hindi has not been reviewed shows exactly while it has not been');
  assert.ok(at(hi('app.purpose')) >= 0, 'the Hindi words of the page are there');
  assert.equal(at(en('app.purpose')), -1, 'no English is left in the words of the page');
  assert.equal(await focused(page), 'lang', 'the reader is left on the control they used');

  await page.choose('#lang', 'en');
  assert.deepEqual(await page.eval(() => ({ html: document.documentElement.lang, title: document.title, chosen: document.getElementById('lang').value })),
    { html: 'en', title: en('app.title'), chosen: 'en' }, 'and back to English');
  const back = await page_says(page);
  assert.ok(back.includes(squash(en('app.purpose'))), 'the English words are back');
  assert.equal(back.includes(squash(hi('hindi.unreviewed'))) || back.includes(squash(en('hindi.unreviewed'))), false, 'still with no notice about the Hindi');
  assert.equal(await focused(page), 'lang', 'the reader is still on the control they used');
});

scene('switching the language keeps what was typed and every answer on the card, and the words behind the answers that were not changed', async (page) => {
  await exampleCard(page);
  await page.fill('#situation', 'my own words');
  await page.choose(byId('/accounts/0/bank'), 'icici');
  const answers = () => page.eval(() => [...new FormData(document.querySelector('form#card'))]);
  const quoted = (pointer) => page.eval((p) => document.querySelector(`[data-pointer="${p}"]`)?.checkVisibility() ?? false, pointer);
  const others = Object.keys(SAMPLE.draft.evidence).filter((p) => p !== '/accounts/0/bank');
  const before = await answers();
  assert.equal(await quoted('/accounts/0/bank'), false, 'to start with, the changed answer shows no words behind it');

  for (const lang of ['hi', 'en']) {
    await page.choose('#lang', lang);
    assert.equal(await page.eval(() => document.getElementById('card-h').textContent), t('card.heading', lang), `${lang}: the card is in the language chosen`);
    assert.equal(await page.eval(() => document.getElementById('situation').value), 'my own words', `${lang}: what was typed is kept`);
    assert.deepEqual(await answers(), before, `${lang}: every answer on the card is as it was, the changed one too`);
    assert.equal(await quoted('/accounts/0/bank'), false, `${lang}: the changed answer does not get the words behind the old one back`);
    for (const p of others) assert.equal(await quoted(p), true, `${lang}: ${p} keeps the words written behind it`);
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

// "Fill in the answers myself": the card with nothing answered on it, for a person who would rather not describe the case in words, and the only way on
// when no model reads the words. A card already on the page is the reader's own to change, so it is left as it is.
const answersOn = (page) => page.eval(() => [...new FormData(document.querySelector('form#card'))]);
const valuesOf = (entries) => { const fd = new FormData(); for (const [name, value] of entries) fd.append(name, value); return valuesFromFormData(fd); };

scene('with no model on the server, the answers can be filled in by hand, from a card with nothing answered on it, and a plan comes back', async (page) => {
  assert.equal(has(await page.ax(), 'button', en('intake.read')), false, 'there is no button that asks a model to read the words');
  assert.equal(await page.eval(() => document.querySelector('form#card')), null, 'no details card to start with');
  await page.click('#manual');
  await page.until('the details card', () => document.querySelector('form#card') !== null);

  assert.equal(await focused(page), 'card-h', 'the reader is taken to the card');
  assert.deepEqual(valuesOf(await answersOn(page)), blankValues(), 'nothing is answered for them');
  assert.equal(await page.eval(() => document.querySelectorAll('form#card .quote').length), 0, 'no words are shown behind an answer');
  assert.equal(squash(await page.eval(() => document.body.innerText)).includes(squash(en('sample.note'))), false, 'and it does not say the case is an example');

  await page.choose(byId('/accounts/0/bank'), 'sbi');
  await page.choose(byId('/accounts/0/kind'), 'savings');
  for (const id of ['/accounts/0/holders/single', '/accounts/0/nominee/no', '/claimant_role/legal_heir', '/will/no', '/dispute/no', '/restraining_order/no']) await page.click(byId(id));
  await page.click('#submit');
  await page.until('the plan', () => document.querySelector('#result') !== null);
  assert.ok(has(await page.ax(), 'heading', titleOf({ bank: 'sbi', kind: 'savings' }, 0)), 'a plan for the account that was filled in');
  assert.deepEqual(posted(page), ['/api/case', '/api/route'], 'the server was asked for the case and then the route, and nothing else');
}, { url: BARE_URL });

scene('asking to fill the answers in by hand while a card is on the page leaves the card as it is, and takes you to it', async (page) => {
  await exampleCard(page);
  await page.choose(byId('/accounts/0/bank'), 'icici');
  await page.click(byId('/will/yes'));
  const quotes = () => page.eval(() => [...document.querySelectorAll('form#card .quote')].map((q) => [q.dataset.pointer, q.checkVisibility()]));
  const [answers, quoted] = [await answersOn(page), await quotes()];
  await page.eval(() => document.getElementById('situation').focus()); // anywhere but the card

  await page.click('#manual');
  assert.equal(await focused(page), 'card-h', 'the reader is taken to the card');
  assert.deepEqual(await answersOn(page), answers, 'every answer is as it was, the ones changed included');
  assert.deepEqual(await quotes(), quoted, 'and so are the words shown behind the answers');
  assert.ok(squash(await page.eval(() => document.body.innerText)).includes(squash(en('sample.note'))), 'it is still the example, and says so');
  assert.deepEqual(posted(page), [], 'nothing was asked of the server');
});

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
async function readThe(page, text) {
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
  assert.equal(await page.eval(() => document.getElementById('situation').value), TEXTS.found, 'their words are still in the box');
  assert.equal((await page_says(page)).includes(squash(en('sample.note'))), false, 'it is not said to be the example');
  assert.equal(await notices(page), null, 'nothing was left unread, so there is nothing to check');
  assert.equal(await reading(page), '', 'it no longer says it is reading');
  assert.equal(await readBusy(page), false, 'and the button is available again');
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

scene('when the words cannot be read the reader is told so, keeps what they wrote, and can fill the card in by hand', async (page) => {
  await readThe(page, TEXTS.unusable);
  await theMessage(page);
  assert.equal(await problemSays(page), squash(en('error.intake_failed')));
  assert.equal(await focused(page), 'problem-h', 'the reader is taken to the message');
  assert.equal(await page.eval(() => document.querySelector('form#card')), null, 'there is no card');
  assert.equal(await page.eval(() => document.getElementById('situation').value), TEXTS.unusable, 'their words are still in the box');
  assert.equal(await reading(page), '', 'it no longer says it is reading');
  assert.equal(await readBusy(page), false, 'and the button is available again');
  assert.deepEqual(posted(page), ['/api/intake']);
  await page.click('#manual');
  await theCard(page);
  assert.deepEqual(valuesOf(await answersOn(page)), blankValues(), 'the card can still be filled in by hand');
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
  assert.equal(await reading(page), '', 'the message goes when the card comes');
  assert.equal(await readBusy(page), false, 'and the button is available again');
});

scene('a reading that comes back after the reader has moved on to the example is not shown', async (page) => {
  await holdRequests(page);
  await readThe(page, TEXTS.found);
  await page.until('the words to be sent', () => window.held.length === 1);
  await page.click('#sample');
  await theCard(page);
  assert.equal(await reading(page), '', 'the example ends the reading');
  const before = await answersOn(page);
  await letGo(page);
  await settle();
  assert.deepEqual(await answersOn(page), before, 'the late reading changes nothing');
  assert.equal(await notices(page), null);
  assert.equal(await reading(page), '');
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
  assert.equal(await reading(page), '');
  assert.equal(await focused(page), 'card-h');
});

// "Ask about the documents": a question goes to the server, and what comes back is shown as the documents' own words with where each comes from, or as
// the plain statement that the documents do not say, or as what went wrong. Nothing is sent until the button is pressed, and the answer is for the
// question as it was sent. `asking` is the place the page keeps for saying it is looking (null: no such place, '': it is there and empty).
const asking = (page) => page.eval(() => { const el = document.getElementById('asking'); return el === null ? null : el.innerText.trim(); });
const askBusy = (page) => page.eval(() => document.getElementById('ask-send').getAttribute('aria-disabled') === 'true');
const questionIn = (page) => page.eval(() => document.getElementById('question').value);
async function askThe(page, question) {
  await page.fill('#question', question);
  await page.click('#ask-send');
}
const theAnswer = (page) => page.until('the answer', () => document.getElementById('answer') !== null);
const answerShown = (page) => page.eval(() => document.getElementById('answer') !== null);
const answerSays = (page) => page.eval(() => document.getElementById('answer').innerText.replace(/\s+/g, ' ').trim());
const answerHeading = (page) => page.eval(() => document.getElementById('answer-h').innerText.trim());
const passagesShown = (page) => page.eval(() => [...document.querySelectorAll('#answer figure')].map((f) => ({
  text: f.querySelector('blockquote').innerText.replace(/\s+/g, ' ').trim(),
  lang: f.querySelector('blockquote').lang,
  source: f.querySelector('figcaption').innerText.replace(/\s+/g, ' ').trim(),
  sourceLang: f.querySelector('figcaption [lang]')?.lang,
})));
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

  scene(`words read over the allowance for ${what} are turned back with the reason, in either language; their words are kept and the card can still be filled in by hand`, async (page) => {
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

    await page.click('#manual');
    await theCard(page);
    assert.deepEqual(valuesOf(await answersOn(page)), blankValues(), 'the card can still be filled in by hand');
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
    assert.ok((await page_says(page)).includes(squash(t('app.purpose', lang))), 'and says what it is for in that language');
  }, where(`/?lang=${asked}`));
}

// What the privacy page says, in order. app.notice.* are the main page's own words, said again where they matter.
const PRIVACY_PARTS = ['what', 'send', 'keeps', 'terms', 'contact'];
const PRIVACY_SAYS = ['privacy.what.heading', 'privacy.what.body', 'privacy.what.operator', 'privacy.what.age', 'privacy.send.heading', 'privacy.send.body', 'app.notice.privacy', 'privacy.send.screen',
  'privacy.send.theirs', 'privacy.send.voice', 'privacy.keeps.heading', 'privacy.keeps.nothing', 'privacy.keeps.logs', 'privacy.keeps.counts', 'privacy.keeps.host', 'privacy.terms.heading', 'privacy.terms.sources',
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
  assert.equal(said.includes(squash(hi('hindi.unreviewed'))) || said.includes(squash(en('hindi.unreviewed'))), lang === 'hi' && !HINDI_REVIEWED, 'the notice about the Hindi shows on the Hindi page, and only while the Hindi has not been reviewed');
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
scene('the privacy page opens in Hindi when its address asks for it, with the notice about the Hindi only while it is not reviewed', (page) => privacyIn(page, 'hi'), where('/privacy?lang=hi'));
scene('the privacy page opens in English when its address asks for a language the page does not have', (page) => privacyIn(page, 'en'), where('/privacy?lang=fr'));

scene('the privacy page changes its language in place, leaves the reader on the control they used, and its way back follows the language', async (page) => {
  await page.choose('#lang', 'hi');
  await privacyIn(page, 'hi');
  assert.equal(await focused(page), 'lang', 'the reader is left on the control they used');
  await page.choose('#lang', 'en');
  await privacyIn(page, 'en');
  assert.equal(await focused(page), 'lang', 'and is still on it');
}, where('/privacy'));

// ---- the extras, wired into the page. The three that work from the plan sit between it and the questions; the voice control sits with the words.
const EXTRAS = { url: EXTRAS_URL };
const FROM_THE_PLAN = ['counter-sheet-link', 'gather-list', 'case-copilot'];
const hiddenNow = (page, tag) => page.eval((n) => document.querySelector(n)?.hidden ?? null, tag); // null: no such element on the page
const hiddenAll = (page) => Promise.all(FROM_THE_PLAN.map((tag) => hiddenNow(page, tag)));
const copilotNotice = (page) => page.eval(() => document.querySelector('case-copilot p[id$="-ai"]').textContent); // where the question goes
const follows = (page, first, second) => page.eval((a, b) => Boolean(document.querySelector(a).compareDocumentPosition(document.querySelector(b)) & Node.DOCUMENT_POSITION_FOLLOWING), first, second);
const caseFor = async (draft) => (await fetch(new URL('/api/case', PAGE_URL), { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(buildDraft(draftToValues(draft)).draft) })).json();
const hear = (page, text) => page.eval((s) => document.querySelector('voice-input').dispatchEvent(new CustomEvent('voice-transcript', { detail: { text: s }, bubbles: true, composed: true })), text);
const boxHolds = (page) => page.eval(() => document.getElementById('situation').value);

scene('with the extras on, the counter sheet link, the gathering list and the copilot wait, hidden, for a plan, then sit between it and the questions', async (page) => {
  assert.deepEqual(await hiddenAll(page), [true, true, true], 'no plan yet: there is nothing to make a sheet or a list from');
  await planFor(page);
  assert.deepEqual(await hiddenAll(page), [false, false, false], 'a plan: all three show');
  assert.ok(await follows(page, '#outcome', 'counter-sheet-link') && await follows(page, 'counter-sheet-link', 'gather-list')
    && await follows(page, 'gather-list', 'case-copilot') && await follows(page, 'case-copilot', '#ask-h'), 'after the plan and before the questions, in that order');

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

scene('changing an answer, or starting again, takes the plan away from the counter sheet link, the gathering list and the copilot, and they hide', async (page) => {
  const held = () => page.eval(() => [document.querySelector('counter-sheet-link').case, document.querySelector('counter-sheet-link').result,
    document.querySelector('gather-list').result, document.querySelector('case-copilot').case]);
  await planFor(page);
  await page.click(byId('/will/yes'));
  assert.deepEqual(await hiddenAll(page), [true, true, true]);
  assert.deepEqual(await held(), [null, null, null, null], 'none of them keeps the old case or plan');

  await planFor(page);
  assert.deepEqual(await hiddenAll(page), [false, false, false], 'the next plan brings them back');
  await page.click('#sample');
  assert.deepEqual(await hiddenAll(page), [true, true, true]);
  assert.deepEqual(await held(), [null, null, null, null]);
}, EXTRAS);

scene('a case the engine does not cover leaves no sheet link, list or copilot under its message', async (page) => {
  await submitUncovered(page);
  assert.deepEqual(await hiddenAll(page), [true, true, true]);
}, { ...EXTRAS, ...REFUSED });

scene('the copilot on the page asks the rules about the person\'s own case, and shows what its answer changed', async (page) => {
  await planFor(page);
  assert.equal(await copilotNotice(page), COPILOT_TEXT.ai.en, 'before anything is asked, the panel says the question goes to a third-party AI service');
  await page.fill('case-copilot textarea', 'What if someone disputes the claim?');
  await page.click('case-copilot button');
  await page.until('the reply', () => document.querySelector('case-copilot .cc-turn') !== null);
  const said = squash(await page.eval(() => document.querySelector('case-copilot .cc-turns').innerText));
  assert.ok(said.includes('Was: No. Now: Yes.'), 'the rules were asked about this case, where nobody disputes the claim');
  assert.ok(said.includes(squash(COPILOT_SENTENCE)), 'and the model\'s sentence is shown');
  assert.ok(posted(page).includes('/api/copilot'));
}, EXTRAS);

scene('choosing Hindi gives every extra the page\'s language and takes nothing from them; the copilot is not started over', async (page) => {
  const langs = () => page.eval((tags) => tags.map((n) => document.querySelector(n).lang), [...FROM_THE_PLAN, 'voice-input']);
  await planFor(page);
  await page.fill('case-copilot textarea', 'What if someone disputes the claim?');
  assert.deepEqual(await langs(), ['en', 'en', 'en', 'en']);

  await page.choose('#lang', 'hi');
  assert.deepEqual(await langs(), ['hi', 'hi', 'hi', 'hi']);
  assert.equal(await copilotNotice(page), COPILOT_TEXT.ai.hi, 'and the copilot\'s notice about the AI service is in Hindi too');
  assert.deepEqual(await hiddenAll(page), [false, false, false], 'the plan is still there, so are they');
  assert.equal(await page.eval(() => document.querySelector('counter-sheet-link').case !== null), true, 'with the case');
  assert.equal(await page.eval(() => document.querySelector('case-copilot textarea').value), 'What if someone disputes the claim?', 'and what was being written to the copilot');

  await page.choose('#lang', 'en');
  assert.deepEqual(await langs(), ['en', 'en', 'en', 'en']);
}, EXTRAS);

scene('words the voice control hears go into the box after what is there, are kept across a language switch, and are read only when Read is pressed', async (page) => {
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
  await page.click('#read');
  await page.until('the details card', () => document.querySelector('form#card') !== null);
  assert.deepEqual(posted(page), ['/api/intake'], 'the words went to be read, once');
}, EXTRAS);

scene('with no extra switched on, the page has none of them and asks for none of their files', async (page) => {
  assert.equal(await page.eval((tags) => tags.some((n) => document.querySelector(n) !== null), [...FROM_THE_PLAN, 'voice-input', 'what-if-panel']), false);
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
  await page.fill('case-copilot textarea', 'What if someone disputes the claim?');
  await page.click('case-copilot button');
  await page.until('the reply', () => document.querySelector('case-copilot .cc-turn') !== null);
  await page.click('gather-list button');
  assert.deepEqual(await keyboard(page), [], NO_MOUSE);
}, EXTRAS);

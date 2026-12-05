// The case copilot panel in a real browser: real key presses, real focus, the real stylesheet, and the real question route with the
// demo server's stand-in rules and stand-in model behind it. Where a test needs a reply the stand-in never gives (a 429, a bad body,
// markup), it holds the request and answers it itself. Run it through extras/copilot/test_browser.py, which starts the demo server and
// sets the two variables below. Expected texts are written out by hand, except the paragraphs of plain prose (the intro, and the AI and
// privacy notes in Hindi), which come from strings.js (strings.test.mjs pins those).
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { isDeepStrictEqual } from 'node:util';
import { readFileSync } from 'node:fs';
import { launch, sleep, waitFor } from '../../voice/browser_tests/cdp.mjs';
import { TEXT, say } from '../../../static/extras/copilot/strings.js';

const { COPILOT_BROWSER, COPILOT_DEMO_URL } = process.env;
for (const [name, value] of Object.entries({ COPILOT_BROWSER, COPILOT_DEMO_URL })) {
  assert.ok(value, `${name} is not set; run this through extras/copilot/test_browser.py`);
}
const ORIGIN = new URL(COPILOT_DEMO_URL).origin;
// The only things the page may ask for: its own files and the stored samples (GET), and the question route (POST).
const OWN_PATH = /^\/(static\/extras\/copilot\/[a-z0-9-]+\.(js|css|html)|demo\/fixtures\.json|favicon\.ico)$/;
const ROUTE = '/api/copilot';

let page;
before(async () => {
  page = await launch(COPILOT_BROWSER);
  await page.before(`(${installProbes})()`);
});
after(() => page?.close());

const CASE = JSON.parse(readFileSync(new URL('../../../contract/fixtures/two_banks_no_nominee.case.json', import.meta.url), 'utf8'));

const Q_WILL = 'What if there was a will?';
const Q_OTHER = 'How long will this take?';
const Q_NUMBER = 'My number is 123456789012';
const Q_HINDI = 'अगर वसीयत होती तो?';
const MARKUP = '<img src=x onerror="window.__pwned=1">';

const RBI = 'Reserve Bank of India (Commercial Banks - Responsible Business Conduct) Directions, 2025, RBI/2025-26/170 (Updated as on October 1, 2026), para 290, as of 2026-10-01';
const SBI = 'State Bank of India, Revised Deceased Claim Forms for Deposits and Safe Deposit Lockers (Annex I-A to I-E)';

// What a person reads for the stand-in's answer to Q_WILL, line by line (a list item's marker is not text).
const WILL_TURN = [
  'You asked',
  Q_WILL,
  'Change 1',
  'Answers changed for this question',
  'About the case: Did the person leave a Will? Was: No. Now: Yes.',
  'What changed',
  'State Bank of India, Savings account',
  "Routes dropped: Legal heirs, amount above the bank's limit",
  'Documents dropped: Bond of surety from a third party (The bank may ask for this); Succession Certificate (Required)',
  'Sources',
  RBI,
  `${SBI}, Annex I-B, title, as of 2025-12-18`,
  `${SBI}, Annex I-B, para 6 (documents attached), as of 2025-12-18`,
  `${SBI}, Annex I-C, title, as of 2025-12-18`,
  `${SBI}, Annex I-C, footnote * (surety), as of 2025-12-18`,
  'In this demo, which uses made-up rules, assuming a will drops one route for the SBI savings account.',
  'This summary was written automatically and has not been reviewed. What the rules found is shown above.',
];
const NOT_CHECKED_TURN = [
  'You asked',
  Q_OTHER,
  'No change to your answers was checked for this question. Try asking what would change if one of your answers were different.',
];
const WAITING = 'Checking the rules for your question…';
const REPLY_SHOWN = 'The reply is shown below.';

// A reply the route could never send, with markup in every place a text could come from.
const HOSTILE = {
  answered: true,
  scenarios: [
    {
      assumed: [{ fact: MARKUP, account_id: null, from: MARKUP, to: MARKUP }],
      diff: {
        accounts: [
          {
            account_id: 'a<b>1',
            bank: '<b>bank</b>',
            kind: '<i>kind</i>',
            routes: { added: [MARKUP], removed: [] },
            docs: { added: [{ key: '<script>window.__pwned=2</script>', needs: ['<u>need</u>'] }], removed: [] },
          },
        ],
      },
      citations: [{ passage_id: 'x', source_title: MARKUP, locator: MARKUP, as_of: MARKUP }],
    },
  ],
  explanation: MARKUP,
};

// The reply to "are these rules current?": the route lists the day each source was last checked in its own words and drops the model's.
// The demo's stand-in model never asks for it, so the tests that need it hold the request and answer it themselves.
const Q_CURRENT = 'Are these rules current?';
const CHECKED = [
  { title: SBI, text: { en: "Checked 2026-12-03: still in the bank's file.", hi: '2026-12-03 को जाँचा गया: ये शब्द अब भी बैंक की फ़ाइल में हैं।' } },
  { title: 'RBI 170MD', text: { en: "Checked by hand 2026-12-03: same words as the bank's file.", hi: '2026-12-03 को हाथ से जाँचा गया: शब्द बैंक की फ़ाइल जैसे ही हैं।' } },
  { title: 'ICICI Bank, Annex 1', text: { en: 'No recent check on record.', hi: 'हाल की कोई जाँच दर्ज नहीं है।' } },
];
const CHECKED_REPLY = { answered: true, scenarios: [], freshness: CHECKED, explanation: null };
const LIMIT_EN = 'A check shows the quoted words were in the file that day. It does not show that nothing else changed.';
const CHECKED_TURN = [
  'You asked',
  Q_CURRENT,
  'When the sources were last checked',
  `${SBI}: Checked 2026-12-03: still in the bank's file.`,
  "RBI 170MD: Checked by hand 2026-12-03: same words as the bank's file.",
  'ICICI Bank, Annex 1: No recent check on record.',
  LIMIT_EN,
];
const CHECKED_TURN_HI = [
  'आपने पूछा',
  Q_CURRENT,
  'स्रोतों की पिछली जाँच कब हुई',
  `${SBI}: 2026-12-03 को जाँचा गया: ये शब्द अब भी बैंक की फ़ाइल में हैं।`,
  'RBI 170MD: 2026-12-03 को हाथ से जाँचा गया: शब्द बैंक की फ़ाइल जैसे ही हैं।',
  'ICICI Bank, Annex 1: हाल की कोई जाँच दर्ज नहीं है।',
  'जाँच बस इतना दिखाती है कि उस दिन ये शब्द फ़ाइल में थे। इससे यह नहीं पता चलता कि और कुछ नहीं बदला।',
];

// ---- the page side: probes installed before every page ----

// Runs inside the page, so it uses nothing from this file.
function installProbes() {
  const seen = (node) => node.getClientRects().length > 0;
  const nameOf = (node) => node.labels?.[0]?.textContent ?? node.textContent;
  const channels = (css) => css.match(/[\d.]+/g).map(Number);
  const linear = (v) => (v / 255 <= 0.04045 ? v / 255 / 12.92 : ((v / 255 + 0.055) / 1.055) ** 2.4);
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

  // The contrast of every piece of text on show in the panel against what is behind it, and how many were measured.
  window.__contrast = () => {
    const root = document.querySelector('case-copilot');
    const low = [];
    let checked = 0;
    for (const node of root.querySelectorAll('*')) {
      const writes = ['SELECT', 'TEXTAREA'].includes(node.tagName) || [...node.childNodes].some((c) => c.nodeType === Node.TEXT_NODE && c.textContent.trim());
      if (!writes || !seen(node) || node.disabled) continue;
      checked++;
      const ratio = ratioOf(luminance(channels(getComputedStyle(node).color)), luminance(behind(node)));
      if (ratio < 4.5) low.push({ text: (node.value ?? node.textContent).trim().slice(0, 40), ratio: rounded(ratio) });
    }
    return { checked, low };
  };

  // The focus ring of the element inside the panel that has focus, against what is behind it; null when nothing in the panel has focus.
  window.__ring = () => {
    const root = document.querySelector('case-copilot');
    const focused = root.contains(document.activeElement) ? document.activeElement : null;
    if (!focused) return null;
    const style = getComputedStyle(focused);
    const [r, g, b, alpha = 1] = channels(style.outlineColor);
    const drawn = alpha === 1 && style.outlineStyle !== 'none' && parseFloat(style.outlineWidth) > 0;
    return { ratio: drawn ? rounded(ratioOf(luminance([r, g, b]), luminance(behind(focused.parentElement)))) : 1 };
  };

  // What a person sees, read by structure and never by class name.
  window.__view = () => {
    const panel = document.querySelector('case-copilot');
    const text = (node) => node?.textContent ?? null;
    const textarea = panel.querySelector('textarea');
    const [ask, again] = [...panel.querySelectorAll('button')];
    const ai = panel.querySelector('p[id$="-ai"]');
    const privacy = panel.querySelector('p[id$="-privacy"]');
    const draft = privacy?.nextElementSibling;
    const list = panel.querySelector('ol');
    const box = panel.querySelector('input[type=checkbox]');
    const active = document.activeElement;
    return {
      shown: seen(panel),
      lang: panel.getAttribute('lang'),
      title: text(panel.querySelector('h2')),
      intro: text(panel.querySelector('h2 + p')),
      ai: text(ai),
      privacy: text(privacy),
      // What the question box is described by, read by the ids it names, so a note it does not name is not counted.
      describedBy: (textarea.getAttribute('aria-describedby') ?? '').split(' ').map((id) => text(document.getElementById(id))),
      draftNotice: draft && seen(draft) ? text(draft) : null,
      label: text(textarea.labels?.[0]),
      // The box a person ticks before the question goes to the AI service, and what it is described by.
      agree: box && seen(box)
        ? { ticked: box.checked, label: text(box.labels?.[0]), describedBy: (box.getAttribute('aria-describedby') ?? '').split(' ').map((id) => text(document.getElementById(id))) }
        : null,
      draft: textarea.value,
      readOnly: textarea.readOnly,
      ask: { text: text(ask), disabled: ask.getAttribute('aria-disabled') === 'true' },
      again: text(again),
      status: text(panel.querySelector('[role=status]')),
      headings: [...panel.querySelectorAll('h2,h3,h4,h5')].map((h) => `${h.localName} ${h.textContent}`),
      turns: list && seen(list) ? [...list.children].map((li) => li.innerText.split('\n').map((s) => s.trim()).filter(Boolean)) : [],
      focus: active && active !== panel && panel.contains(active) ? { tag: active.localName, name: nameOf(active) } : null,
    };
  };
}

// ---- this side: moves, reading, waiting, and the checks every test ends with ----

const inPage = (fn) => (...args) => page.eval(`(${fn})(...${JSON.stringify(args)})`);
// The demo page's own controls.
const pick = inPage((selector, value) => {
  const s = document.querySelector(selector);
  s.value = value;
  s.dispatchEvent(new Event('change', { bubbles: true }));
});
const focusQuestion = () => page.eval("document.querySelector('case-copilot textarea').focus()");
const clickStartAgain = () => page.eval("document.querySelectorAll('case-copilot button')[1].click()");

const view = () => page.eval('__view()');
// The person's question and the model's summary, each with the language it is marked as; and the documents' own titles in the lists of sources, which are marked as English.
const marks = () => page.eval("[...document.querySelectorAll('case-copilot .cc-turn > p:not(.cc-note)')].map((p) => [p.textContent, p.getAttribute('lang')])");
const titles = () => page.eval("[...document.querySelectorAll('case-copilot .cc-scenario li > span[lang=en]')].map((s) => s.textContent)");
const only = (now, expected) => Object.fromEntries(Object.keys(expected).map((k) => [k, now[k]]));

// Waits until the named parts of the page equal what is expected; on a timeout, fails with a readable difference.
async function shows(expected, ms = 3000) {
  try {
    await waitFor(async () => isDeepStrictEqual(only(await view(), expected), expected), `the panel to show ${Object.keys(expected).join(', ')}`, ms);
  } catch (error) {
    assert.deepEqual(only(await view(), expected), expected);
    throw error;
  }
}
async function open() {
  await page.goto(COPILOT_DEMO_URL);
  if (!(await page.eval("Boolean(customElements.get('case-copilot'))"))) {
    const status = await page.eval("performance.getEntriesByType('navigation')[0]?.responseStatus ?? null");
    assert.fail(`<case-copilot> was never defined; the page answered ${status} and reported ${JSON.stringify(page.problems())}`);
  }
  // The load event can fire before the demo script's top-level await has ended.
  await page.until("document.querySelector('#sample-case')?.options.length > 0", 'the demo page to load its samples', 4000);
  await page.until("document.querySelector('case-copilot')?.case != null", 'the demo page to give the panel a case', 4000);
}
// A person's way of asking: focus the question, type it, Tab to the tick box and press Space if it is not ticked, Tab to Ask, press Enter.
// The route's answer is held until the test lets it go.
async function ask(text) {
  await page.intercept(`*${ROUTE}`);
  if (text) {
    await focusQuestion();
    await page.type(text);
  }
  await page.key('Tab');
  if (!(await view()).agree.ticked) await page.key('Space');
  await page.key('Tab');
  await page.key('Enter');
  return page.held(ROUTE);
}
// The text on show is readable and the focus ring, if something in the panel has focus, can be seen. True when a ring was measured.
async function readable(minimum) {
  const { checked, low } = await page.eval('__contrast()');
  assert.ok(checked >= minimum, `only ${checked} pieces of text were measured, expected at least ${minimum}`);
  assert.deepEqual(low, []);
  const ring = await page.eval('__ring()');
  if (ring) assert.ok(ring.ratio >= 3, `the focus ring is ${ring.ratio}:1`);
  return ring !== null;
}
async function leavesNoTrace() {
  const kept = await page.eval(`(async () => ({
    local: localStorage.length,
    session: sessionStorage.length,
    cookie: document.cookie,
    databases: (await indexedDB.databases()).length,
    caches: (typeof caches === 'undefined' ? [] : await caches.keys()).length,
  }))()`);
  assert.deepEqual(kept, { local: 0, session: 0, cookie: '', databases: 0, caches: 0 });
  assert.deepEqual(await page.cookies(), []);
}
// No script error, no console warning, and nothing asked for beyond the panel's own files and the question route, which is only ever
// POSTed to, with a JSON body and no credentials.
function finish() {
  assert.deepEqual(page.problems(), []);
  for (const r of page.requests()) {
    const u = new URL(r.url);
    assert.equal(u.origin, ORIGIN, `a request left the demo origin: ${r.url}`);
    if (r.method === 'POST') {
      assert.equal(u.pathname, ROUTE);
      assert.equal(r.headers['content-type'], 'application/json');
      assert.equal(r.headers.authorization, undefined);
    } else {
      assert.equal(r.method, 'GET');
      assert.match(u.pathname, OWN_PATH, `a request for something that is not the panel's own: ${r.url}`);
    }
  }
}
const posts = () => page.requests().filter((r) => r.method === 'POST');

// ---- the tests ----

const AI_EN = 'Your question and your answers about the case are sent to a third-party AI service. It picks which answers to change and writes a short summary. The rules decide what changes.';
const PRIVACY_EN = 'Please do not write names, account numbers, Aadhaar, PAN or phone numbers.';
const AGREE_EN = 'I agree that my question and my answers about the case are sent to a third-party AI service.';
const TICK_FIRST_EN = 'Tick the box first. Until you do, nothing is sent.';
const FIRST = {
  shown: true,
  lang: 'en',
  title: 'Ask about your case',
  intro: say(TEXT, 'intro', 'en'),
  ai: AI_EN,
  privacy: PRIVACY_EN,
  describedBy: [AI_EN, PRIVACY_EN],
  draftNotice: null,
  label: 'Your question',
  agree: { ticked: false, label: AGREE_EN, describedBy: [AI_EN] },
  draft: '',
  readOnly: false,
  ask: { text: 'Ask', disabled: true },
  again: 'Start again',
  status: '',
  headings: ['h2 Ask about your case'],
  turns: [],
  focus: null,
};

test('the demo page opens on its first sample: English, readable, the box not ticked, Ask dimmed but reachable, nothing kept', async () => {
  await open();
  await shows(FIRST);
  assert.equal(await readable(7), false);
  // The tick box comes right after the question. Ask is dimmed while there is nothing to ask, but it stays in the tab order; pressing it sends nothing.
  await focusQuestion();
  await page.key('Tab');
  await shows({ focus: { tag: 'input', name: AGREE_EN } });
  await page.key('Tab');
  await shows({ focus: { tag: 'button', name: 'Ask' } });
  assert.equal(await readable(6), true);
  await page.key('Enter');
  await sleep(200);
  assert.deepEqual(posts(), []);
  await shows({ status: '', turns: [] });
  await leavesNoTrace();
  finish();
});

test('a question asked before the tick sends nothing, says why and puts focus on the box; ticking takes the message away, and then the same question goes out', async () => {
  await open();
  await page.intercept(`*${ROUTE}`);
  await focusQuestion();
  await page.type(Q_WILL);
  await shows({ ask: { text: 'Ask', disabled: false } }); // not dimmed: a press says what is missing
  await page.key('Tab');
  await page.key('Tab');
  await page.key('Enter');
  await shows({ status: TICK_FIRST_EN, draft: Q_WILL, readOnly: false, turns: [], focus: { tag: 'input', name: AGREE_EN }, agree: { ticked: false, label: AGREE_EN, describedBy: [AI_EN] } });
  assert.equal(await readable(8), true, 'the message and the focus ring on the box can be seen');
  await sleep(200);
  assert.deepEqual(posts(), []);
  await page.key('Space');
  await shows({ status: '', draft: Q_WILL, agree: { ticked: true, label: AGREE_EN, describedBy: [AI_EN] } });
  await sleep(200);
  assert.deepEqual(posts(), [], 'ticking sends nothing by itself');
  await page.key('Tab');
  await page.key('Enter');
  const held = await page.held(ROUTE);
  assert.equal(JSON.parse(held.body).question, Q_WILL);
  await held.release();
  await shows({ status: REPLY_SHOWN, turns: [WILL_TURN] });
  // Taking the tick back stops the next question; the answer already shown stays.
  await focusQuestion();
  await page.key('Tab');
  await page.key('Space');
  await shows({ agree: { ticked: false, label: AGREE_EN, describedBy: [AI_EN] } });
  await focusQuestion();
  await page.type(Q_OTHER);
  await page.key('Tab');
  await page.key('Tab');
  await page.key('Enter');
  await shows({ status: TICK_FIRST_EN, draft: Q_OTHER, turns: [WILL_TURN], agree: { ticked: false, label: AGREE_EN, describedBy: [AI_EN] } });
  assert.equal(posts().length, 1);
  await page.reset();
  await leavesNoTrace();
  finish();
});

test("a question about a will gets the stand-in's answer in full; a second question carries the first", async () => {
  await open();
  const first = await ask(Q_WILL);
  await shows({ status: WAITING, readOnly: true, ask: { text: 'Ask', disabled: true }, draft: Q_WILL });
  assert.deepEqual(JSON.parse(first.body), { case: CASE, question: Q_WILL, lang: 'en', history: [] });
  await first.release();
  await shows({
    status: REPLY_SHOWN,
    draft: '',
    readOnly: false,
    ask: { text: 'Ask', disabled: true },
    turns: [WILL_TURN],
    headings: ['h2 Ask about your case', 'h3 You asked', 'h4 Change 1', 'h5 Answers changed for this question', 'h5 What changed', 'h5 Sources'],
  });
  assert.deepEqual((await marks()).map(([, lang]) => lang), ['en', 'en'], 'the question and the summary are marked as the English they are written in');
  assert.equal((await marks())[0][0], Q_WILL);
  assert.equal((await titles()).length, 5, 'each of the five sources has its title marked as English');
  assert.equal((await titles())[0], RBI.replace(', as of 2026-10-01', ''), 'the mark is on the title and the place, and the date after it is left to the page');
  assert.equal(await readable(20), true);

  const second = await ask(Q_OTHER);
  const sent = JSON.parse(second.body);
  assert.equal(sent.question, Q_OTHER);
  assert.deepEqual(sent.history.map((h) => h.role), ['user', 'assistant']);
  assert.equal(sent.history[0].text, Q_WILL);
  await second.release();
  await shows({ status: REPLY_SHOWN, turns: [WILL_TURN, NOT_CHECKED_TURN] });

  await clickStartAgain();
  await shows({ status: '', draft: '', turns: [] });
  assert.equal((await view()).agree.ticked, true, 'the tick is the person\'s, so starting again does not take it back');
  await page.reset();
  await leavesNoTrace();
  finish();
});

test('a question with a number in it is refused by the route; the page says so and keeps the draft', async () => {
  await open();
  const held = await ask(Q_NUMBER);
  await held.release();
  await shows({
    status: 'Please remove names and account, Aadhaar, PAN and phone numbers, then ask again.',
    draft: Q_NUMBER,
    readOnly: false,
    ask: { text: 'Ask', disabled: false },
    turns: [],
  });
  await page.reset();
  finish();
});

test('a 429 with Retry-After tells the person how long to wait, and the draft stays', async () => {
  await open();
  const held = await ask(Q_WILL);
  await held.answer(429, { error: { code: 'rate_limited', message: 'Slow down.' } }, { 'Retry-After': '7' });
  await shows({
    status: 'Too many questions. Please wait a little before asking again. Try again in 7 seconds.',
    draft: Q_WILL,
    readOnly: false,
    turns: [],
  });
  await page.reset();
  finish();
});

test('no reply in time: the page says so, gives up on the request and keeps the draft', async () => {
  await open();
  await page.eval("document.querySelector('case-copilot').setAttribute('timeout-ms', '300')");
  await ask(Q_WILL);
  await shows({ status: 'No result arrived in time. The page is as it was.', draft: Q_WILL, readOnly: false, ask: { text: 'Ask', disabled: false }, turns: [] }, 3000);
  const [sent] = posts();
  // The status text and the browser's report of the abort are separate signals; the report can come a few tens of ms later.
  await waitFor(() => page.aborted().includes(sent.id), 'the browser to report the request as aborted');
  await page.reset();
});

test('a reply of another shape is not shown, and markup inside a reply is only ever text', async () => {
  await open();
  const bad = await ask(Q_WILL);
  await bad.answer(200, { answered: true, scenarios: [] });
  await shows({ status: 'Something went wrong. Please try again.', draft: Q_WILL, turns: [] });

  await focusQuestion();
  await page.key('Tab'); // the tick box, still ticked
  await page.key('Tab');
  await page.key('Enter');
  const hostile = await page.held(ROUTE);
  await hostile.answer(200, HOSTILE);
  await waitFor(async () => (await view()).turns.length === 1, 'the hostile reply to be shown');
  const lines = (await view()).turns[0];
  assert.ok(lines.some((line) => line.includes('<img src=x')), `the markup was not shown as text: ${JSON.stringify(lines)}`);
  assert.equal(await page.eval('window.__pwned'), undefined);
  assert.equal(await page.eval("document.querySelectorAll('case-copilot ol img, case-copilot ol script, case-copilot ol b, case-copilot ol i, case-copilot ol u').length"), 0);
  await page.reset();
  finish();
});

test('a reply that lists the days the sources were checked shows each source with its day and the limit of a check, in the language asked, and no summary', async () => {
  await open();
  const held = await ask(Q_CURRENT);
  await held.answer(200, CHECKED_REPLY);
  await shows({
    status: REPLY_SHOWN,
    draft: '',
    readOnly: false,
    turns: [CHECKED_TURN],
    headings: ['h2 Ask about your case', 'h3 You asked', 'h4 When the sources were last checked'],
  });
  assert.equal(await readable(10), true);
  // a source's title is the document's own English one, so it says so; the line after it is in the language asked
  assert.deepEqual(await page.eval("[...document.querySelectorAll('case-copilot .cc-turn li span')].map((s) => s.getAttribute('lang'))"), ['en', 'en', 'en']);

  await pick('#panel-lang', 'hi');
  await shows({
    lang: 'hi',
    status: say(TEXT, 'answered', 'hi'),
    turns: [CHECKED_TURN_HI],
    headings: ['h2 अपने मामले के बारे में पूछें', 'h3 आपने पूछा', 'h4 स्रोतों की पिछली जाँच कब हुई'],
  });
  await readable(10);

  // the note the next question carries holds no day, and no word that says anything is current
  await pick('#panel-lang', 'en');
  const second = await ask(Q_OTHER);
  assert.deepEqual(JSON.parse(second.body).history, [
    { role: 'user', text: Q_CURRENT },
    { role: 'assistant', text: 'The days the sources were last checked were listed.' },
  ]);
  await second.release();
  await shows({ status: REPLY_SHOWN, turns: [CHECKED_TURN, NOT_CHECKED_TURN] });
  await page.reset();
  await leavesNoTrace();
  finish();
});

test("a list of days beside a scenario shows both, and a list with the model's words beside it is not shown at all", async () => {
  await open();
  const both = await ask(Q_WILL);
  await both.answer(200, { ...HOSTILE, explanation: null, freshness: CHECKED }); // the scenario is the hostile one: only its place in the turn matters here
  await waitFor(async () => (await view()).turns.length === 1, 'the reply with a scenario and a list to be shown');
  const [lines] = (await view()).turns;
  assert.ok(lines.includes('Change 1') && lines.includes('When the sources were last checked'), JSON.stringify(lines));
  assert.ok(lines.indexOf('Change 1') < lines.indexOf('When the sources were last checked'), 'the list comes after what the rules found');
  assert.ok(!lines.includes(say(TEXT, 'automated', 'en')), 'no summary, so no note that it was written automatically');

  const words = await ask(Q_CURRENT);
  await words.answer(200, { answered: true, scenarios: [], freshness: CHECKED, explanation: 'Everything is current.' });
  await shows({ status: 'Something went wrong. Please try again.', draft: Q_CURRENT, turns: [lines] });
  await page.reset();
  finish();
});

test('a list is only ever text: markup in a source title or a line is shown as it is', async () => {
  await open();
  const held = await ask(Q_CURRENT);
  await held.answer(200, { answered: true, scenarios: [], freshness: [{ title: MARKUP, text: { en: MARKUP, hi: MARKUP } }], explanation: null });
  await waitFor(async () => (await view()).turns.length === 1, 'the hostile list to be shown');
  const [lines] = (await view()).turns;
  assert.ok(lines.includes(`${MARKUP}: ${MARKUP}`), JSON.stringify(lines));
  assert.equal(await page.eval('window.__pwned'), undefined);
  assert.equal(await page.eval("document.querySelectorAll('case-copilot ol img, case-copilot ol script, case-copilot ol b, case-copilot ol i, case-copilot ol u').length"), 0);
  await page.reset();
  finish();
});

test('Hindi: the same panel with the tick box in Hindi and no draft notice (the Hindi has been reviewed), and a Hindi question answered', async () => {
  await open();
  await pick('#panel-lang', 'hi');
  await shows({
    lang: 'hi',
    title: 'अपने मामले के बारे में पूछें',
    intro: say(TEXT, 'intro', 'hi'),
    ai: say(TEXT, 'ai', 'hi'),
    privacy: say(TEXT, 'privacy', 'hi'),
    describedBy: [say(TEXT, 'ai', 'hi'), say(TEXT, 'privacy', 'hi')],
    draftNotice: null,
    label: 'आपका सवाल',
    agree: { ticked: false, label: say(TEXT, 'agree', 'hi'), describedBy: [say(TEXT, 'ai', 'hi')] },
    ask: { text: 'पूछें', disabled: true },
    again: 'फिर से शुरू करें',
  });
  await readable(7);
  const held = await ask(Q_HINDI);
  assert.deepEqual(JSON.parse(held.body), { case: CASE, question: Q_HINDI, lang: 'hi', history: [] });
  await held.release();
  await waitFor(async () => (await view()).turns.length === 1, 'the Hindi reply to be shown');
  assert.deepEqual((await marks())[0], [Q_HINDI, 'hi'], 'a question written in Hindi is marked as Hindi');
  assert.ok((await titles()).length > 0 && (await titles()).every((title) => /^[\x20-\x7e]+$/.test(title)), 'the titles of the sources are the documents\' own English');
  const lines = (await view()).turns[0];
  for (const expected of [
    'आपने पूछा',
    Q_HINDI,
    'बदलाव 1',
    'मामले के बारे में: जिनका निधन हुआ है, क्या उन्होंने वसीयत छोड़ी थी? पहले: नहीं। अब: हाँ।',
    'State Bank of India, बचत खाता',
  ]) {
    assert.ok(lines.includes(expected), `${JSON.stringify(expected)} is not among ${JSON.stringify(lines)}`);
  }
  await readable(20);
  await page.reset();
  await leavesNoTrace();
  finish();
});

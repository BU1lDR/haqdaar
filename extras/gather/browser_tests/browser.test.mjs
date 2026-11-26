// The gathering list in a real browser: real key presses and real focus, with this test playing the host page (it gives the list a
// result and reads what a person would see). Run it through extras/gather/test_browser.py, which starts the demo server and sets the
// two variables below. Expected texts come from the same dictionary the list uses (strings.js) and the grouping in gather.js, which
// web_tests/ pins, except ANCHORS and the outlines written out by hand.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { isDeepStrictEqual } from 'node:util';
import { readFileSync } from 'node:fs';
import { launch, waitFor } from '../../voice/browser_tests/cdp.mjs';
import { bankWords, gatherList } from '../../../static/extras/gather/gather.js';
import { DOC, TAG, TEXT, accountHeading, say } from '../../../static/extras/gather/strings.js';

const { GATHER_BROWSER, GATHER_DEMO_URL } = process.env;
for (const [name, value] of Object.entries({ GATHER_BROWSER, GATHER_DEMO_URL })) {
  assert.ok(value, `${name} is not set; run this through extras/gather/test_browser.py`);
}
const ORIGIN = new URL(GATHER_DEMO_URL).origin;
// The only things the page may ask for: its own files and the stored samples.
const OWN_PATH = /^\/(static\/extras\/gather\/[a-z0-9-]+\.(js|css|html)|demo\/fixtures\.json|favicon\.ico)$/;

let page;
before(async () => {
  page = await launch(GATHER_BROWSER);
  await page.before(`(${installProbes})()`);
});
after(() => page?.close());

// ---- the three stored samples ----

const NAMES = ['two_banks_no_nominee', 'nominee_icici', 'icici_term_deposit_on_threshold'];
const stored = (name) => JSON.parse(readFileSync(new URL(`../../../contract/fixtures/${name}.result.json`, import.meta.url), 'utf8'));
const SAMPLES = Object.fromEntries(NAMES.map((name) => [name, stored(name)]));
const [TWO_BANKS, NOMINEE, TERM_DEPOSIT] = NAMES.map((name) => SAMPLES[name]);

// Texts written out by hand, so a change to a table in strings.js cannot move the expectation with it.
const ANCHORS = {
  en: {
    title: 'Documents to gather',
    note: 'This list is built from the plan on this page. Each document is listed once, with the name and form each bank uses for it.',
    policy: "This is guidance, not legal advice, and the bank's current policy governs.",
    common: 'Listed for every account',
    some: 'Listed for only some accounts',
    empty: 'No documents are listed for this account. That does not mean none are needed; confirm with the branch.',
    needed: 'Required on every route',
    some_routes: 'Required on some routes only',
    choice: 'Part of a choice; see your plan',
    if_applicable: 'If it applies to you',
    may_ask: 'The bank may ask for this',
    claim_form: 'Claim form',
    death_proof: 'Death certificate',
    ovd: 'Identity and address proof (Officially Valid Document)',
    acknowledgement_receipt: 'Acknowledgement receipt for deposit accounts',
    bond: 'Bond of indemnity',
    sbi: 'State Bank of India, Savings account (sbi-savings)',
    hdfc: 'HDFC Bank, Savings account (hdfc-savings)',
  },
  hi: {
    title: 'जुटाने के लिए दस्तावेज़',
    note: 'यह सूची इस पेज की योजना से बनी है। हर दस्तावेज़ एक बार दिया गया है, साथ में वह नाम और फॉर्म जो हर बैंक उसके लिए इस्तेमाल करता है।',
    policy: 'यह मार्गदर्शन है, कानूनी सलाह नहीं। बैंक की मौजूदा नीति ही लागू होगी।',
    common: 'हर खाते की सूची में',
    some: 'केवल कुछ खातों की सूची में',
    empty: 'इस खाते की सूची में कोई दस्तावेज़ नहीं है। इसका मतलब यह नहीं कि कोई दस्तावेज़ ज़रूरी नहीं है; शाखा से पुष्टि कर लें।',
    needed: 'हर रास्ते में आवश्यक',
    some_routes: 'केवल कुछ रास्तों में आवश्यक',
    choice: 'विकल्प का हिस्सा; अपनी योजना देखें',
    if_applicable: 'यदि आप पर लागू हो',
    may_ask: 'बैंक यह माँग सकता है',
    claim_form: 'दावा फॉर्म',
    death_proof: 'मृत्यु प्रमाण पत्र',
    ovd: 'पहचान और पते का प्रमाण (आधिकारिक रूप से वैध दस्तावेज़)',
    acknowledgement_receipt: 'जमा खातों की पावती रसीद',
    bond: 'क्षतिपूर्ति बंधपत्र',
    sbi: 'State Bank of India, बचत खाता (sbi-savings)',
    hdfc: 'HDFC Bank, बचत खाता (hdfc-savings)',
  },
};
const LANGS = ['en', 'hi'];
// The bank's own words for the claim form in the first sample, which the list shows as they are in either language.
const SBI_HDFC_CLAIM_FORM = 'Application Form for Settlement of Claim in Deposit Accounts (Annex I-B)';

// ---- results a host could give that the stored samples do not cover ----

const doc = (key, name, form) => ({ key, ...(name ? { name } : {}), ...(form ? { form } : {}) });
const item = (need, ...docs) => ({ need, docs });
const branch = (route, checklist, alternatives = []) => ({ route, checklist, alternatives });
const plan = (account_id, bank, kind, branches) => ({ account_id, bank, kind, branches });
const SBI = (branches) => plan('sbi-savings', 'sbi', 'savings', branches);
const HDFC = (branches) => plan('hdfc-savings', 'hdfc', 'savings', branches);

// Two banks that share one document (each on its own form) and each need one that the other does not list.
const MIXED = {
  plans: [
    SBI([branch('nominee', [item('required', doc('claim_form', 'Claim form', 'Form A')), item('required', doc('death_proof', 'Death certificate (certified copy)'))])]),
    HDFC([branch('nominee', [item('required', doc('claim_form', 'Claim form', 'Form B')), item('required', doc('ovd', 'Identity proof'))])]),
  ],
};
// One account with something to list and one with nothing.
const EMPTY_BESIDE = { plans: [SBI([branch('nominee', [item('required', doc('claim_form', 'Claim form'))])]), HDFC([])] };
const EMPTY_ALONE = { plans: [SBI([])] };
// A document with no name, no form and a need the list does not know: only its heading can be shown.
const BARE = { plans: [SBI([branch('nominee', [item('weird', doc('claim_form'))])])] };
const BARE_TWO = { plans: [SBI([branch('nominee', [item('weird', doc('claim_form'))])]), HDFC([branch('nominee', [item('weird', doc('claim_form'))])])] };
// Markup in every place a text could come from, and keys that name something every object has.
const MARKUP = '<img src=x onerror="window.__pwned=1">';
const HOSTILE = {
  plans: [
    plan('a<b>1', '<b>bank</b>', '<i>kind</i>', [
      branch(MARKUP, [item('<u>need</u>', doc('<script>window.__pwned=2</script>', MARKUP, '<b>form</b>'))], [[item('required', doc('<b>alt</b>', '<s>name</s>'))]]),
    ]),
    plan('__proto__', '__proto__', 'constructor', [branch('constructor', [item('required', doc('constructor', 'constructor'))])]),
  ],
};
// Things a host could hand over that are not a result, or not one the list can use.
const NOT_READY = [null, {}, [], 'nope', 42, { plans: 'x' }, { plans: [] }, { plans: [{}] }, { plans: [{ account_id: '', branches: [] }] }];

// ---- what the list should show, worked out from the grouping ----

const t = (tag, text, cls) => ({ tag, ...(cls ? { cls } : {}), text });
const g = (tag, kids, cls) => ({ tag, ...(cls ? { cls } : {}), kids });
const EMPTY_REGION = { tag: 'div', cls: 'gl-region', text: '' };

// One account's line under a document: which account (only when there are several), the bank's own words, and how much it is needed.
const perAccount = (at, lang, several) => {
  const kids = [];
  if (several) kids.push(t('span', accountHeading(at, lang), 'gl-account'));
  const words = bankWords(at);
  if (words) kids.push(t('span', words, 'gl-words'));
  if (at.tags.length) kids.push(g('ul', at.tags.map((tag) => t('li', say(TAG, tag, lang))), 'gl-tags'));
  return kids.length ? g('li', kids) : null;
};
const entryOf = (entry, lang, several) => {
  const lines = entry.at.map((at) => perAccount(at, lang, several)).filter(Boolean);
  return g('li', [t('span', say(DOC, entry.key, lang), 'gl-doc'), ...(lines.length ? [g('ul', lines)] : [])]);
};
const regionOf = (result, lang) => {
  const found = gatherList(result);
  if (!found.ok || found.accounts.length === 0) return EMPTY_REGION;
  const several = found.accounts.length > 1;
  const list = (entries) => g('ul', entries.map((entry) => entryOf(entry, lang, several)));
  const sections = several
    ? [['common', found.common], ['some', found.some]].filter(([, entries]) => entries.length).flatMap(([name, entries]) => [t('h3', say(TEXT, name, lang)), list(entries)])
    : found.common.length ? [list(found.common)] : [];
  const nothing = found.accounts
    .filter((account) => account.count === 0)
    .map((account) => t('p', several ? `${accountHeading(account, lang)}: ${say(TEXT, 'empty', lang)}` : say(TEXT, 'empty', lang)));
  return g('div', [t('h2', say(TEXT, 'title', lang)), t('p', say(TEXT, 'note', lang)), t('p', say(TEXT, 'policy', lang), 'gl-policy'), ...sections, ...nothing], 'gl-region');
};
// The text in an outline, as the number of pieces of text a reader would meet.
const leaves = (node) => (node.kids ? node.kids.reduce((n, kid) => n + leaves(kid), 0) : node.text.trim() ? 1 : 0);
// What a reader of the page would stumble on: loose text beside elements, a list that is empty or holds a non-item, an empty piece.
function problemsIn(node, path = node.tag) {
  const found = [];
  if (node.loose) found.push(`${path} holds loose text`);
  if (['ul', 'ol'].includes(node.tag)) {
    if (!node.kids) found.push(`${path} is an empty list`);
    else for (const kid of node.kids) if (kid.tag !== 'li') found.push(`${path} holds a ${kid.tag}`);
  }
  if (!node.kids && !node.text.trim()) found.push(`${path} is empty`);
  for (const kid of node.kids ?? []) found.push(...problemsIn(kid, `${path} > ${kid.tag}`));
  return found;
}
// Each document in a region as [its heading, the tags at the first account, at the second, ...].
const tableOf = (region) =>
  region.kids
    .filter((k) => k.tag === 'ul')
    .flatMap((ul) => ul.kids)
    .map((entry) => [
      entry.kids[0].text,
      ...(entry.kids[1]?.kids ?? []).map((line) => line.kids.find((k) => k.cls === 'gl-tags')?.kids.map((tag) => tag.text) ?? []),
    ]);
// What the demo page prints above the list.
const planOf = (result) => result.plans.map((p) => `${p.account_id}: ${p.branches.map((b) => b.route).join(', ')}`).join('; ');

// ---- the page side: probes installed before every page ----

// Runs inside the page, so it uses nothing from this file.
function installProbes() {
  const seen = (node) => node.getClientRects().length > 0;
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

  // The contrast of every piece of text on show in the list against what is behind it, and how many were measured.
  window.__contrast = () => {
    const root = document.querySelector('gather-list');
    const low = [];
    let checked = 0;
    for (const node of root.querySelectorAll('*')) {
      const writes = [...node.childNodes].some((c) => c.nodeType === Node.TEXT_NODE && c.textContent.trim());
      if (!writes || !seen(node) || node.disabled) continue;
      checked++;
      const ratio = ratioOf(luminance(channels(getComputedStyle(node).color)), luminance(behind(node)));
      if (ratio < 4.5) low.push({ text: node.textContent.trim().slice(0, 40), ratio: rounded(ratio) });
    }
    return { checked, low };
  };

  // The focus ring of the element inside the list that has focus, against what is behind it; null when nothing in the list has focus.
  window.__ring = () => {
    const root = document.querySelector('gather-list');
    const focused = root.contains(document.activeElement) ? document.activeElement : null;
    if (!focused) return null;
    const style = getComputedStyle(focused);
    const [r, g, b, alpha = 1] = channels(style.outlineColor);
    const drawn = alpha === 1 && style.outlineStyle !== 'none' && parseFloat(style.outlineWidth) > 0;
    return { ratio: drawn ? rounded(ratioOf(luminance([r, g, b]), luminance(behind(focused.parentElement)))) : 1 };
  };

  // Every event a script dispatches on or inside a list, or on the window or the document. A list that fires nothing leaves this empty.
  window.__events = [];
  const dispatch = EventTarget.prototype.dispatchEvent;
  EventTarget.prototype.dispatchEvent = function (event) {
    const inside = this instanceof Element && this.closest('gather-list');
    if (inside || this === window || this === document) window.__events.push(event.type);
    return dispatch.call(this, event);
  };

  // Everything the host hands the list is kept with its JSON, so a later look shows whether the list wrote to it.
  window.__handed = [];
  window.__hand = (...values) => values.forEach((v) => window.__handed.push([v, JSON.stringify(v)]));
  window.__mutated = () => window.__handed.flatMap(([v, json], at) => (JSON.stringify(v) === json ? [] : [at]));

  // What a person sees, read by structure. The classes are read too: the stylesheet is written against them.
  const sig = (node) => node.localName + (node.getAttribute('class') ? `.${node.getAttribute('class')}` : '');
  const outline = (node) => {
    const loose = [...node.childNodes].filter((c) => c.nodeType === Node.TEXT_NODE && c.textContent.trim()).map((c) => c.textContent);
    const head = { tag: node.localName, ...(node.getAttribute('class') ? { cls: node.getAttribute('class') } : {}) };
    if (node.children.length === 0) return { ...head, text: node.textContent };
    return { ...head, ...(loose.length ? { loose } : {}), kids: [...node.children].map(outline) };
  };
  window.__view = (at = 0) => {
    const root = document.querySelectorAll('gather-list')[at];
    const wrap = root.firstElementChild;
    const [button, region] = wrap ? wrap.children : [];
    const active = document.activeElement;
    return {
      shown: seen(root),
      shape: [...root.children, ...(wrap ? wrap.children : [])].map(sig),
      lang: wrap?.getAttribute('lang') ?? null,
      button: button && seen(button) ? { text: button.textContent, expanded: button.getAttribute('aria-expanded'), type: button.getAttribute('type') } : null,
      controls: button?.getAttribute('aria-controls') ?? null,
      id: region?.id ?? null,
      open: region ? seen(region) : false,
      region: region ? outline(region) : null,
      focus: active && active !== root && root.contains(active) ? active.localName : null,
    };
  };
}

// The host's moves. Each body runs in the page; an argument is never undefined (it would not survive the trip).
const inPage = (fn) => (...args) => page.eval(`(${fn})(...${JSON.stringify(args)})`);
const give = inPage((result, at) => {
  window.__hand(result);
  document.querySelectorAll('gather-list')[at].result = result;
});
const giveNothing = () => page.eval("document.querySelector('gather-list').result = undefined");
const lang = inPage((value, at) => {
  document.querySelectorAll('gather-list')[at].lang = value;
});
const press = inPage((at) => document.querySelectorAll('gather-list')[at].querySelector('button').click());
// The demo page's own controls.
const pick = inPage((selector, value) => {
  const s = document.querySelector(selector);
  s.value = value;
  s.dispatchEvent(new Event('change', { bubbles: true }));
});
// Remember which element has focus now, and later ask whether that same element still has it.
const markFocus = inPage(() => {
  if (document.activeElement === document.body) throw new Error('nothing has focus to mark');
  window.__node = document.activeElement;
});
const focusKept = inPage(() => document.activeElement === window.__node && window.__node.isConnected);

// ---- this side: reading, waiting, and the checks every test ends with ----

const view = (at = 0) => page.eval(`__view(${at})`);
const only = (now, expected) => Object.fromEntries(Object.keys(expected).map((k) => [k, now[k]]));

// Waits until the named parts of the page equal what is expected; on a timeout, fails with a readable difference.
async function shows(expected, at = 0, ms = 3000) {
  try {
    await waitFor(async () => isDeepStrictEqual(only(await view(at), expected), expected), `the list to show ${Object.keys(expected).join(', ')}`, ms);
  } catch (error) {
    assert.deepEqual(only(await view(at), expected), expected);
    throw error;
  }
}
async function open() {
  await page.goto(GATHER_DEMO_URL);
  if (!(await page.eval("Boolean(customElements.get('gather-list'))"))) {
    const status = await page.eval("performance.getEntriesByType('navigation')[0]?.responseStatus ?? null");
    assert.fail(`<gather-list> was never defined; the page answered ${status} and reported ${JSON.stringify(page.problems())}`);
  }
  // The load event can fire before the demo script's top-level await has ended.
  await page.until("document.querySelector('#sample-case')?.options.length > 0", 'the demo page to load its samples', 4000);
}
// The list alone on the page, with no demo host: the test is the host. `count` lists, all fresh.
async function bare(count = 1) {
  await open();
  await page.eval(
    `document.body.replaceChildren(...Array.from({ length: ${count} }, () => document.createElement('gather-list'))); window.__events.length = 0; window.__handed.length = 0`,
  );
}
// The text on show is readable and the focus ring, if something in the list has focus, can be seen. True when a ring was measured.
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
// No script error, no console warning, and nothing asked for beyond the list's own files.
function finish() {
  assert.deepEqual(page.problems(), []);
  for (const r of page.requests()) {
    const u = new URL(r.url);
    assert.equal(u.origin, ORIGIN, `a request left the demo origin: ${r.url}`);
    assert.match(u.pathname, OWN_PATH, `a request for something that is not the list's own: ${r.url}`);
    assert.equal(r.method, 'GET');
  }
}
// A list showing `result` in `language`, opened, with the region equal to what the grouping says and nothing a reader would stumble on.
async function showsRegion(result, language, at = 0) {
  const region = regionOf(result, language);
  await shows({ open: true, region }, at);
  assert.deepEqual(problemsIn(region), []);
  return region;
}
// The list's toggle shows `text`; opens it when it is closed.
async function opened(at = 0) {
  if (!(await view(at)).open) await press(at);
  await shows({ open: true }, at);
}

// ---- the tests ----

test('the demo page opens on its first sample with the list closed, and the list is readable once opened and leaves no trace', async () => {
  await open();
  const first = await page.eval("document.querySelector('#sample-case').value");
  assert.ok(NAMES.includes(first), `the first sample is ${first}`);
  await shows({
    shown: true,
    shape: ['div.gl-wrap', 'button.gl-toggle', 'div.gl-region'],
    lang: 'en',
    button: { text: ANCHORS.en.title, expanded: 'false', type: 'button' },
    open: false,
  });
  assert.equal(await page.eval("document.querySelector('#plan').textContent"), planOf(SAMPLES[first]));
  await press(0);
  const region = await showsRegion(SAMPLES[first], 'en');
  assert.equal(await readable(1 + leaves(region)), false, 'nothing in the list should have focus after a click from a script');
  await leavesNoTrace();
  finish();
});

test('a keyboard alone reaches the toggle, opens the list, closes it again, and goes back', async () => {
  await open();
  await page.eval("document.querySelector('#list-lang').focus()");
  await page.key('Tab');
  await shows({ focus: 'button' });
  assert.deepEqual(await page.ax(['button']), [{ role: 'button', name: ANCHORS.en.title, description: '' }]);
  await page.key('Enter');
  await shows({ open: true, button: { text: ANCHORS.en.title, expanded: 'true', type: 'button' } });
  const region = (await view()).region;
  // The focus ring on the button against the page, and the text of the whole open list.
  assert.equal(await readable(1 + leaves(region)), true, 'the focus ring should have been measured on the toggle');
  await markFocus();
  await page.key('Enter');
  await shows({ open: false, button: { text: ANCHORS.en.title, expanded: 'false', type: 'button' }, focus: 'button' });
  assert.equal(await focusKept(), true, 'the toggle lost the focus when the list closed');
  await page.key('Tab', { shift: true });
  assert.equal(await page.eval('document.activeElement.id'), 'list-lang');
  finish();
});

test('what the host has not given, or has given as garbage, leaves the list hidden and empty', async () => {
  await bare();
  const hidden = { shown: false, button: null, open: false, region: EMPTY_REGION };
  await shows(hidden);
  await give(TWO_BANKS, 0);
  await shows({ shown: true });
  for (const junk of NOT_READY) {
    await give(junk, 0);
    await shows(hidden);
    await give(TWO_BANKS, 0);
    await shows({ shown: true, region: regionOf(TWO_BANKS, 'en') });
  }
  await giveNothing();
  await shows(hidden);
  finish();
});

test('the toggle opens and closes the list by click, and says so to a screen reader', async () => {
  await bare();
  await give(NOMINEE, 0);
  await shows({ shown: true, open: false, button: { text: ANCHORS.en.title, expanded: 'false', type: 'button' } });
  const closed = await view();
  assert.match(closed.controls, /^gl-\d+$/);
  assert.equal(closed.controls, closed.id, 'the toggle points at the region');
  await press(0);
  await shows({ open: true, button: { text: ANCHORS.en.title, expanded: 'true', type: 'button' } });
  const opened = await view();
  assert.equal(opened.controls, closed.controls, 'the pointer is kept when the list opens');
  assert.equal(opened.id, closed.id);
  await press(0);
  await shows({ open: false, button: { text: ANCHORS.en.title, expanded: 'false', type: 'button' } });
  finish();
});

test('every result, in both languages, shows exactly what the grouping says, as plain list markup', async () => {
  await bare();
  const results = [...Object.values(SAMPLES), MIXED, EMPTY_BESIDE, EMPTY_ALONE, BARE, BARE_TWO, HOSTILE];
  await give(TWO_BANKS, 0);
  await opened();
  for (const language of LANGS) {
    await lang(language, 0);
    for (const result of results) {
      await give(result, 0);
      await showsRegion(result, language);
      assert.equal((await view()).lang, language);
    }
  }
  finish();
});

test('the first sample reads right in English, in Hindi, and in a language the list does not have', async () => {
  await bare();
  await give(TWO_BANKS, 0);
  await opened();
  const claim = (language) => {
    const a = ANCHORS[language];
    const line = (account) => g('li', [t('span', account, 'gl-account'), t('span', SBI_HDFC_CLAIM_FORM, 'gl-words'), g('ul', [t('li', a.needed)], 'gl-tags')]);
    return g('li', [t('span', a.claim_form, 'gl-doc'), g('ul', [line(a.sbi), line(a.hdfc)])]);
  };
  const both = (...tags) => [[...tags], [...tags]];
  const rows = (language) => {
    const a = ANCHORS[language];
    return [
      [a.claim_form, ...both(a.needed)],
      [a.death_proof, ...both(a.needed)],
      [a.ovd, ...both(a.needed)],
      [a.bond, ...both(a.some_routes, a.choice)],
      [language === 'en' ? 'Letter of disclaimer / no objection from other legal heirs' : 'अन्य कानूनी वारिसों का दावा छोड़ने का पत्र या अनापत्ति पत्र', ...both(a.if_applicable)],
      [language === 'en' ? 'Legal Heir Certificate' : 'कानूनी वारिस प्रमाण पत्र', ...both(a.choice)],
      [
        language === 'en' ? 'Declaration or affidavit about the legal heirs by an independent person' : 'कानूनी वारिसों के बारे में किसी स्वतंत्र व्यक्ति का घोषणा पत्र या शपथ पत्र',
        ...both(a.choice),
      ],
      [language === 'en' ? 'Bond of surety from a third party' : 'किसी तीसरे व्यक्ति का ज़मानती बंधपत्र', ...both(a.may_ask)],
      [language === 'en' ? 'Succession Certificate' : 'उत्तराधिकार प्रमाण पत्र', ...both(a.choice)],
    ];
  };
  for (const language of ['en', 'hi', 'fr']) {
    await lang(language, 0);
    const a = ANCHORS[language === 'hi' ? 'hi' : 'en'];
    const { region, lang: shown } = await view();
    assert.equal(shown, language === 'hi' ? 'hi' : 'en', 'the wrapper carries the language of the text it shows, not the one the host asked for');
    assert.deepEqual(region.kids.slice(0, 5).map((k) => k.text ?? k.tag), [a.title, a.note, a.policy, a.common, 'ul']);
    assert.equal(region.kids.length, 5, 'with every document at both accounts there is no second section');
    assert.deepEqual(region.kids[4].kids[0], claim(language === 'hi' ? 'hi' : 'en'));
    assert.deepEqual(tableOf(region), rows(language === 'hi' ? 'hi' : 'en'));
    await shows({ region: regionOf(TWO_BANKS, language) });
  }
  finish();
});

test('a single account is listed with no sections and no account headings', async () => {
  await bare();
  await give(NOMINEE, 0);
  await opened();
  const words = ['Claim form duly signed by the nominee(s) (Annex 1)', 'Death certificate of the deceased depositor(s)', 'Officially Valid Document of the nominee/ survivor', 'Acknowledgement Receipt for deposit accounts (Annex 10)'];
  const expected = (language) => {
    const a = ANCHORS[language];
    const entry = (heading, text) => g('li', [t('span', heading, 'gl-doc'), g('ul', [g('li', [t('span', text, 'gl-words'), g('ul', [t('li', a.needed)], 'gl-tags')])])]);
    return g('div', [
      t('h2', a.title),
      t('p', a.note),
      t('p', a.policy, 'gl-policy'),
      g('ul', [entry(a.claim_form, words[0]), entry(a.death_proof, words[1]), entry(a.ovd, words[2]), entry(a.acknowledgement_receipt, words[3])]),
    ], 'gl-region');
  };
  for (const language of LANGS) {
    await lang(language, 0);
    await shows({ region: expected(language) });
  }
  // A longer, mixed one-account sample: every tag the list has, in the order the grouping gives.
  await give(TERM_DEPOSIT, 0);
  await lang('en', 0);
  const region = await showsRegion(TERM_DEPOSIT, 'en');
  const a = ANCHORS.en;
  assert.deepEqual(tableOf(region), [
    [a.claim_form, [a.needed]],
    [a.death_proof, [a.needed]],
    [a.ovd, [a.needed]],
    [a.bond, [a.some_routes, a.choice]],
    ['Letter of disclaimer / no objection from other legal heirs', [a.if_applicable]],
    [a.acknowledgement_receipt, [a.needed]],
    ['Legal Heir Certificate', [a.choice]],
    ['Declaration or affidavit about the legal heirs by an independent person', [a.choice]],
    ['Succession Certificate', [a.choice]],
    ['Letter of Administration', [a.choice]],
    ['Court order or decree', [a.choice]],
  ]);
  finish();
});

test('documents that one account lists and another does not go under their own heading', async () => {
  await bare();
  await give(MIXED, 0);
  await opened();
  const a = ANCHORS.en;
  const line = (account, words) => g('li', [t('span', account, 'gl-account'), t('span', words, 'gl-words'), g('ul', [t('li', a.needed)], 'gl-tags')]);
  const entry = (heading, ...lines) => g('li', [t('span', heading, 'gl-doc'), g('ul', lines)]);
  await shows({
    region: g('div', [
      t('h2', a.title),
      t('p', a.note),
      t('p', a.policy, 'gl-policy'),
      t('h3', a.common),
      g('ul', [entry(a.claim_form, line(a.sbi, 'Claim form (Form A)'), line(a.hdfc, 'Claim form (Form B)'))]),
      t('h3', a.some),
      g('ul', [entry(a.death_proof, line(a.sbi, 'Death certificate (certified copy)')), entry(a.ovd, line(a.hdfc, 'Identity proof'))]),
    ], 'gl-region'),
  });
  await lang('hi', 0);
  const { region } = await view();
  assert.deepEqual(region.kids.filter((k) => k.tag === 'h3').map((k) => k.text), [ANCHORS.hi.common, ANCHORS.hi.some]);
  assert.deepEqual(region.kids[4].kids[0].kids[1].kids.map((l) => l.kids[0].text), [ANCHORS.hi.sbi, ANCHORS.hi.hdfc]);
  finish();
});

test('an account with nothing to list says so, beside the accounts that have something', async () => {
  await bare();
  await give(EMPTY_BESIDE, 0);
  await opened();
  const { region } = await view();
  assert.deepEqual(region.kids.at(-1), t('p', `${ANCHORS.en.hdfc}: ${ANCHORS.en.empty}`));
  assert.equal(region.kids.filter((k) => k.tag === 'h3').length, 1, 'only the heading with something under it');
  await showsRegion(EMPTY_BESIDE, 'en');
  await lang('hi', 0);
  assert.deepEqual((await view()).region.kids.at(-1), t('p', `${ANCHORS.hi.hdfc}: ${ANCHORS.hi.empty}`));
  // The only account has nothing: the note stands alone, with no account in front of it and no list.
  await give(EMPTY_ALONE, 0);
  await lang('en', 0);
  await shows({
    region: g('div', [t('h2', ANCHORS.en.title), t('p', ANCHORS.en.note), t('p', ANCHORS.en.policy, 'gl-policy'), t('p', ANCHORS.en.empty)], 'gl-region'),
  });
  finish();
});

test('a document the result gives no name, form or known need for is listed by its heading alone, with no empty piece', async () => {
  await bare();
  await give(BARE, 0);
  await opened();
  await shows({ region: g('div', [t('h2', ANCHORS.en.title), t('p', ANCHORS.en.note), t('p', ANCHORS.en.policy, 'gl-policy'), g('ul', [g('li', [t('span', ANCHORS.en.claim_form, 'gl-doc')])])], 'gl-region') });
  await showsRegion(BARE, 'en');
  await give(BARE_TWO, 0);
  const region = await showsRegion(BARE_TWO, 'en');
  // Two accounts, nothing but the heading under each: the accounts are named and nothing more.
  assert.deepEqual(region.kids[4].kids[0].kids[1].kids, [g('li', [t('span', ANCHORS.en.sbi, 'gl-account')]), g('li', [t('span', ANCHORS.en.hdfc, 'gl-account')])]);
  finish();
});

test('the list stays open, and the toggle keeps focus, when the result or the language changes, and the open state survives a gap with no result', async () => {
  await bare();
  await give(NOMINEE, 0);
  await press(0);
  await shows({ open: true });
  await page.eval("document.querySelector('gather-list button').focus()");
  await markFocus();
  await give(TWO_BANKS, 0);
  await showsRegion(TWO_BANKS, 'en');
  assert.equal(await focusKept(), true);
  await lang('hi', 0);
  await showsRegion(TWO_BANKS, 'hi');
  assert.equal(await focusKept(), true);
  assert.deepEqual(only(await view(), { button: 1 }).button, { text: ANCHORS.hi.title, expanded: 'true', type: 'button' });
  await give(null, 0);
  await shows({ shown: false, open: false });
  await give(TERM_DEPOSIT, 0);
  await shows({ shown: true, open: true });
  await showsRegion(TERM_DEPOSIT, 'hi');
  // A hidden list cannot keep focus (a browser may drop it), so the toggle is focused afresh before the next check.
  await page.eval("document.querySelector('gather-list button').focus()");
  await markFocus();
  // Closed, it stays closed through the same changes.
  await press(0);
  await shows({ open: false });
  await give(NOMINEE, 0);
  await lang('en', 0);
  await shows({ open: false, button: { text: ANCHORS.en.title, expanded: 'false', type: 'button' } });
  assert.equal(await focusKept(), true);
  await press(0);
  await showsRegion(NOMINEE, 'en');
  finish();
});

test('a result set before the element was upgraded is picked up when it is attached', async () => {
  await open();
  const upgraded = await page.eval(`(() => {
    const inert = document.implementation.createHTMLDocument('');
    const el = inert.createElement('gather-list');
    el.result = ${JSON.stringify(NOMINEE)};
    window.__before = { own: Object.hasOwn(el, 'result'), plain: el.constructor !== customElements.get('gather-list') };
    document.body.replaceChildren(el);
    return Object.hasOwn(el, 'result');
  })()`);
  assert.deepEqual(await page.eval('window.__before'), { own: true, plain: true }, 'the property was not set on an element that was not yet upgraded');
  assert.equal(upgraded, false, 'the own property shadows the list\'s own accessor after the upgrade');
  await shows({ shown: true });
  await opened();
  await showsRegion(NOMINEE, 'en');
  finish();
});

test('the result the host handed over reads back as it was given, and as nothing once it is cleared', async () => {
  await bare();
  const back = await page.eval(`(() => {
    const el = document.querySelector('gather-list');
    const given = ${JSON.stringify(NOMINEE)};
    el.result = given;
    const same = el.result === given;
    el.result = undefined;
    return { same, cleared: el.result === undefined };
  })()`);
  assert.deepEqual(back, { same: true, cleared: true });
  finish();
});

test('an element taken out of the page and put back keeps its toggle, its id and its open state, and shows its result again', async () => {
  await bare();
  await give(NOMINEE, 0);
  await press(0);
  await shows({ open: true });
  const before = await view();
  await page.eval(`(() => {
    const el = document.querySelector('gather-list');
    window.__toggle = el.querySelector('button');
    el.remove();
    document.body.append(el);
  })()`);
  assert.equal(await page.eval("document.querySelector('gather-list button') === window.__toggle"), true, 'the toggle was built again');
  const after = await view();
  assert.match(after.id, /^gl-\d+$/);
  assert.equal(after.id, before.id, 'the id changed');
  assert.equal(after.controls, after.id);
  assert.deepEqual(after.shape, before.shape);
  await showsRegion(NOMINEE, 'en');
  finish();
});

test('anything written inside the element before it connects is replaced by the list, not kept beside it', async () => {
  await open();
  await page.eval(`document.body.innerHTML = '<gather-list><p id="fallback">Loading the list</p></gather-list>'; window.__events.length = 0; window.__handed.length = 0`);
  await give(NOMINEE, 0);
  await opened();
  assert.deepEqual((await view()).shape, ['div.gl-wrap', 'button.gl-toggle', 'div.gl-region']);
  assert.equal(await page.eval("document.querySelector('#fallback') === null"), true, 'the text that was there is still on the page');
  assert.equal(await page.eval("document.querySelector('gather-list').textContent.includes('Loading the list')"), false);
  await showsRegion(NOMINEE, 'en');
  finish();
});

test('a case handed over with the result is ignored, and the result is never written to', async () => {
  await bare();
  await page.eval("document.querySelector('gather-list').case = { accounts: 'none' }");
  await give(TWO_BANKS, 0);
  await opened();
  await lang('hi', 0);
  await showsRegion(TWO_BANKS, 'hi');
  assert.deepEqual(await page.eval('__mutated()'), []);
  finish();
});

test('the list fires no event, whatever is done to it', async () => {
  await bare();
  await give(TWO_BANKS, 0);
  await press(0);
  await shows({ open: true });
  await lang('hi', 0);
  await give(NOMINEE, 0);
  await press(0);
  await shows({ open: false });
  await give(null, 0);
  assert.deepEqual(await page.eval('window.__events'), []);
  finish();
});

test('two lists on one page point at their own regions and open on their own', async () => {
  await bare(2);
  await give(NOMINEE, 0);
  await give(TERM_DEPOSIT, 1);
  const [one, two] = [await view(0), await view(1)];
  assert.match(one.controls, /^gl-\d+$/);
  assert.match(two.controls, /^gl-\d+$/);
  assert.notEqual(one.controls, two.controls, 'two lists share an id');
  assert.equal(one.controls, one.id);
  assert.equal(two.controls, two.id);
  await press(1);
  await shows({ open: true }, 1);
  await shows({ open: false }, 0);
  await showsRegion(TERM_DEPOSIT, 'en', 1);
  await press(0);
  await showsRegion(NOMINEE, 'en', 0);
  await lang('hi', 1);
  await showsRegion(TERM_DEPOSIT, 'hi', 1);
  await showsRegion(NOMINEE, 'en', 0);
  finish();
});

test('markup and names that every object has are shown as plain text and run nothing', async () => {
  await bare();
  await give(HOSTILE, 0);
  await opened();
  const region = await showsRegion(HOSTILE, 'en');
  assert.equal(await page.eval("document.querySelectorAll('gather-list img, gather-list script, gather-list b, gather-list i, gather-list u, gather-list s').length"), 0);
  assert.equal(await page.eval('window.__pwned ?? null'), null);
  const text = await page.eval("document.querySelector('gather-list').textContent");
  // The need is not shown as written (it only picks a tag), so its markup is not looked for; every other piece reaches a reader as text.
  for (const shown of [MARKUP, '<b>bank</b>', '<i>kind</i>', 'a<b>1', '<script>window.__pwned=2</script>', '<b>alt</b>', '<s>name</s>', '<b>form</b>']) {
    assert.ok(text.includes(shown), `${shown} was not shown as text`);
  }
  assert.ok(leaves(region) > 0);
  assert.deepEqual(await page.eval('__mutated()'), []);
  finish();
});

test('the demo page, as a stand-in host, follows its picker and its language box, and the list works through both', async () => {
  await open();
  await press(0);
  for (const name of NAMES) {
    await pick('#sample-case', name);
    assert.equal(await page.eval("document.querySelector('#plan').textContent"), planOf(SAMPLES[name]));
    for (const language of ['hi', 'en']) {
      await pick('#list-lang', language);
      await showsRegion(SAMPLES[name], language);
    }
  }
  await leavesNoTrace();
  finish();
});

test('the toggle and the text are big enough and readable, in both languages', async () => {
  await open();
  const height = await page.eval("document.querySelector('gather-list button').getBoundingClientRect().height");
  assert.ok(height >= 44, `the toggle is ${height}px high`);
  assert.equal(await page.eval("getComputedStyle(document.querySelector('gather-list button + *')).display"), 'none', 'a closed region takes up no room');
  await press(0);
  for (const language of LANGS) {
    await pick('#list-lang', language);
    const { region } = await view();
    await readable(1 + leaves(region));
  }
  finish();
});

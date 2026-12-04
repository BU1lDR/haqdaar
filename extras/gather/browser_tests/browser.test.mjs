// The gathering list in a real browser: real key presses and real focus, with this test playing the host page (it gives the list a
// result and reads what a person would see). Run it through extras/gather/test_browser.py, which starts the demo server and sets the
// two variables below. Expected texts come from the same dictionary the list uses (strings.js) and the grouping in gather.js, which
// web_tests/ pins, except ANCHORS and the outlines written out by hand.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { isDeepStrictEqual } from 'node:util';
import { readFileSync } from 'node:fs';
import { launch, waitFor } from '../../voice/browser_tests/cdp.mjs';
import { bankWords, gatherList, shareText } from '../../../static/extras/gather/gather.js';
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
    share: 'Share the list',
    copied: 'The list is copied. Paste it into a message.',
    failed: 'The list could not be shared or copied. Read it here, or take a screenshot.',
    note: 'This list is built from the plan on this page. Each document is listed once, with the name and form each bank uses for it.',
    policy: "This is guidance, not legal advice, and the bank's current policy governs.",
    common: 'Listed for every account',
    some: 'Listed for only some accounts',
    empty: 'No documents are listed for this account. That does not mean none are needed; confirm with the branch.',
    pictures: 'Pictures',
    fulltext: 'Full text',
    helper: 'Give this phone to someone who can read',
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
    share: 'सूची शेयर करें',
    copied: 'सूची कॉपी हो गई है। इसे किसी मैसेज में चिपकाएँ।',
    failed: 'सूची शेयर या कॉपी नहीं हो सकी। इसे यहीं पढ़ें, या स्क्रीनशॉट ले लें।',
    title: 'जुटाने के लिए दस्तावेज़',
    note: 'यह सूची इस पेज की योजना से बनी है। हर दस्तावेज़ एक बार दिया गया है, साथ में वह नाम और फॉर्म जो हर बैंक उसके लिए इस्तेमाल करता है।',
    policy: 'यह मार्गदर्शन है, कानूनी सलाह नहीं। बैंक की मौजूदा नीति ही मान्य है।',
    common: 'हर खाते की सूची में',
    some: 'केवल कुछ खातों की सूची में',
    empty: 'इस खाते की सूची में कोई दस्तावेज़ नहीं है। इसका मतलब यह नहीं कि कोई दस्तावेज़ ज़रूरी नहीं है; शाखा से पुष्टि कर लें।',
    pictures: 'तस्वीरें',
    fulltext: 'पूरा पाठ',
    helper: 'यह फोन किसी ऐसे व्यक्ति को दें जो पढ़ सकता हो',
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
const entryOf = (entry, lang, several, drawn) => {
  const lines = entry.at.map((at) => perAccount(at, lang, several)).filter(Boolean);
  return g('li', [t('span', say(DOC, entry.key, lang), 'gl-doc'), ...(lines.length ? [g('ul', lines)] : [])], drawn ? 'gl-has-pic' : undefined);
};
// `drawn`: the host handed over drawings, so each document's entry carries the class that makes room for one.
const regionOf = (result, lang, drawn = false) => {
  const found = gatherList(result);
  if (!found.ok || found.accounts.length === 0) return EMPTY_REGION;
  const several = found.accounts.length > 1;
  const list = (entries) => g('ul', entries.map((entry) => entryOf(entry, lang, several, drawn)));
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
    const kids = [...node.children].filter((c) => c.localName !== 'svg');
    if (kids.length === 0) return { ...head, text: node.textContent };
    return { ...head, ...(loose.length ? { loose } : {}), kids: kids.map(outline) };
  };
  window.__view = (at = 0) => {
    const root = document.querySelectorAll('gather-list')[at];
    const wrap = root.firstElementChild;
    const button = wrap?.querySelector('.gl-toggle');
    const region = wrap?.querySelector('.gl-region');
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

  // The share row: whether it shows, the button and the message under it, and which of its parts has focus.
  window.__share = (at = 0) => {
    const wrap = document.querySelectorAll('gather-list')[at].firstElementChild;
    const row = wrap?.querySelector('.gl-share');
    const send = row?.querySelector('.gl-send');
    const status = row?.querySelector('.gl-status');
    const active = document.activeElement;
    return {
      shown: row ? seen(row) : false,
      button: send && seen(send) ? send.textContent : null,
      type: send?.getAttribute('type') ?? null,
      height: send ? Math.round(send.getBoundingClientRect().height) : 0,
      status: status ? status.textContent : null,
      role: status?.getAttribute('role') ?? null,
      focus: active && row?.contains(active) ? active.textContent : null,
    };
  };

  // The phone's share sheet and the clipboard, stood in for. What the list hands to each is kept in __sent (the share sheet gets
  // { text }, the clipboard the text). Each answers as told: 'ok', 'abort' (the person closes the share sheet), 'denied' (it
  // refuses), or 'none' (there is no such thing on this device).
  window.__sent = { share: [], copy: [] };
  window.__stub = (share, copy) => {
    window.__sent = { share: [], copy: [] };
    const reply = (kind, how) => async (data) => {
      window.__sent[kind].push(data);
      if (how !== 'ok') throw new DOMException(how, how === 'abort' ? 'AbortError' : 'NotAllowedError');
    };
    const set = (name, value) => Object.defineProperty(navigator, name, { value, configurable: true, writable: true });
    set('share', share === 'none' ? undefined : reply('share', share));
    set('clipboard', copy === 'none' ? undefined : { writeText: reply('copy', copy) });
  };

  // The drawings a host hands over: a plain mark that says which document it is for.
  window.__draw = (key) => {
    const ns = 'http://www.w3.org/2000/svg';
    const svg = document.createElementNS(ns, 'svg');
    svg.setAttribute('class', 'ico');
    svg.setAttribute('data-icon', key);
    svg.setAttribute('viewBox', '0 0 24 24');
    const path = document.createElementNS(ns, 'path');
    path.setAttribute('d', 'M4 4h16v16H4z');
    svg.append(path);
    return svg;
  };

  // The bar and what the mode leaves on show: how many of each piece of the list a reader can see, and which button of the bar has focus.
  window.__bar = (at = 0) => {
    const wrap = document.querySelectorAll('gather-list')[at].firstElementChild;
    const bar = wrap?.querySelector('.gl-bar');
    const region = wrap?.querySelector('.gl-region');
    const count = (selector) => [...(region?.querySelectorAll(selector) ?? [])].filter(seen).length;
    const note = region?.querySelector('h2 + p');
    const helper = bar?.querySelector('.gl-helper');
    const active = document.activeElement;
    return {
      mode: wrap?.getAttribute('data-mode') ?? null,
      shown: bar ? seen(bar) : false,
      modes: [...(bar?.querySelectorAll('.gl-mode') ?? [])].map((b) => ({ text: b.textContent, pressed: b.getAttribute('aria-pressed') })),
      helper: helper && seen(helper) ? helper.textContent : null,
      heights: [...(bar?.querySelectorAll('button') ?? [])].filter(seen).map((b) => Math.round(b.getBoundingClientRect().height)),
      note: note ? seen(note) : false,
      policy: count('.gl-policy'),
      docs: count('.gl-doc'),
      tags: count('.gl-tags li'),
      words: count('.gl-words'),
      accounts: count('.gl-account'),
      focus: active && bar?.contains(active) ? active.textContent : null,
    };
  };

  // The drawing at the head of each document, as the page shows it (icon null: the entry has none).
  window.__pics = (at = 0) => [...document.querySelectorAll('gather-list')[at].querySelectorAll('.gl-region li')]
    .filter((li) => li.querySelector(':scope > .gl-doc'))
    .map((li) => {
      const first = li.firstElementChild;
      const svg = first.localName === 'svg' ? first : null;
      return {
        doc: li.querySelector(':scope > .gl-doc').textContent,
        icon: svg?.getAttribute('data-icon') ?? null,
        first: svg !== null,
        count: li.querySelectorAll(':scope > svg').length,
        hidden: svg?.getAttribute('aria-hidden') ?? null,
        shown: svg ? seen(svg) : false,
        size: svg ? Math.round(svg.getBoundingClientRect().width) : 0,
      };
    });
}

// The host's moves. Each body runs in the page; an argument is never undefined (it would not survive the trip).
const inPage = (fn) => (...args) => page.eval(`(${fn})(...${JSON.stringify(args)})`);
const give = inPage((result, at) => {
  window.__hand(result);
  document.querySelectorAll('gather-list')[at].result = result;
});
const giveNothing = () => page.eval("document.querySelector('gather-list').result = undefined");
// Hands the list a source of drawings (the page side makes a plain mark per document key).
const giveIcon = inPage((at) => {
  document.querySelectorAll('gather-list')[at].icon = window.__draw;
});
const takeIcon = inPage((at) => {
  document.querySelectorAll('gather-list')[at].icon = undefined;
});
const lang = inPage((value, at) => {
  document.querySelectorAll('gather-list')[at].lang = value;
});
const press = inPage((at) => document.querySelectorAll('gather-list')[at].querySelector('button').click());
// The bar's buttons: the mode at `which` (0 Pictures, 1 Full text), and the helper.
const tapMode = inPage((at, which) => document.querySelectorAll('gather-list')[at].querySelectorAll('.gl-mode')[which].click());
const tapHelper = inPage((at) => document.querySelectorAll('gather-list')[at].querySelector('.gl-helper').click());
const focusMode = inPage((at, which) => document.querySelectorAll('gather-list')[at].querySelectorAll('.gl-mode')[which].focus());
// The share button, and the stand-ins for the phone's share sheet and the clipboard (what each does when asked: see __stub).
const tapShare = inPage((at) => document.querySelectorAll('gather-list')[at].querySelector('.gl-send').click());
const focusShare = inPage((at) => document.querySelectorAll('gather-list')[at].querySelector('.gl-send').focus());
const stub = inPage((share, copy) => window.__stub(share, copy));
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
const bar = (at = 0) => page.eval(`__bar(${at})`);
const pics = (at = 0) => page.eval(`__pics(${at})`);
const shareNow = (at = 0) => page.eval(`__share(${at})`);
const sent = () => page.eval('window.__sent');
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
// The named parts of the bar and of what the mode leaves on show equal what is expected.
const barIs = async (expected, at = 0) => assert.deepEqual(only(await bar(at), expected), expected);
// The named parts of the share row equal what is expected.
const shareIs = async (expected, at = 0) => assert.deepEqual(only(await shareNow(at), expected), expected);
// A list showing `result` in `language`, opened, with the region equal to what the grouping says and nothing a reader would stumble on.
// `drawn`: the host has handed over drawings, so each entry carries its drawing's class.
async function showsRegion(result, language, at = 0, drawn = false) {
  const region = regionOf(result, language, drawn);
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
    shape: ['div.gl-wrap', 'button.gl-toggle', 'div.gl-bar', 'div.gl-region', 'div.gl-share'],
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

test('a result and a drawing source set before the element was upgraded are picked up when it is attached', async () => {
  await open();
  const upgraded = await page.eval(`(() => {
    const inert = document.implementation.createHTMLDocument('');
    const el = inert.createElement('gather-list');
    el.result = ${JSON.stringify(NOMINEE)};
    el.icon = window.__draw;
    window.__before = { own: Object.hasOwn(el, 'result') && Object.hasOwn(el, 'icon'), plain: el.constructor !== customElements.get('gather-list') };
    document.body.replaceChildren(el);
    return Object.hasOwn(el, 'result') || Object.hasOwn(el, 'icon');
  })()`);
  assert.deepEqual(await page.eval('window.__before'), { own: true, plain: true }, 'the properties were not set on an element that was not yet upgraded');
  assert.equal(upgraded, false, 'an own property shadows the list\'s own accessor after the upgrade');
  await shows({ shown: true });
  await opened();
  await showsRegion(NOMINEE, 'en', 0, true);
  assert.ok((await pics()).length > 0, 'the drawings were not drawn');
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
  assert.deepEqual((await view()).shape, ['div.gl-wrap', 'button.gl-toggle', 'div.gl-bar', 'div.gl-region', 'div.gl-share']);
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
  assert.equal(await page.eval("getComputedStyle(document.querySelector('gather-list .gl-region')).display"), 'none', 'a closed region takes up no room');
  assert.equal(await page.eval("getComputedStyle(document.querySelector('gather-list .gl-bar')).display"), 'none', 'a bar with nothing to switch takes up no room');
  await press(0);
  for (const language of LANGS) {
    await pick('#list-lang', language);
    const { region } = await view();
    await readable(1 + leaves(region));
  }
  finish();
});

// ---- drawings, and the two ways to read the list ----

test('without drawings, or with a source that fails or gives no drawing, the list is what it was: no bar, no drawing, every word on show', async () => {
  await bare();
  await give(NOMINEE, 0);
  await opened();
  await showsRegion(NOMINEE, 'en');
  const plain = await bar();
  assert.equal(plain.shown, false, 'a bar with nothing to switch should be hidden');
  assert.equal(plain.mode, 'text');
  assert.ok(plain.words > 0 && plain.note, 'every word should be on show');
  // Something that is not a function, a function that fails, and ones that return something that is not a drawing.
  for (const source of ["'nope'", '42', '{}', "() => { throw new Error('no drawing today') }", '() => null', "() => 'text'", "() => document.createElement('div')"]) {
    await page.eval(`void (document.querySelector('gather-list').icon = ${source})`);
    await showsRegion(NOMINEE, 'en');
    assert.deepEqual((await pics()).filter((p) => p.first), [], source);
    await barIs({ shown: false, mode: 'text', note: true }, 0);
  }
  finish();
});

test('every document gets its own drawing, first in its entry and hidden from a screen reader, whatever the result and the language', async () => {
  await bare();
  await giveIcon(0);
  await give(TWO_BANKS, 0);
  await opened();
  const results = [...Object.values(SAMPLES), MIXED, EMPTY_BESIDE, EMPTY_ALONE, BARE, BARE_TWO, HOSTILE];
  for (const language of LANGS) {
    await lang(language, 0);
    for (const result of results) {
      await give(result, 0);
      await showsRegion(result, language, 0, true);
      const found = gatherList(result);
      const keys = [...found.common, ...found.some].map((entry) => entry.key);
      const drawn = (await pics()).map(({ size, ...rest }) => rest);
      assert.deepEqual(drawn, keys.map((key) => ({ doc: say(DOC, key, language), icon: key, first: true, count: 1, hidden: 'true', shown: true })));
      await barIs({ shown: keys.length > 0 });
    }
  }
  finish();
});

test('with drawings handed over, the bar offers Pictures and Full text, and the mode decides which words are on show', async () => {
  await bare();
  await give(TWO_BANKS, 0);
  await giveIcon(0);
  await barIs({ shown: false });
  await press(0);
  await showsRegion(TWO_BANKS, 'en', 0, true);
  const a = ANCHORS.en;
  const inPictures = { mode: 'pictures', shown: true, modes: [{ text: a.pictures, pressed: 'true' }, { text: a.fulltext, pressed: 'false' }], helper: a.helper, note: false, words: 0, policy: 1 };
  await barIs(inPictures);
  const pictures = await bar();
  await tapMode(0, 1);
  await barIs({ mode: 'text', modes: [{ text: a.pictures, pressed: 'false' }, { text: a.fulltext, pressed: 'true' }], helper: null, note: true, policy: 1 });
  const text = await bar();
  assert.ok(text.words > 0 && text.docs > 0 && text.tags > 0 && text.accounts > 0, 'the full text should show the wording, the documents, the tags and the accounts');
  // Pictures takes away the bank's wording and the note, and nothing else.
  for (const kept of ['docs', 'tags', 'accounts', 'policy']) assert.equal(pictures[kept], text[kept], `${kept} should be on show in both modes`);
  await tapMode(0, 0);
  await barIs(inPictures);
  await press(0);
  await barIs({ shown: false });
  finish();
});

test('the bar speaks the language of the list, keeps the mode through a change of language, and falls back to English', async () => {
  await bare();
  await give(TWO_BANKS, 0);
  await giveIcon(0);
  await opened();
  for (const mode of [0, 1]) {
    await tapMode(0, mode);
    for (const language of ['hi', 'fr', 'en']) {
      await lang(language, 0);
      const a = ANCHORS[language === 'hi' ? 'hi' : 'en'];
      await barIs({
        mode: mode === 0 ? 'pictures' : 'text',
        modes: [{ text: a.pictures, pressed: String(mode === 0) }, { text: a.fulltext, pressed: String(mode === 1) }],
        helper: mode === 0 ? a.helper : null,
      });
      assert.equal((await view()).lang, language === 'hi' ? 'hi' : 'en');
    }
  }
  finish();
});

test('a keyboard alone reaches the two modes and the helper, and the focus stays on the button just pressed', async () => {
  await open();
  await giveIcon(0);
  const a = ANCHORS.en;
  await page.eval("document.querySelector('#list-lang').focus()");
  await page.key('Tab');
  await page.key('Enter');
  await shows({ open: true });
  assert.deepEqual(await page.ax(['button']), [a.title, a.pictures, a.fulltext, a.helper, a.share].map((name) => ({ role: 'button', name, description: '' })));
  await page.key('Tab');
  await barIs({ focus: a.pictures });
  await page.key('Tab');
  await barIs({ focus: a.fulltext });
  await page.key('Enter');
  await barIs({ mode: 'text', focus: a.fulltext, helper: null });
  await page.key('Tab', { shift: true });
  await barIs({ focus: a.pictures });
  await page.key('Enter');
  await barIs({ mode: 'pictures', focus: a.pictures, helper: a.helper });
  await page.key('Tab');
  await page.key('Tab');
  await barIs({ focus: a.helper });
  // The helper shows the full text and hands the focus to its button, since its own button goes away with it.
  await page.key('Enter');
  await barIs({ mode: 'text', focus: a.fulltext, helper: null });
  finish();
});

test('a drawing source handed over after the result, or taken away, redraws the list at once and keeps it open', async () => {
  await bare();
  await give(TWO_BANKS, 0);
  await opened();
  await showsRegion(TWO_BANKS, 'en');
  await barIs({ shown: false });
  await giveIcon(0);
  await showsRegion(TWO_BANKS, 'en', 0, true);
  await barIs({ shown: true, mode: 'pictures' });
  await takeIcon(0);
  await showsRegion(TWO_BANKS, 'en');
  await barIs({ shown: false, mode: 'text', note: true });
  assert.deepEqual((await pics()).filter((p) => p.first), []);
  finish();
});

test('two lists with drawings keep their own mode and their own drawings', async () => {
  await bare(2);
  await give(NOMINEE, 0);
  await give(TERM_DEPOSIT, 1);
  await giveIcon(0);
  await giveIcon(1);
  await press(0);
  await press(1);
  await tapMode(1, 1);
  const a = ANCHORS.en;
  await barIs({ mode: 'pictures', modes: [{ text: a.pictures, pressed: 'true' }, { text: a.fulltext, pressed: 'false' }] }, 0);
  await barIs({ mode: 'text', modes: [{ text: a.pictures, pressed: 'false' }, { text: a.fulltext, pressed: 'true' }] }, 1);
  await showsRegion(NOMINEE, 'en', 0, true);
  await showsRegion(TERM_DEPOSIT, 'en', 1, true);
  assert.deepEqual((await pics(0)).map((p) => p.icon), gatherList(NOMINEE).common.map((entry) => entry.key));
  assert.deepEqual((await pics(1)).map((p) => p.icon), gatherList(TERM_DEPOSIT).common.map((entry) => entry.key));
  finish();
});

test('the bar and the drawings are big enough and readable, in both modes and both languages', async () => {
  await open();
  await giveIcon(0);
  await press(0);
  const small = [];
  const large = [];
  for (const language of LANGS) {
    await pick('#list-lang', language);
    for (const mode of [0, 1]) {
      await tapMode(0, mode);
      const now = await bar();
      assert.ok(now.heights.length >= 2 && now.heights.every((h) => h >= 44), `a button of the bar is under 44px high: ${now.heights}`);
      (mode === 0 ? large : small).push(...(await pics()).map((p) => p.size));
      await focusMode(0, 1 - mode);
      assert.equal(await readable(1 + now.docs + now.tags + now.policy + now.heights.length), true, 'the focus ring should have been measured on a button of the bar');
    }
  }
  assert.ok(Math.min(...large) >= 48, `a drawing among the pictures is ${Math.min(...large)}px wide`);
  assert.ok(Math.min(...small) >= 24 && Math.max(...small) < Math.min(...large), `a drawing beside the full text is between ${Math.min(...small)} and ${Math.max(...small)}px wide`);
  await leavesNoTrace();
  finish();
});

test('the bank\'s own words are marked as English on a Hindi list, and need no mark on an English one', async () => {
  await bare();
  await give(TWO_BANKS, 0);
  await opened();
  for (const [language, mark] of [['hi', 'en'], ['en', null]]) {
    await lang(language, 0);
    const marks = await page.eval("[...document.querySelectorAll('gather-list .gl-words')].map((words) => words.getAttribute('lang'))");
    assert.ok(marks.length > 0, 'the sample has words of the banks to mark');
    assert.deepEqual([...new Set(marks)], [mark], `the banks' words on a list in ${language}`);
  }
  finish();
});

test('drawings, modes and the helper fire no event, write to nothing the host gave, and leave no trace', async () => {
  await bare();
  await give(TWO_BANKS, 0);
  await giveIcon(0);
  await press(0);
  await tapMode(0, 1);
  await tapMode(0, 0);
  await tapHelper(0);
  await lang('hi', 0);
  await takeIcon(0);
  assert.deepEqual(await page.eval('window.__events'), []);
  assert.deepEqual(await page.eval('__mutated()'), []);
  await leavesNoTrace();
  finish();
});

// ---- sharing the list ----

// What the list hands over, for a result in a language: the text the node tests pin.
const SHARED = (language, result = TWO_BANKS) => shareText(gatherList(result), language);

test('the list offers to share itself only while it is open, in the language of the list', async () => {
  await bare();
  await give(TWO_BANKS, 0);
  await shareIs({ shown: false, button: null });
  await press(0);
  await shareIs({ shown: true, button: ANCHORS.en.share, type: 'button', status: '', role: 'status' });
  await lang('hi', 0);
  await shareIs({ button: ANCHORS.hi.share });
  await lang('fr', 0);
  await shareIs({ button: ANCHORS.en.share });
  await press(0);
  await shareIs({ shown: false, button: null });
  await press(0);
  await give(null, 0);
  await shareIs({ shown: false, button: null });
  finish();
});

test('the button gives the phone\'s share sheet the list as plain text and nothing else, in the language of the list', async () => {
  await bare();
  await give(TWO_BANKS, 0);
  await opened();
  for (const language of LANGS) {
    await lang(language, 0);
    await stub('ok', 'ok');
    await tapShare(0);
    const text = SHARED(language);
    assert.deepEqual(await sent(), { share: [{ text }], copy: [] });
    // Written out by hand: the title first, the notice last, and the list's own documents between them.
    const lines = text.split('\n');
    assert.equal(lines[0], ANCHORS[language].title);
    assert.equal(lines.at(-1), ANCHORS[language].policy);
    assert.ok(lines.includes(`- ${ANCHORS[language].claim_form}`), 'the claim form is a line of the text');
    await shareIs({ status: '' });
  }
  finish();
});

test('with no share sheet, or one that refuses, the button copies the list and says so; a share sheet the person closes leaves everything as it was', async () => {
  await bare();
  await give(TWO_BANKS, 0);
  await opened();
  const text = SHARED('en');
  await stub('none', 'ok');
  await tapShare(0);
  assert.deepEqual(await sent(), { share: [], copy: [text] });
  await shareIs({ status: ANCHORS.en.copied });
  // The person closes the share sheet: nothing is copied, and the message of the last time goes.
  await stub('abort', 'ok');
  await tapShare(0);
  assert.deepEqual(await sent(), { share: [{ text }], copy: [] });
  await shareIs({ status: '' });
  // The share sheet refuses: the list is copied instead.
  await stub('denied', 'ok');
  await tapShare(0);
  assert.deepEqual(await sent(), { share: [{ text }], copy: [text] });
  await shareIs({ status: ANCHORS.en.copied });
  finish();
});

test('when the list can be neither shared nor copied the button says so, and a new language or a new result takes the message away', async () => {
  await bare();
  await give(TWO_BANKS, 0);
  await opened();
  for (const [share, copy] of [['none', 'none'], ['none', 'denied'], ['denied', 'none'], ['denied', 'denied']]) {
    await stub(share, copy);
    await tapShare(0);
    await shareIs({ status: ANCHORS.en.failed });
    await lang('hi', 0);
    await shareIs({ status: '' });
    await lang('en', 0);
  }
  await tapShare(0);
  await shareIs({ status: ANCHORS.en.failed });
  await give(NOMINEE, 0);
  await shareIs({ status: '' });
  await lang('hi', 0);
  await tapShare(0);
  await shareIs({ status: ANCHORS.hi.failed });
  finish();
});

test('a keyboard reaches the share button after the list, presses it, and the focus stays on it', async () => {
  await bare();
  await give(TWO_BANKS, 0);
  await stub('none', 'ok');
  await opened();
  assert.deepEqual(await page.ax(['button']), [ANCHORS.en.title, ANCHORS.en.share].map((name) => ({ role: 'button', name, description: '' })));
  await page.eval("document.querySelector('gather-list button').focus()");
  await page.key('Tab');
  await shareIs({ focus: ANCHORS.en.share });
  await page.key('Enter');
  await shareIs({ status: ANCHORS.en.copied, focus: ANCHORS.en.share });
  assert.deepEqual(await sent(), { share: [], copy: [SHARED('en')] });
  await page.key('Space');
  await shareIs({ status: ANCHORS.en.copied, focus: ANCHORS.en.share });
  assert.deepEqual((await sent()).copy, [SHARED('en'), SHARED('en')]);
  finish();
});

test('two lists share on their own: the message of one is not shown by the other', async () => {
  await bare(2);
  await give(NOMINEE, 0);
  await give(TERM_DEPOSIT, 1);
  await press(0);
  await press(1);
  await stub('none', 'ok');
  await tapShare(1);
  assert.deepEqual(await sent(), { share: [], copy: [SHARED('en', TERM_DEPOSIT)] });
  await shareIs({ status: '' }, 0);
  await shareIs({ status: ANCHORS.en.copied }, 1);
  finish();
});

test('the share button and its message are big enough and readable, in both languages', async () => {
  await open();
  await press(0);
  for (const language of LANGS) {
    await pick('#list-lang', language);
    await stub('none', 'denied');
    await tapShare(0);
    await shareIs({ status: ANCHORS[language].failed });
    const now = await shareNow();
    assert.ok(now.height >= 44, `the share button is ${now.height}px high`);
    await focusShare(0);
    const { region } = await view();
    assert.equal(await readable(1 + leaves(region) + 2), true, 'the focus ring should have been measured on the share button');
  }
  await leavesNoTrace();
  finish();
});

test('sharing and copying fire no event, write to nothing the host gave, and leave no trace', async () => {
  await bare();
  await give(TWO_BANKS, 0);
  await opened();
  for (const [share, copy] of [['ok', 'ok'], ['none', 'ok'], ['abort', 'ok'], ['denied', 'denied'], ['none', 'none']]) {
    await stub(share, copy);
    await tapShare(0);
  }
  assert.deepEqual(await page.eval('window.__events'), []);
  assert.deepEqual(await page.eval('__mutated()'), []);
  await leavesNoTrace();
  finish();
});

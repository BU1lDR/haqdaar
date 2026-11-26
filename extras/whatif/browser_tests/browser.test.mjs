// The what-if panel in a real browser: real key presses and real focus, with this test playing the host page (it gives the panel a case
// and a result, hears the `case-change` event, and answers or refuses it). Run it through extras/whatif/test_browser.py, which starts
// the demo server and sets the two variables below. Expected texts come from the same dictionary the panel uses (strings.js, which
// strings.test.mjs pins to the contract), except SENTENCES and ANCHORS, which are written out by hand.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { isDeepStrictEqual } from 'node:util';
import { readFileSync } from 'node:fs';
import { launch, sleep, waitFor } from '../../voice/browser_tests/cdp.mjs';
import { diffResults } from '../../../static/extras/whatif/diff.js';
import { FIELDS, ACCOUNT_FIELDS } from '../../../static/extras/whatif/controller.js';
import { TEXT, FIELD_LABEL, VALUE_LABEL, BANK, KIND, ROUTE, NEED, DOC, say, summaryText } from '../../../static/extras/whatif/strings.js';

const { WHATIF_BROWSER, WHATIF_DEMO_URL } = process.env;
for (const [name, value] of Object.entries({ WHATIF_BROWSER, WHATIF_DEMO_URL })) {
  assert.ok(value, `${name} is not set; run this through extras/whatif/test_browser.py`);
}
const ORIGIN = new URL(WHATIF_DEMO_URL).origin;
// The only things the page may ask for: its own files and the stored samples.
const OWN_PATH = /^\/(static\/extras\/whatif\/[a-z0-9-]+\.(js|css|html)|demo\/fixtures\.json|favicon\.ico)$/;

let page;
before(async () => {
  page = await launch(WHATIF_BROWSER);
  await page.before(`(${installProbes})()`);
});
after(() => page?.close());

// ---- the three stored samples, and the answers built from them ----

const NAMES = ['two_banks_no_nominee', 'nominee_icici', 'icici_term_deposit_on_threshold'];
const stored = (name, kind) => JSON.parse(readFileSync(new URL(`../../../contract/fixtures/${name}.${kind}.json`, import.meta.url), 'utf8'));
const [R0, R1, R2] = NAMES.map((name) => ({ case: stored(name, 'case'), result: stored(name, 'result') }));

// R0's result with one route taken off the SBI plan: a change that only drops things.
const DROPPED = structuredClone(R0.result);
const sbi = DROPPED.plans.find((p) => p.account_id === 'sbi-savings');
sbi.branches = sbi.branches.filter((b) => b.route !== 'legal_heir_above_limit');

const CASE_GROUP = 'About the case';
const WHO = 'Who is making the claim?';
const WILL = 'Did the person leave a Will?';

// The sentence that counts the changes, written out for each pair of samples and for the drop-only result. Not built from strings.js.
const SENTENCES = {
  r0r1: {
    en: 'Compared with your answers. Accounts added: 1. Accounts dropped: 2. Routes added: 1. Routes dropped: 4. Documents added: 4. Documents dropped: 18.',
    hi: 'यह तुलना आपके अपने जवाबों से है। जोड़े गए खाते: 1। हटाए गए खाते: 2। जोड़े गए रास्ते: 1। हटाए गए रास्ते: 4। जोड़े गए दस्तावेज़: 4। हटाए गए दस्तावेज़: 18।',
  },
  r0r2: {
    en: 'Compared with your answers. Accounts added: 1. Accounts dropped: 2. Routes added: 2. Routes dropped: 4. Documents added: 11. Documents dropped: 18.',
    hi: 'यह तुलना आपके अपने जवाबों से है। जोड़े गए खाते: 1। हटाए गए खाते: 2। जोड़े गए रास्ते: 2। हटाए गए रास्ते: 4। जोड़े गए दस्तावेज़: 11। हटाए गए दस्तावेज़: 18।',
  },
  r1r2: {
    en: 'Compared with your answers. Accounts added: 1. Accounts dropped: 1. Routes added: 2. Routes dropped: 1. Documents added: 11. Documents dropped: 4.',
    hi: 'यह तुलना आपके अपने जवाबों से है। जोड़े गए खाते: 1। हटाए गए खाते: 1। जोड़े गए रास्ते: 2। हटाए गए रास्ते: 1। जोड़े गए दस्तावेज़: 11। हटाए गए दस्तावेज़: 4।',
  },
  dropped: {
    en: 'Compared with your answers. Routes dropped: 1. Documents dropped: 2.',
    hi: 'यह तुलना आपके अपने जवाबों से है। हटाए गए रास्ते: 1। हटाए गए दस्तावेज़: 2।',
  },
};

// Texts and shapes written out by hand, so a change to a table in strings.js cannot move the expectation with it.
const ANCHORS = {
  legends: ['About the case', 'State Bank of India, Savings account (sbi-savings)', 'HDFC Bank, Savings account (hdfc-savings)'],
  caseLabels: [
    'Who is making the claim?',
    'Did the person leave a Will?',
    'Has a court granted probate of the Will?',
    'Is anyone contesting the claim?',
    'Is there a court order restraining payment?',
  ],
  caseValues: ['A legal heir', 'No', "Don't know", 'No', 'No'],
  accountValues: ['One holder', "Don't know", "Don't know", 'No'],
  roleOptions: [
    ['nominee', 'A nominee'],
    ['surviving_holder', 'A surviving joint holder'],
    ['legal_heir', 'A legal heir'],
    ['unknown', "Don't know"],
  ],
  iciciAdded: [
    { label: 'Routes added', items: ['Nominee or surviving holder'] },
    {
      label: 'Documents added',
      items: [
        'Claim form — Required',
        'Death certificate — Required',
        'Identity and address proof (Officially Valid Document) — Required',
        'Acknowledgement receipt for deposit accounts — Required',
      ],
    },
  ],
  headings: [
    ['ICICI Bank, Savings account (icici-savings)', 'Plan added'],
    ['State Bank of India, Savings account (sbi-savings)', 'Plan dropped'],
    ['HDFC Bank, Savings account (hdfc-savings)', 'Plan dropped'],
  ],
  droppedSets: [
    { label: 'Routes dropped', items: ["Legal heirs, amount above the bank's limit"] },
    { label: 'Documents dropped', items: ['Bond of surety from a third party — The bank may ask for this', 'Succession Certificate — Required'] },
  ],
  hindiTitle: 'अगर कोई जवाब अलग होता तो?',
  hindiFirstLabel: 'दावा कौन कर रहा है?',
};

// Answers a host could give that are not what the panel expects: markup in every place a text could come from.
const MARKUP = '<img src=x onerror="window.__pwned=1">';
const HOSTILE_CASE = {
  ...R0.case,
  accounts: [{ ...R0.case.accounts[0], id: 'a<b>1', bank: '<b>bank</b>', kind: '<i>kind</i>', nominee: '<b>maybe</b>' }],
};
const HOSTILE_RESULT = {
  plans: [
    {
      account_id: 'a<b>1',
      bank: '<b>bank</b>',
      kind: '<i>kind</i>',
      branches: [
        {
          route: MARKUP,
          checklist: [{ need: '<u>need</u>', docs: [{ key: '<script>window.__pwned=2</script>' }] }],
          alternatives: [[{ need: '<s>alt</s>', docs: [{ key: '<b>alt</b>' }] }]],
        },
      ],
    },
  ],
};

// ---- what the panel should show, worked out from a case and a diff ----

const withCase = (c, change) => ({ ...c, ...change });
const withAccount = (c, id, change) => ({ ...c, accounts: c.accounts.map((a) => (a.id === id ? { ...a, ...change } : a)) });

const rowsOf = (table, values, lang) =>
  Object.entries(table).map(([field, options]) => ({
    label: say(FIELD_LABEL, field, lang),
    value: say(VALUE_LABEL[field], values[field], lang),
    shown: true,
    options: options.map((v) => [v, say(VALUE_LABEL[field], v, lang)]),
  }));
const groupsOf = (c, lang) => [
  { legend: say(TEXT, 'caseGroup', lang), rows: rowsOf(FIELDS, c, lang) },
  ...c.accounts.map((a) => ({
    legend: `${say(BANK, a.bank, lang)}, ${say(KIND, a.kind, lang)} (${a.id})`,
    rows: rowsOf(ACCOUNT_FIELDS, a, lang),
  })),
];

const docLine = (doc, lang) => {
  const label = say(DOC, doc.key, lang);
  return doc.needs.length ? `${label} — ${doc.needs.map((n) => say(NEED, n, lang)).join(', ')}` : label;
};
const setsOf = (c, lang) =>
  [
    ['routesAdded', c.routes.added.map((r) => say(ROUTE, r, lang))],
    ['routesDropped', c.routes.removed.map((r) => say(ROUTE, r, lang))],
    ['docsAdded', c.docs.added.map((d) => docLine(d, lang))],
    ['docsDropped', c.docs.removed.map((d) => docLine(d, lang))],
  ]
    .filter(([, items]) => items.length > 0)
    .map(([name, items]) => ({ label: say(TEXT, name, lang), items }));
const STATE = { added: 'planAdded', removed: 'planDropped', kept: 'planChanged' };
const changesOf = (diff, lang) =>
  diff.ok && diff.accounts.length > 0
    ? {
        title: say(TEXT, 'changesTitle', lang),
        accounts: diff.accounts.map((a) => ({
          heading: `${say(BANK, a.bank, lang)}, ${say(KIND, a.kind, lang)} (${a.account_id})`,
          state: say(TEXT, STATE[a.state], lang),
          sets: setsOf(a, lang),
        })),
      }
    : null;

// What the browser's accessibility tree should list for the groups and their selects, in order.
const axOf = (groups) =>
  groups.flatMap((g) => [
    { role: 'group', name: g.legend, description: '' },
    ...g.rows.map((r) => ({ role: 'combobox', name: r.label, description: '' })),
  ]);
const BANNER = (lang) => ({ text: say(TEXT, 'banner', lang), button: say(TEXT, 'back', lang) });

// ---- the page side: probes installed before every page, then the host's moves ----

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
    const root = document.querySelector('what-if-panel');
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
    const root = document.querySelector('what-if-panel');
    const focused = root.contains(document.activeElement) ? document.activeElement : null;
    if (!focused) return null;
    const style = getComputedStyle(focused);
    const [r, g, b, alpha = 1] = channels(style.outlineColor);
    const drawn = alpha === 1 && style.outlineStyle !== 'none' && parseFloat(style.outlineWidth) > 0;
    return { ratio: drawn ? rounded(ratioOf(luminance([r, g, b]), luminance(behind(focused.parentElement)))) : 1 };
  };

  // Every case-change event the panel sends, as the host sees it.
  window.__events = [];
  window.addEventListener(
    'case-change',
    (event) =>
      window.__events.push({
        keys: Object.keys(event.detail ?? {}),
        case: structuredClone(event.detail?.case),
        bubbles: event.bubbles,
        composed: event.composed,
        target: event.target?.localName,
      }),
    true,
  );

  // Everything the host hands the panel is kept with its JSON, so a later look shows whether the panel wrote to it.
  window.__handed = [];
  window.__hand = (...values) => values.forEach((v) => window.__handed.push([v, JSON.stringify(v)]));
  window.__mutated = () => window.__handed.flatMap(([v, json], at) => (JSON.stringify(v) === json ? [] : [at]));

  // What a person sees, read by structure and never by class name.
  window.__view = () => {
    const panel = document.querySelector('what-if-panel');
    const text = (node) => node?.textContent ?? null;
    const button = panel.querySelector('button');
    const section = panel.querySelector('section');
    const active = document.activeElement;
    return {
      shown: seen(panel),
      marked: panel.hasAttribute('data-whatif'),
      title: text(panel.querySelector('h2')),
      banner: button && seen(button) ? { text: text(button.parentElement.querySelector('p')), button: button.textContent } : null,
      status: text(panel.querySelector('[role=status]')),
      groups: [...panel.querySelectorAll('fieldset')].map((fs) => ({
        legend: text(fs.querySelector('legend')),
        rows: [...fs.querySelectorAll('select')].map((s) => ({
          label: text(s.labels?.[0]),
          value: s.selectedIndex < 0 ? null : s.options[s.selectedIndex].textContent,
          shown: seen(s),
          options: [...s.options].map((o) => [o.value, o.textContent]),
        })),
      })),
      changes:
        section && seen(section)
          ? {
              title: text(section.querySelector('h3')),
              accounts: [...section.querySelectorAll(':scope > ul > li')].map((li) => {
                const [heading, state, ...rest] = li.children;
                const sets = [];
                for (let at = 0; at < rest.length; at += 2) {
                  sets.push({ label: text(rest[at]), items: [...(rest[at + 1]?.children ?? [])].map((i) => i.textContent) });
                }
                return { heading: text(heading), state: text(state), sets };
              }),
            }
          : null,
      focus: active && active !== panel && panel.contains(active) ? { tag: active.localName, name: nameOf(active) } : null,
    };
  };
}

// The host's moves. Each body runs in the page; an argument is never undefined (it would not survive the trip).
const inPage = (fn) => (...args) => page.eval(`(${fn})(...${JSON.stringify(args)})`);
// Both at once, in one tick, as a host should; give(null, null) clears the panel.
const give = inPage((c, r) => {
  const p = document.querySelector('what-if-panel');
  window.__hand(c, r);
  p.case = c;
  p.result = r;
});
// One property alone.
const set = inPage((name, value) => {
  window.__hand(value);
  document.querySelector('what-if-panel')[name] = value;
});
// The answer to the newest request: a copy of the case the panel asked about, with the result the host chose.
const answer = inPage((result) => {
  const p = document.querySelector('what-if-panel');
  const c = structuredClone(window.__events.at(-1).case);
  window.__hand(c, result);
  p.case = c;
  p.result = result;
});
// The host says the rules do not cover the newest request.
const refuse = inPage(() => document.querySelector('what-if-panel').noRoute(structuredClone(window.__events.at(-1).case)));
// Changes one select the way a person does (focus, new value, a change event). Returns the status at once, so a waiting state is
// asserted without a race.
const choose = inPage((legend, label, value) => {
  const p = document.querySelector('what-if-panel');
  const fs = [...p.querySelectorAll('fieldset')].find((f) => f.querySelector('legend')?.textContent === legend);
  if (!fs) throw new Error(`no group with the legend ${JSON.stringify(legend)}`);
  const s = [...fs.querySelectorAll('select')].find((x) => x.labels?.[0]?.textContent === label);
  if (!s) throw new Error(`no select labelled ${JSON.stringify(label)} in ${JSON.stringify(legend)}`);
  s.focus();
  window.__node = s;
  s.value = value;
  s.dispatchEvent(new Event('change', { bubbles: true }));
  return window.__view().status;
});
const attr = inPage((name, value) => document.querySelector('what-if-panel').setAttribute(name, value));
// Remember which element has focus now, and later ask whether that same element still has it.
const markFocus = inPage(() => {
  if (document.activeElement === document.body) throw new Error('nothing has focus to mark');
  window.__node = document.activeElement;
});
const focusKept = inPage(() => document.activeElement === window.__node && window.__node.isConnected);
const clickBack = inPage(() => {
  const b = document.querySelector('what-if-panel button');
  if (!b || b.getClientRects().length === 0) throw new Error('the Back button is not on show');
  b.click();
  return window.__view().status;
});
// The demo page's own controls.
const pick = inPage((selector, value) => {
  const s = document.querySelector(selector);
  s.value = value;
  s.dispatchEvent(new Event('change', { bubbles: true }));
});
const check = inPage((selector, on) => {
  const b = document.querySelector(selector);
  if (b.checked !== on) b.click();
});

// ---- this side: reading, waiting, and the checks every test ends with ----

const view = () => page.eval('__view()');
const events = () => page.eval('__events');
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
// Exactly n case-change events have arrived, and no more arrive soon after.
async function eventsAre(n) {
  try {
    await waitFor(async () => (await events()).length === n, `${n} case-change event(s)`, 2000);
  } catch (error) {
    assert.equal((await events()).length, n);
    throw error;
  }
  await sleep(100);
  assert.equal((await events()).length, n, 'another case-change event arrived');
}
async function open() {
  await page.goto(WHATIF_DEMO_URL);
  if (!(await page.eval("Boolean(customElements.get('what-if-panel'))"))) {
    const status = await page.eval("performance.getEntriesByType('navigation')[0]?.responseStatus ?? null");
    assert.fail(`<what-if-panel> was never defined; the page answered ${status} and reported ${JSON.stringify(page.problems())}`);
  }
  // The load event can fire before the demo script's top-level await has ended.
  await page.until("document.querySelector('#sample-case')?.options.length > 0", 'the demo page to load its samples', 4000);
}
// The panel alone on the page, with no demo host answering it: the test is the host.
async function bare() {
  await open();
  await page.eval("document.body.replaceChildren(document.createElement('what-if-panel')); window.__events.length = 0; window.__handed.length = 0");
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
// No script error, no console warning, and nothing asked for beyond the panel's own files.
function finish() {
  assert.deepEqual(page.problems(), []);
  for (const r of page.requests()) {
    const u = new URL(r.url);
    assert.equal(u.origin, ORIGIN, `a request left the demo origin: ${r.url}`);
    assert.match(u.pathname, OWN_PATH, `a request for something that is not the panel's own: ${r.url}`);
    assert.equal(r.method, 'GET');
  }
}

// ---- the tests ----

// R0's case with the first answer flipped, which is what the panel asks the host about.
const CHANGED = withCase(R0.case, { claimant_role: 'nominee' });
const DIFF_01 = diffResults(R0.result, R1.result);
const WAITING = { en: TEXT.waiting.en, hi: TEXT.waiting.hi };

// The panel alone, showing R0, with one answer flipped and the host answering the request with `result`.
async function flipAndAnswer(result) {
  await bare();
  await give(R0.case, R0.result);
  await shows({ shown: true, marked: false, groups: groupsOf(R0.case, 'en') });
  assert.equal(await choose(CASE_GROUP, WHO, 'nominee'), WAITING.en);
  await eventsAre(1);
  await answer(result);
}

test('the demo page opens on its first sample, with no what-if on, readable and leaving no trace', async () => {
  await open();
  await shows({ shown: true, marked: false, title: TEXT.title.en, banner: null, status: '', changes: null, groups: groupsOf(R0.case, 'en') });
  const { groups } = await view();
  assert.deepEqual(groups.map((g) => g.legend), ANCHORS.legends);
  assert.deepEqual(groups[0].rows.map((r) => r.label), ANCHORS.caseLabels);
  assert.deepEqual(groups[0].rows.map((r) => r.value), ANCHORS.caseValues);
  assert.deepEqual(groups[1].rows.map((r) => r.value), ANCHORS.accountValues);
  assert.deepEqual(groups[0].rows[0].options, ANCHORS.roleOptions);
  await readable(25);
  await leavesNoTrace();
  finish();
});

test('what the host has not given, or has given as garbage, leaves the panel hidden', async () => {
  await bare();
  await shows({ shown: false });
  await give(R0.case, R0.result);
  await shows({ shown: true });
  await give(null, null);
  await shows({ shown: false });
  await give(R0.case, R0.result);
  await shows({ shown: true });
  await set('case', { accounts: 'none' });
  await shows({ shown: false });
  finish();
});

test('flipping one answer sends one case-change with a changed copy of the case, and waits for the host', async () => {
  await bare();
  await give(R0.case, R0.result);
  await shows({ groups: groupsOf(R0.case, 'en'), marked: false });
  // The browser lists its tree level by level (all the groups, then all the selects), so each role is compared on its own, in order.
  // Which select sits in which group is pinned by the page structure that shows() has just checked.
  const tree = await page.ax(['group', 'combobox']);
  const wanted = axOf(groupsOf(R0.case, 'en'));
  for (const role of ['group', 'combobox']) {
    assert.deepEqual(tree.filter((node) => node.role === role), wanted.filter((node) => node.role === role));
  }
  assert.equal((await page.live())[0].live, 'polite');
  assert.equal(await choose(CASE_GROUP, WHO, 'nominee'), WAITING.en);
  await eventsAre(1);
  assert.deepEqual((await events())[0], { keys: ['case'], case: CHANGED, bubbles: true, composed: true, target: 'what-if-panel' });
  await shows({ status: WAITING.en, marked: false, banner: null, changes: null, groups: groupsOf(CHANGED, 'en') });
  assert.equal(await focusKept(), true);
  assert.deepEqual(await page.eval('__mutated()'), []);
  await readable(25);
  finish();
});

test('an answer with other routes turns the what-if on: banner, counts and what changed, with focus kept', async () => {
  await flipAndAnswer(R1.result);
  await shows({
    marked: true,
    banner: BANNER('en'),
    status: SENTENCES.r0r1.en,
    groups: groupsOf(CHANGED, 'en'),
    changes: changesOf(DIFF_01, 'en'),
    focus: { tag: 'select', name: WHO },
  });
  const { changes } = await view();
  assert.deepEqual(changes.accounts.map((a) => [a.heading, a.state]), ANCHORS.headings);
  assert.deepEqual(changes.accounts[0].sets, ANCHORS.iciciAdded);
  assert.equal(await focusKept(), true);
  assert.deepEqual(await page.eval('__mutated()'), []);
  await readable(30);
  finish();
});

test('a change that only drops things shows only the drops', async () => {
  await flipAndAnswer(DROPPED);
  await shows({ marked: true, status: SENTENCES.dropped.en });
  const { changes } = await view();
  assert.deepEqual(changes.accounts.map((a) => a.heading), [ANCHORS.headings[1][0]]);
  assert.deepEqual(changes.accounts[0].sets, ANCHORS.droppedSets);
  finish();
});

test('Back to my answers asks for the starting answers again; once they are answered the what-if is over', async () => {
  await flipAndAnswer(R1.result);
  await shows({ marked: true });
  assert.equal(await clickBack(), WAITING.en);
  await eventsAre(2);
  assert.deepEqual((await events())[1].case, R0.case);
  await answer(R0.result);
  await shows({ marked: false, banner: null, changes: null, status: TEXT.returned.en, groups: groupsOf(R0.case, 'en'), focus: { tag: 'select', name: WHO } });
  assert.deepEqual(await page.eval('__mutated()'), []);
  finish();
});

test('a change the rules do not cover leaves the page as it was and says so', async () => {
  await bare();
  await give(R0.case, R0.result);
  await choose(CASE_GROUP, WHO, 'nominee');
  await eventsAre(1);
  await refuse();
  await shows({ status: TEXT.noRoute.en, marked: false, banner: null, changes: null, groups: groupsOf(R0.case, 'en') });
  // the next change is asked afresh, from the answers on show, and the message goes
  assert.equal(await choose(CASE_GROUP, WILL, 'yes'), WAITING.en);
  await eventsAre(2);
  assert.deepEqual((await events())[1].case, withCase(R0.case, { will: 'yes' }));
  finish();
});

test('with no answer in time the panel says so, puts the answers back, and ignores a late answer', async () => {
  await bare();
  await attr('timeout-ms', '300');
  await give(R0.case, R0.result);
  await choose(CASE_GROUP, WHO, 'nominee');
  await eventsAre(1);
  await shows({ status: TEXT.timeout.en, marked: false, groups: groupsOf(R0.case, 'en') }, 3000);
  await answer(R1.result);
  await sleep(200);
  await shows({ status: TEXT.timeout.en, marked: false, banner: null, changes: null, groups: groupsOf(R0.case, 'en') });
  finish();
});

test('in Hindi every word the panel writes is Hindi, in the same places, and English comes back with the attribute', async () => {
  await bare();
  await attr('lang', 'hi');
  await give(R0.case, R0.result);
  await shows({ title: ANCHORS.hindiTitle, groups: groupsOf(R0.case, 'hi') });
  assert.equal((await view()).groups[0].rows[0].label, ANCHORS.hindiFirstLabel);
  await choose(say(TEXT, 'caseGroup', 'hi'), say(FIELD_LABEL, 'claimant_role', 'hi'), 'nominee');
  await eventsAre(1);
  await answer(R1.result);
  await shows({ marked: true, banner: BANNER('hi'), status: SENTENCES.r0r1.hi, changes: changesOf(DIFF_01, 'hi'), groups: groupsOf(CHANGED, 'hi') });
  await readable(30);
  await attr('lang', 'en');
  await shows({ title: TEXT.title.en, banner: BANNER('en'), status: SENTENCES.r0r1.en, changes: changesOf(DIFF_01, 'en'), groups: groupsOf(CHANGED, 'en') });
  finish();
});

test('markup in what the host gives is shown as text and never run', async () => {
  await bare();
  await give(HOSTILE_CASE, HOSTILE_RESULT);
  const legend = '<b>bank</b>, <i>kind</i> (a<b>1)';
  await shows({ shown: true, marked: false });
  await choose(legend, say(FIELD_LABEL, 'holders', 'en'), 'joint');
  await eventsAre(1);
  await answer(R1.result);
  await shows({ marked: true });
  const found = await page.eval(`(() => {
    const p = document.querySelector('what-if-panel');
    return { pwned: window.__pwned ?? null, markup: p.querySelectorAll('img, script, b, i, u, s').length, text: p.textContent };
  })()`);
  assert.equal(found.pwned, null);
  assert.equal(found.markup, 0);
  for (const shown of [legend, '<i>kind</i>', MARKUP, '<u>need</u>', '<script>window.__pwned=2</script>']) {
    assert.ok(found.text.includes(shown), `${shown} is not on show as text`);
  }
  assert.deepEqual(await page.eval('__mutated()'), []);
  finish();
});

test('on the demo page the stand-in host answers each change from the stored samples, and Back returns', async () => {
  const plan = () => page.eval("document.querySelector('#plan').textContent");
  await open();
  assert.match(await plan(), /sbi-savings/);
  assert.equal(await choose(CASE_GROUP, WHO, 'nominee'), WAITING.en);
  await shows({ marked: true, status: SENTENCES.r0r1.en, changes: changesOf(DIFF_01, 'en') });
  assert.match(await plan(), /icici-savings/);
  await pick('#answer-with', NAMES[2]);
  await choose(CASE_GROUP, WILL, 'yes');
  await shows({ marked: true, status: SENTENCES.r0r2.en });
  assert.equal(await clickBack(), WAITING.en);
  await shows({ marked: false, status: TEXT.returned.en, changes: null, groups: groupsOf(R0.case, 'en') });
  assert.match(await plan(), /sbi-savings/);
  await check('#cannot-route', true);
  await choose(CASE_GROUP, WHO, 'nominee');
  await shows({ marked: false, status: TEXT.noRoute.en, groups: groupsOf(R0.case, 'en') });
  await check('#cannot-route', false);
  await pick('#sample-case', NAMES[2]);
  await shows({ marked: false, status: '', changes: null, groups: groupsOf(R2.case, 'en') });
  finish();
});

test('with the keyboard alone: change an answer, step back to Back, press it, and focus lands on the first answer', async () => {
  await bare();
  await give(R0.case, R0.result);
  await shows({ shown: true });
  await page.eval("document.querySelector('what-if-panel select').focus()");
  await page.key('ArrowDown');
  await eventsAre(1);
  const flipped = withCase(R0.case, { claimant_role: 'unknown' });
  assert.deepEqual((await events())[0].case, flipped);
  await answer(R1.result);
  await shows({ marked: true, focus: { tag: 'select', name: WHO } });
  await page.key('Tab', { shift: true });
  await shows({ focus: { tag: 'button', name: BANNER('en').button } });
  assert.equal(await readable(30), true, 'no focus ring was measured on the Back button');
  await page.key('Enter');
  await eventsAre(2);
  await answer(R0.result);
  await shows({ marked: false, banner: null, status: TEXT.returned.en, focus: { tag: 'select', name: WHO } });
  finish();
});

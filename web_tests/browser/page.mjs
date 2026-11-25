// The page, driven in a real headless browser (see cdp.mjs) against the real app with fake model clients.
// app/test_browser.py serves the app and runs this file, with PAGE_URL (intake and Q&A on), BARE_URL (no model at all) and BROWSER.
// NAVIGATOR_SHOTS=<folder> saves a full-page screenshot of every scene, for looking at.
// Not named *.test.mjs on purpose: it needs a server and a browser, so a plain `node --test` leaves it alone.
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { launch } from './cdp.mjs';
import { SAMPLE, blankValues, buildDraft, draftToValues, valuesFromFormData } from '../../static/card.js';
import { t } from '../../static/strings.js';
import { fmtDate, resultView } from '../../static/view.js';

const { PAGE_URL, BARE_URL, BROWSER, NAVIGATOR_SHOTS } = process.env;

let browser;
before(async () => { browser = await launch(BROWSER); });
after(async () => { await browser?.close(); });

/** One scene: a fresh page in a fresh browser context, opened at `url` and given time to ask the server what it can do;
 *  whatever the browser complained about fails it, except what `allow` names (the browser logs a refusal from the server as a failed load). */
function scene(name, fn, { url = PAGE_URL, allow = [] } = {}) {
  test(name, async () => {
    const page = await browser.newPage();
    try {
      await page.goto(url);
      await page.until('the page to be ready', () => { const m = document.querySelector('main'); return m !== null && !m.hasAttribute('aria-busy'); });
      await fn(page);
      assert.deepEqual(page.problems({ allow }), [], 'the browser complained');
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
  document.body.append(renderResult(r, l, d));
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
  document.body.append(renderProblem(p, l));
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
  await problemIn(page, { ok: false, status: 422, slug: 'incomplete', pointers: ['/accounts/1/kind', '/accounts'] }, 'hi');
  const item = `${hi('card.account', { n: 2 })}, ${hi('q.kind')}: ${hi('card.missing')}`;
  assert.equal(await problemSays(page), `${hi('error.heading')} ${hi('error.incomplete')} ${item} ${hi('card.missing.accounts')}`);
  assert.deepEqual(await problemLinks(page), [[item, '#/accounts/1/kind']], 'an item for a question on the card leads to it; one with nothing to lead to does not');
});

scene('on a Hindi page the amounts that are not valid are listed in Hindi, each leading to its box', async (page) => {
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
const working = (page) => page.eval(() => { const el = document.querySelector('[role="status"]'); return el === null ? null : el.innerText.trim(); });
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

// This scene changes on the day the Hindi has been reviewed (HINDI_REVIEWED in static/strings.js); web_tests/strings.test.mjs says when.
scene('choosing Hindi puts the page in Hindi, with a notice that the Hindi has not been reviewed; choosing English takes the notice away', async (page) => {
  await page.choose('#lang', 'hi');
  assert.deepEqual(await page.eval(() => ({ html: document.documentElement.lang, title: document.title, chosen: document.getElementById('lang').value })),
    { html: 'hi', title: hi('app.title'), chosen: 'hi' }, 'the page says it is Hindi, in its title too, and the choice shows what was chosen');
  assert.ok((await page.ax()).some((n) => n.role === 'heading' && n.name === hi('app.title') && n.props.level === 1), 'the main heading is Hindi');
  const said = await page_says(page);
  const at = (s) => said.indexOf(squash(s));
  assert.ok(at(hi('hindi.unreviewed')) >= 0, 'says the Hindi has not been reviewed');
  assert.ok(at(hi('hindi.unreviewed')) < at(hi('app.purpose')), 'and says it before anything else the page has to say');
  assert.equal(at(en('app.purpose')), -1, 'no English is left in the words of the page');
  assert.equal(await focused(page), 'lang', 'the reader is left on the control they used');

  await page.choose('#lang', 'en');
  assert.deepEqual(await page.eval(() => ({ html: document.documentElement.lang, title: document.title, chosen: document.getElementById('lang').value })),
    { html: 'en', title: en('app.title'), chosen: 'en' }, 'and back to English');
  const back = await page_says(page);
  assert.ok(back.includes(squash(en('app.purpose'))), 'the English words are back');
  assert.equal(back.includes(squash(hi('hindi.unreviewed'))) || back.includes(squash(en('hindi.unreviewed'))), false, 'with no notice about the Hindi');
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

// The page, driven in a real headless browser (see cdp.mjs) against the real app with fake model clients.
// app/test_browser.py serves the app and runs this file, with PAGE_URL (intake and Q&A on), BARE_URL (no model at all) and BROWSER.
// NAVIGATOR_SHOTS=<folder> saves a full-page screenshot of every scene, for looking at.
// Not named *.test.mjs on purpose: it needs a server and a browser, so a plain `node --test` leaves it alone.
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { launch } from './cdp.mjs';
import { SAMPLE, buildDraft, draftToValues, valuesFromFormData } from '../../static/card.js';
import { t } from '../../static/strings.js';
import { fmtDate } from '../../static/view.js';

const { PAGE_URL, BARE_URL, BROWSER, NAVIGATOR_SHOTS } = process.env;

let browser;
before(async () => { browser = await launch(BROWSER); });
after(async () => { await browser?.close(); });

/** One scene: a fresh page in a fresh browser context, opened at `url` and given time to ask the server what it can do;
 *  whatever the browser complained about fails it. */
function scene(name, fn, { url = PAGE_URL } = {}) {
  test(name, async () => {
    const page = await browser.newPage();
    try {
      await page.goto(url);
      await page.until('the page to be ready', () => { const m = document.querySelector('main'); return m !== null && !m.hasAttribute('aria-busy'); });
      await fn(page);
      assert.deepEqual(page.problems(), [], 'the browser complained');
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
// Each condition is one line: its own words, then how sure it is, and not the other word.
function checkConditions(where, found, expected) {
  for (const c of expected) {
    const now = en(`status.${c.status}`);
    assert.equal(itemAbout(found, c.text.en), squash(`${c.text.en} ${now}`), `${where}: "${c.text.en}" says "${now}"`);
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
});

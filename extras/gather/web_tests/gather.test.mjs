// The pure part of the gathering list: a CaseResult in, the documents grouped by their shared key out. No page, no network.
// The tests build small results by hand (the shapes are the contract's), and also read the three stored sample results.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { gatherList, bankWords, shareText, TAGS } from '../../../static/extras/gather/gather.js';
import { DOC, KIND, TAG, TEXT } from '../../../static/extras/gather/strings.js';

// ---- small builders for the contract's shapes ----

const doc = (key, name = `${key} (name)`, form) => ({ key, name, ...(form ? { form } : {}), citations: [] });
const item = (need, ...docs) => ({ need, docs });
const branch = (route, checklist, alternatives = []) => ({ route, conditions: [], checklist, alternatives, notes: [], citations: [] });
const plan = (account_id, bank, kind, ...branches) => ({ account_id, bank, kind, threshold: null, branches, notes: [] });
const result = (...plans) => ({ plans, notes: [] });
const required = (key, ...more) => item('required', doc(key), ...more.map((k) => doc(k)));

const keys = (entries) => entries.map((e) => e.key);
const tagsAt = (entry, account) => entry.at.find((a) => a.account_id === account).tags;
const entryOf = (found, key) => [...found.common, ...found.some].find((e) => e.key === key);

const deepFreeze = (value) => {
  if (value && typeof value === 'object') Object.values(value).forEach(deepFreeze);
  return Object.freeze(value);
};
const stored = (name) => JSON.parse(readFileSync(new URL(`../../../contract/fixtures/${name}.result.json`, import.meta.url), 'utf8'));

const NOTHING = { ok: false, accounts: [], common: [], some: [] };

// ---- what is not a result ----

test('anything that is not a result gives ok false and an empty list', () => {
  for (const input of [undefined, null, 'result', 3, true, [], {}, { plans: 'none' }, { plans: {} }, { plans: null }]) {
    assert.deepEqual(gatherList(input), NOTHING, JSON.stringify(input));
  }
});

test('a result with no plans is a result with nothing to gather', () => {
  assert.deepEqual(gatherList(result()), { ok: true, accounts: [], common: [], some: [] });
});

// ---- grouping ----

const SBI = plan('sbi-savings', 'sbi', 'savings', branch('legal_heir_up_to_limit', [required('claim_form'), required('death_proof'), required('ovd')]));
const HDFC = plan('hdfc-savings', 'hdfc', 'savings', branch('legal_heir_up_to_limit', [required('claim_form'), required('death_proof'), required('indemnity_bond')]));

test('one account: every document is common, and the account is named with how many kinds of document it lists', () => {
  const found = gatherList(result(SBI));
  assert.equal(found.ok, true);
  assert.deepEqual(found.accounts, [{ account_id: 'sbi-savings', bank: 'sbi', kind: 'savings', count: 3 }]);
  assert.deepEqual(keys(found.common), ['claim_form', 'death_proof', 'ovd']);
  assert.deepEqual(found.some, []);
});

test('a document key listed for every account is common; one listed for only some accounts is not', () => {
  const found = gatherList(result(SBI, HDFC));
  assert.deepEqual(keys(found.common), ['claim_form', 'death_proof']);
  assert.deepEqual(keys(found.some), ['ovd', 'indemnity_bond']);
  assert.deepEqual(entryOf(found, 'ovd').at.map((a) => a.account_id), ['sbi-savings']);
  assert.deepEqual(entryOf(found, 'indemnity_bond').at.map((a) => a.account_id), ['hdfc-savings']);
  assert.deepEqual(entryOf(found, 'claim_form').at.map((a) => a.account_id), ['sbi-savings', 'hdfc-savings']);
});

test('each place a document is listed carries the account it belongs to', () => {
  const [at] = entryOf(gatherList(result(SBI)), 'ovd').at;
  assert.equal(at.account_id, 'sbi-savings');
  assert.equal(at.bank, 'sbi');
  assert.equal(at.kind, 'savings');
});

test('entries come in the order a walk of the result meets them: plans in case order, routes in order, the checklist before the packages', () => {
  const first = plan('one', 'sbi', 'savings',
    branch('r1', [required('a'), required('b')], [[required('x')], [required('y')]]),
    branch('r2', [required('c')]));
  const second = plan('two', 'hdfc', 'savings', branch('r1', [required('d'), required('a')]));
  const found = gatherList(result(first, second));
  assert.deepEqual(keys(found.common), ['a']);
  assert.deepEqual(keys(found.some), ['b', 'x', 'y', 'c', 'd']);
});

test('an account that lists nothing is still named, with a count of zero, and nothing then counts as common', () => {
  const found = gatherList(result(SBI, plan('empty', 'icici', 'savings')));
  assert.deepEqual(found.accounts.map((a) => [a.account_id, a.count]), [['sbi-savings', 3], ['empty', 0]]);
  assert.deepEqual(found.common, []);
  assert.deepEqual(keys(found.some), ['claim_form', 'death_proof', 'ovd']);
});

// ---- what each listing says about a document: the tags ----

const TWO_ROUTES = plan('acct', 'sbi', 'savings',
  branch('up_to', [
    required('always'),
    item('required', doc('either_a'), doc('either_b')),
    required('here_only'),
    item('if_applicable', doc('maybe')),
    item('bank_may_ask', doc('asked')),
    required('shape_changes'),
  ]),
  branch('above', [required('always'), item('required', doc('either_a'), doc('either_b')), item('bank_may_ask', doc('asked'))], [
    [required('in_package')],
    [required('shape_changes'), item('if_applicable', doc('package_maybe'))],
  ]));

test('tags: required as a plain item on every route is needed', () => {
  assert.deepEqual(tagsAt(entryOf(gatherList(result(TWO_ROUTES)), 'always'), 'acct'), ['needed']);
});

test('tags: required as a plain item on some routes only is some_routes, not needed', () => {
  assert.deepEqual(tagsAt(entryOf(gatherList(result(TWO_ROUTES)), 'here_only'), 'acct'), ['some_routes']);
});

test('tags: a required document that is one of several alternatives, or inside a package, is a choice and never needed', () => {
  const found = gatherList(result(TWO_ROUTES));
  assert.deepEqual(tagsAt(entryOf(found, 'either_a'), 'acct'), ['choice']);
  assert.deepEqual(tagsAt(entryOf(found, 'either_b'), 'acct'), ['choice']);
  assert.deepEqual(tagsAt(entryOf(found, 'in_package'), 'acct'), ['choice']);
});

test('tags: if_applicable and may_ask follow the need of the item the document sits in, whatever its shape', () => {
  const found = gatherList(result(TWO_ROUTES));
  assert.deepEqual(tagsAt(entryOf(found, 'maybe'), 'acct'), ['if_applicable']);
  assert.deepEqual(tagsAt(entryOf(found, 'package_maybe'), 'acct'), ['if_applicable']);
  assert.deepEqual(tagsAt(entryOf(found, 'asked'), 'acct'), ['may_ask']);
});

test('tags: a document the bank may ask for is never needed, even when it is on every route', () => {
  const found = gatherList(result(TWO_ROUTES));
  assert.ok(!tagsAt(entryOf(found, 'asked'), 'acct').includes('needed'));
  assert.ok(!tagsAt(entryOf(found, 'asked'), 'acct').includes('some_routes'));
});

test('tags: a document plain on one route and in a package on the other carries both, in the fixed order', () => {
  assert.deepEqual(tagsAt(entryOf(gatherList(result(TWO_ROUTES)), 'shape_changes'), 'acct'), ['some_routes', 'choice']);
});

test('tags come out in the fixed order whatever order they were met in', () => {
  const found = gatherList(result(plan('a', 'sbi', 'savings',
    branch('r1', [item('bank_may_ask', doc('k'))], [[item('required', doc('k'))]]),
    branch('r2', [item('if_applicable', doc('k'))]),
    branch('r3', [required('k')]))));
  assert.deepEqual(tagsAt(entryOf(found, 'k'), 'a'), ['some_routes', 'choice', 'if_applicable', 'may_ask']);
  assert.deepEqual(TAGS, ['needed', 'some_routes', 'choice', 'if_applicable', 'may_ask']);
});

test('tags are per account: the same key can be needed at one bank and a choice at another', () => {
  const plain = plan('a', 'sbi', 'savings', branch('r', [required('k')]));
  const either = plan('b', 'hdfc', 'savings', branch('r', [item('required', doc('k'), doc('other'))]));
  const entry = entryOf(gatherList(result(plain, either)), 'k');
  assert.deepEqual(tagsAt(entry, 'a'), ['needed']);
  assert.deepEqual(tagsAt(entry, 'b'), ['choice']);
});

test('an item with a need the contract does not know adds no tag, and the document is still listed', () => {
  const found = gatherList(result(plan('a', 'sbi', 'savings', branch('r', [item('maybe-ish', doc('k'))]))));
  assert.deepEqual(tagsAt(entryOf(found, 'k'), 'a'), []);
});

// ---- the bank's own words ----

test("the bank's own names and form labels are kept per account, each once, in the order they were met", () => {
  const found = gatherList(result(plan('a', 'sbi', 'savings',
    branch('r1', [item('required', doc('k', 'Claim form', 'Annex I-B'))]),
    branch('r2', [item('required', doc('k', 'Claim form', 'Annex I-B'))], [[item('required', doc('k', 'Form of claim', 'Annex I-B/2'))]]))));
  const [at] = entryOf(found, 'k').at;
  assert.deepEqual(at.names, ['Claim form', 'Form of claim']);
  assert.deepEqual(at.forms, ['Annex I-B', 'Annex I-B/2']);
});

test('a document with no form or no name has empty lists, not blanks', () => {
  const found = gatherList(result(plan('a', 'sbi', 'savings', branch('r', [item('required', { key: 'k' }), item('required', { key: 'j', name: '', form: '' })]))));
  assert.deepEqual(entryOf(found, 'k').at[0].names, []);
  assert.deepEqual(entryOf(found, 'k').at[0].forms, []);
  assert.deepEqual(entryOf(found, 'j').at[0].names, []);
  assert.deepEqual(entryOf(found, 'j').at[0].forms, []);
});

// ---- how the bank's own words read on one line ----

test('bankWords: the name the bank uses, then its form in brackets', () => {
  assert.equal(bankWords({ names: ['Claim form'], forms: ['Annex I-B'] }), 'Claim form (Annex I-B)');
});

test('bankWords: several names are told apart by a semicolon and several forms by a comma', () => {
  assert.equal(bankWords({ names: ['Claim form', 'Form of claim'], forms: ['Annex 1', 'Annex 2'] }), 'Claim form; Form of claim (Annex 1, Annex 2)');
});

test('bankWords: a form with no name stands alone, without brackets', () => {
  assert.equal(bankWords({ names: [], forms: ['Annex 10'] }), 'Annex 10');
});

test('bankWords: a name with no form is the name alone', () => {
  assert.equal(bankWords({ names: ['Death certificate'], forms: [] }), 'Death certificate');
});

test('bankWords: nothing to say gives an empty line, and so does anything that is not a place a document is listed', () => {
  for (const input of [{ names: [], forms: [] }, {}, { names: 'no', forms: null }, undefined, null, 3, 'text', []]) {
    assert.equal(bankWords(input), '', JSON.stringify(input));
  }
});

test('bankWords on what gatherList gives: the two-bank sample reads as the banks name their papers', () => {
  const found = gatherList(stored('two_banks_no_nominee'));
  for (const at of entryOf(found, 'claim_form').at) {
    assert.equal(bankWords(at), 'Application Form for Settlement of Claim in Deposit Accounts (Annex I-B)', at.account_id);
  }
  // a name that holds brackets of its own, and a document with no form: the name alone, nothing added
  for (const at of entryOf(found, 'death_proof').at) assert.equal(bankWords(at), 'Death certificate (of deceased customer)', at.account_id);
});

test('bankWords reads and never writes', () => {
  const at = deepFreeze({ names: ['a', 'b'], forms: ['c'] });
  assert.equal(bankWords(at), 'a; b (c)');
});

// ---- never drop, never change, never throw ----

test('a key the closed list does not have yet is still grouped and listed', () => {
  const found = gatherList(result(plan('a', 'sbi', 'savings', branch('r', [required('brand_new_key')]))));
  assert.deepEqual(keys(found.common), ['brand_new_key']);
});

test('odd data is skipped where it cannot be read and never throws', () => {
  const odd = {
    plans: [
      null, 7, 'plan', [], {},
      { account_id: 5, branches: [] },
      { account_id: 'x', bank: 3, kind: null, branches: 'no' },
      plan('ok', 'sbi', 'savings',
        null, 'branch', { route: 'r' },
        { checklist: 'no', alternatives: 'no' },
        { checklist: [null, 4, {}, { need: 'required' }, { need: 'required', docs: 'no' }, { need: 'required', docs: [null, 1, {}, { key: 7 }, { key: '' }, { key: 'good' }] }], alternatives: [null, 'x', [null, { docs: [{ key: 'in_package' }] }]] }),
    ],
  };
  const found = gatherList(deepFreeze(odd));
  assert.equal(found.ok, true);
  assert.deepEqual(found.accounts.map((a) => a.account_id), ['x', 'ok']);
  assert.deepEqual(found.accounts[0], { account_id: 'x', bank: '', kind: '', count: 0 });
  assert.deepEqual(keys(found.some), ['good', 'in_package']);
});

test('a result is read, never written: a deeply frozen one gives the same answer as a copy', () => {
  const input = result(TWO_ROUTES, HDFC);
  const copy = structuredClone(input);
  assert.deepEqual(gatherList(deepFreeze(input)), gatherList(copy));
});

test('the answer holds no reference into the input', () => {
  const input = result(plan('a', 'sbi', 'savings', branch('r', [item('required', doc('k', 'Claim form', 'Annex 1'))])));
  const found = gatherList(input);
  found.common[0].at[0].names.push('changed');
  found.accounts[0].count = 99;
  assert.deepEqual(input, result(plan('a', 'sbi', 'savings', branch('r', [item('required', doc('k', 'Claim form', 'Annex 1'))]))));
});

// ---- the list as plain text for a message ----

const NOTICE_EN = "This is guidance, not legal advice, and the bank's current policy governs.";
const EMPTY_EN = 'No documents are listed for this account. That does not mean none are needed; confirm with the branch.';
const textOf = (res, lang = 'en') => shareText(gatherList(res), lang);

test('shareText: one account reads as the title, each document with the words its bank uses and how much it is needed, then the notice', () => {
  const one = plan('sbi-savings', 'sbi', 'savings', branch('r', [
    item('required', doc('claim_form', 'Claim form', 'Annex I-B')),
    item('required', { key: 'death_proof' }),
    item('if_applicable', doc('disclaimer', 'Letter of no objection')),
  ]));
  assert.equal(textOf(result(one)), [
    'Documents to gather',
    '',
    '- Claim form',
    '  Claim form (Annex I-B) - Required on every route',
    '- Death certificate',
    '  Required on every route',
    '- Letter of disclaimer / no objection from other legal heirs',
    '  Letter of no objection - If it applies to you',
    '',
    NOTICE_EN,
  ].join('\n'));
});

test('shareText: several tags of one listing are told apart by commas', () => {
  const two = plan('a', 'sbi', 'savings', branch('r1', [required('k')]), branch('r2', [], [[required('k')]]));
  assert.equal(textOf(result(two)).split('\n')[3], '  k (name) - Required on some routes only, Part of a choice; see your plan');
});

test('shareText: accounts that read the same on a document share one line; a line for fewer accounts than the case has says which', () => {
  const sbi = plan('sbi-savings', 'sbi', 'savings', branch('r', [item('required', doc('claim_form', 'Claim form', 'Annex 1')), item('required', doc('ovd', 'Photo ID'))]));
  const hdfc = plan('hdfc-savings', 'hdfc', 'savings', branch('r', [item('required', doc('claim_form', 'Claim form', 'Annex 1')), item('required', doc('death_proof', 'Death certificate'))]));
  assert.equal(textOf(result(sbi, hdfc)), [
    'Documents to gather',
    '',
    'Listed for every account',
    '- Claim form',
    '  Claim form (Annex 1) - Required on every route',
    '',
    'Listed for only some accounts',
    '- Identity and address proof (Officially Valid Document)',
    '  State Bank of India, Savings account (sbi-savings) - Photo ID - Required on every route',
    '- Death certificate',
    '  HDFC Bank, Savings account (hdfc-savings) - Death certificate - Required on every route',
    '',
    NOTICE_EN,
  ].join('\n'));
});

test('shareText: accounts that read differently each get a line with their own name, and accounts that read alike share one', () => {
  const claim = (form) => branch('r', [item('required', doc('claim_form', 'Claim form', form))]);
  const text = textOf(result(
    plan('sbi-savings', 'sbi', 'savings', claim('Form A')),
    plan('hdfc-savings', 'hdfc', 'savings', claim('Form B')),
    plan('icici-fd', 'icici', 'term_deposit', claim('Form B'))));
  assert.deepEqual(text.split('\n').slice(2, 6), [
    'Listed for every account',
    '- Claim form',
    '  State Bank of India, Savings account (sbi-savings) - Claim form (Form A) - Required on every route',
    '  HDFC Bank, Savings account (hdfc-savings); ICICI Bank, Term deposit (icici-fd) - Claim form (Form B) - Required on every route',
  ]);
});

test('shareText: the same words with a different need are two lines, and a key the list has no name for is shown as it is', () => {
  const plain = plan('a', 'sbi', 'savings', branch('r', [required('k')]));
  const either = plan('b', 'hdfc', 'savings', branch('r', [item('required', doc('k'), doc('other'))]));
  assert.equal(textOf(result(plain, either)), [
    'Documents to gather',
    '',
    'Listed for every account',
    '- k',
    '  State Bank of India, Savings account (a) - k (name) - Required on every route',
    '  HDFC Bank, Savings account (b) - k (name) - Part of a choice; see your plan',
    '',
    'Listed for only some accounts',
    '- other',
    '  HDFC Bank, Savings account (b) - other (name) - Part of a choice; see your plan',
    '',
    NOTICE_EN,
  ].join('\n'));
});

test('shareText: an account with nothing to list is named with the list\'s own note, and a lone one is only the note', () => {
  const sbi = plan('sbi-savings', 'sbi', 'savings', branch('r', [item('required', doc('claim_form', 'Claim form', 'Annex 1'))]));
  const none = plan('icici-fd', 'icici', 'term_deposit');
  assert.equal(textOf(result(sbi, none)), [
    'Documents to gather',
    '',
    'Listed for only some accounts',
    '- Claim form',
    '  State Bank of India, Savings account (sbi-savings) - Claim form (Annex 1) - Required on every route',
    '',
    `ICICI Bank, Term deposit (icici-fd): ${EMPTY_EN}`,
    '',
    NOTICE_EN,
  ].join('\n'));
  assert.equal(textOf(result(none)), ['Documents to gather', '', EMPTY_EN, '', NOTICE_EN].join('\n'));
});

test('shareText: the two-bank sample, word for word', () => {
  assert.equal(textOf(stored('two_banks_no_nominee')), [
    'Documents to gather',
    '',
    'Listed for every account',
    '- Claim form',
    '  Application Form for Settlement of Claim in Deposit Accounts (Annex I-B) - Required on every route',
    '- Death certificate',
    '  Death certificate (of deceased customer) - Required on every route',
    '- Identity and address proof (Officially Valid Document)',
    '  Officially Valid Document - Required on every route',
    '- Bond of indemnity',
    '  Bond of indemnity signed by Claimant(s) (Annex I-C) - Required on some routes only, Part of a choice; see your plan',
    '- Letter of disclaimer / no objection from other legal heirs',
    '  Letter of disclaimer/ no objection from non-claimant legal heir(s) (Annex I-D) - If it applies to you',
    '- Legal Heir Certificate',
    '  Legal Heir Certificate - Part of a choice; see your plan',
    '- Declaration or affidavit about the legal heirs by an independent person',
    '  Declaration/ Affidavit from an independent person regarding the legal heir(s) of the deceased customer (Annex I-E) - Part of a choice; see your plan',
    '- Bond of surety from a third party',
    '  Bond of indemnity/ surety signed by Third Party(ies) (Annex I-C) - The bank may ask for this',
    '- Succession Certificate',
    '  Succession Certificate - Part of a choice; see your plan',
    '',
    NOTICE_EN,
  ].join('\n'));
});

test('shareText: in Hindi the list\'s words are its Hindi ones, and the bank\'s own words stay as the bank wrote them', () => {
  const lines = textOf(stored('two_banks_no_nominee'), 'hi').split('\n');
  assert.equal(lines[0], TEXT.title.hi);
  assert.ok(lines.includes(TEXT.common.hi));
  assert.ok(lines.includes(`- ${DOC.claim_form.hi}`));
  assert.ok(lines.includes(`  Application Form for Settlement of Claim in Deposit Accounts (Annex I-B) - ${TAG.needed.hi}`));
  assert.equal(lines.at(-1), TEXT.policy.hi);
  assert.doesNotMatch(lines.join('\n'), /Documents to gather|Listed for|Required on|legal advice/);
  const acct = textOf(result(plan('a', 'sbi', 'savings', branch('r', [required('k')])), plan('b', 'hdfc', 'savings')), 'hi');
  assert.ok(acct.includes(`HDFC Bank, ${KIND.savings.hi} (b): ${TEXT.empty.hi}`));
});

test('shareText: nothing to list gives no text at all', () => {
  for (const input of [undefined, null, {}, { plans: 'x' }, result()]) assert.equal(textOf(input), '', JSON.stringify(input));
});

test('shareText reads and never writes, and gives English for a language the list does not have', () => {
  const found = gatherList(stored('two_banks_no_nominee'));
  const copy = structuredClone(found);
  assert.equal(shareText(deepFreeze(found), 'en'), shareText(copy, 'en'));
  assert.equal(shareText(found, 'fr'), shareText(found, 'en'));
  assert.equal(shareText(found, undefined), shareText(found, 'en'));
});

// ---- the stored samples ----

const NEEDED = ['claim_form', 'death_proof', 'ovd'];
test('the two-bank sample: nine kinds of document, all common, tagged the same at SBI and HDFC', () => {
  const found = gatherList(stored('two_banks_no_nominee'));
  assert.deepEqual(found.accounts, [
    { account_id: 'sbi-savings', bank: 'sbi', kind: 'savings', count: 9 },
    { account_id: 'hdfc-savings', bank: 'hdfc', kind: 'savings', count: 9 },
  ]);
  assert.deepEqual(keys(found.common), [
    'claim_form', 'death_proof', 'ovd', 'indemnity_bond', 'disclaimer', 'legal_heir_certificate', 'independent_declaration', 'surety_bond', 'succession_certificate',
  ]);
  assert.deepEqual(found.some, []);
  const expected = {
    claim_form: ['needed'], death_proof: ['needed'], ovd: ['needed'],
    indemnity_bond: ['some_routes', 'choice'], disclaimer: ['if_applicable'],
    legal_heir_certificate: ['choice'], independent_declaration: ['choice'],
    surety_bond: ['may_ask'], succession_certificate: ['choice'],
  };
  for (const entry of found.common) {
    for (const at of entry.at) assert.deepEqual(at.tags, expected[entry.key], `${entry.key} at ${at.account_id}`);
  }
  assert.deepEqual(entryOf(found, 'claim_form').at.map((a) => [a.names, a.forms]), [
    [['Application Form for Settlement of Claim in Deposit Accounts'], ['Annex I-B']],
    [['Application Form for Settlement of Claim in Deposit Accounts'], ['Annex I-B']],
  ]);
  assert.deepEqual(entryOf(found, 'indemnity_bond').at[0].names, ['Bond of indemnity signed by Claimant(s)']);
  assert.deepEqual(entryOf(found, 'death_proof').at[0].forms, []);
  for (const key of NEEDED) assert.ok(found.common.some((e) => e.key === key));
});

test('the nominee sample: one account, four documents, every one needed', () => {
  const found = gatherList(stored('nominee_icici'));
  assert.deepEqual(found.accounts, [{ account_id: 'icici-savings', bank: 'icici', kind: 'savings', count: 4 }]);
  assert.deepEqual(keys(found.common), ['claim_form', 'death_proof', 'ovd', 'acknowledgement_receipt']);
  assert.deepEqual(found.some, []);
  for (const entry of found.common) assert.deepEqual(entry.at[0].tags, ['needed'], entry.key);
  assert.deepEqual(entryOf(found, 'claim_form').at[0].forms, ['Annex 1']);
  assert.deepEqual(entryOf(found, 'acknowledgement_receipt').at[0].forms, ['Annex 10']);
});

// A plain walk of a result, written for this test only: every (account, key) pair anywhere under it.
const pairsOf = (res) => {
  const out = new Set();
  for (const p of res.plans) {
    for (const b of p.branches) {
      for (const it of [...b.checklist, ...b.alternatives.flat()]) for (const d of it.docs) out.add(`${p.account_id}|${d.key}`);
    }
  }
  return out;
};

for (const name of ['two_banks_no_nominee', 'nominee_icici', 'icici_term_deposit_on_threshold']) {
  test(`${name}: every document under any account is listed, once per account, and no key is listed twice`, () => {
    const res = stored(name);
    const found = gatherList(res);
    const listed = found.common.concat(found.some);
    const seen = new Set();
    for (const entry of listed) {
      assert.ok(!seen.has(entry.key), `${entry.key} is listed twice`);
      seen.add(entry.key);
    }
    const got = new Set(listed.flatMap((e) => e.at.map((a) => `${a.account_id}|${e.key}`)));
    assert.deepEqual([...got].sort(), [...pairsOf(res)].sort());
    for (const account of found.accounts) {
      assert.equal(account.count, listed.filter((e) => e.at.some((a) => a.account_id === account.account_id)).length);
    }
  });
}

test('plans from two stored samples put together: a key at only some accounts lands in some', () => {
  const merged = { plans: [...stored('two_banks_no_nominee').plans, ...stored('icici_term_deposit_on_threshold').plans], notes: [] };
  const found = gatherList(merged);
  assert.deepEqual(found.accounts.map((a) => a.account_id), ['sbi-savings', 'hdfc-savings', 'icici-fd']);
  assert.ok(found.common.some((e) => e.key === 'claim_form' && e.at.length === 3));
  const only = found.some.map((e) => e.key);
  assert.ok(only.includes('court_order'), 'a document only the ICICI term deposit lists');
  assert.ok(only.includes('surety_bond'), 'a document only the first two list');
  for (const entry of found.some) assert.ok(entry.at.length < 3, entry.key);
});

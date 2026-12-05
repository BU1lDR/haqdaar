// The confirmation card as plain data (static/card.js). No browser needed: what the form holds goes in, a draft comes out.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import {
  ACCOUNT_FIELDS, CASE_FIELDS, LIMITS, MAX_ACCOUNTS, SAMPLE,
  addAccount, blankAccount, blankValues, buildDraft, cleanAmount, cleanValues, draftToValues, dropAccount, echoRupees, inWords, parseRupees, shown, sides, valuesFromFormData,
} from '../static/card.js';

const json = (path) => JSON.parse(readFileSync(new URL(`../${path}`, import.meta.url), 'utf8'));
const SCHEMA = json('contract/case.schema.json');
const FIXTURE = json('contract/fixtures/two_banks_no_nominee.case.json');
const ACCOUNT = SCHEMA.$defs.Account.properties;
const BALANCE = SCHEMA.$defs.Balance.properties;

const clone = (x) => structuredClone(x);
const sorted = (list) => [...list].sort();
const account = (over = {}) => ({ ...blankAccount(), bank: 'sbi', kind: 'savings', holders: 'single', nominee: 'no', ...over });
const form = (over = {}, accounts = [account()]) =>
  ({ ...blankValues(), claimant_role: 'legal_heir', will: 'no', dispute: 'no', restraining_order: 'no', accounts, ...over });
const built = (v) => buildDraft(v).draft;
const balance = (low, high) => built(form({}, [account({ low, high })])).accounts[0].balance;

// --- what the card asks -------------------------------------------------------------------------------------------------

test('the card asks exactly the facts the contract has, and offers exactly the values it allows', () => {
  assert.deepEqual(sorted(CASE_FIELDS.map((f) => f.key)), sorted(Object.keys(SCHEMA.properties).filter((k) => k !== 'accounts')));
  assert.deepEqual(sorted(ACCOUNT_FIELDS.map((f) => f.key)), sorted(Object.keys(ACCOUNT).filter((k) => k !== 'id' && k !== 'balance')));
  for (const f of CASE_FIELDS) {
    const allowed = f.key === 'out_of_scope' ? SCHEMA.properties.out_of_scope.items.enum : SCHEMA.properties[f.key].enum;
    assert.deepEqual(sorted(f.options), sorted(allowed), f.key);
  }
  for (const f of ACCOUNT_FIELDS) assert.deepEqual(sorted(f.options), sorted(ACCOUNT[f.key].enum), f.key);
});

test('no choice is listed twice, and only the kinds of control the page knows are used', () => {
  for (const f of [...CASE_FIELDS, ...ACCOUNT_FIELDS]) {
    assert.equal(new Set(f.options).size, f.options.length, f.key);
    assert.ok(['radio', 'check', 'select'].includes(f.control), `${f.key}: ${f.control}`);
  }
  assert.deepEqual(CASE_FIELDS.filter((f) => f.control === 'check').map((f) => f.key), ['out_of_scope']);
  assert.deepEqual(ACCOUNT_FIELDS.filter((f) => f.control === 'select').map((f) => f.key), ['bank', 'kind']);
});

test('every question with an answer a person may not know ends with "unknown", so nobody is made to guess', () => {
  for (const f of [...CASE_FIELDS, ...ACCOUNT_FIELDS].filter((x) => x.control === 'radio')) assert.equal(f.options.at(-1), 'unknown', f.key);
});

test('a question shown only after another answer names a real question and a value that question offers', () => {
  const shown = [...CASE_FIELDS, ...ACCOUNT_FIELDS].filter((f) => f.when);
  assert.deepEqual(shown.map((f) => f.key).sort(), ['other_holder_alive', 'survivorship', 'will_probated']);
  for (const [fields, f] of shown.map((x) => [CASE_FIELDS.includes(x) ? CASE_FIELDS : ACCOUNT_FIELDS, x])) {
    for (const [key, value] of Object.entries(f.when)) assert.ok(fields.find((o) => o.key === key)?.options.includes(value), `${f.key} after ${key}`);
  }
});

test('the number of accounts a card can hold is the contract\'s limit', () => {
  assert.equal(MAX_ACCOUNTS, SCHEMA.properties.accounts.maxItems);
});

test('a new card guesses nothing: every question starts at "unknown" and no bank or kind is chosen', () => {
  const v = blankValues();
  for (const f of CASE_FIELDS) assert.deepEqual(v[f.key], f.control === 'check' ? [] : 'unknown', f.key);
  assert.equal(v.accounts.length, 1);
  for (const f of ACCOUNT_FIELDS) assert.equal(v.accounts[0][f.key], f.control === 'select' ? '' : 'unknown', f.key);
  assert.deepEqual([v.accounts[0].low, v.accounts[0].high], ['', '']);
  assert.notEqual(blankValues().accounts[0], v.accounts[0], 'each card has its own account objects');
  v.out_of_scope.push('loan');
  assert.deepEqual(blankValues().out_of_scope, [], 'and its own list of ticked boxes');
});

// --- amounts ----------------------------------------------------------------------------------------------------------------

test('an amount is the digits the person wrote, in Indian or western grouping or in Devanagari digits', () => {
  const read = {
    '0': 0, '999': 999, '1500000': 1500000, '15,00,000': 1500000, '1,500,000': 1500000, ' 15,00,000 ': 1500000,
    '१५,००,०००': 1500000, '१५00000': 1500000, '०१२३४५६७८९': 123456789, '1,000': 1000, '12,345': 12345, '99,999': 99999, '100,000': 100000,
    '1,23,45,678': 12345678, '1,234,567': 1234567, '1,00,00,00,00,000': 10 ** 11, '10,00,00,00,00,000': 10 ** 12, '1,000,000,000,000': 10 ** 12,
  };
  for (const [text, n] of Object.entries(read)) assert.deepEqual(parseRupees(text), { value: n }, text);
});

test('a blank amount is nothing given, not zero', () => {
  for (const blank of ['', ' ', '   ', '\t']) assert.deepEqual(parseRupees(blank), { value: null }, JSON.stringify(blank));
});

test('an amount that could be read two ways, or is not a whole number of rupees, is refused rather than guessed', () => {
  const odd = ['1,5', '15,00', '1,50,00', '150,00,000', '1,500,00,000', '1,2345,678', ',500', '1500,000', '1,,500', '15,00,000.50', '1.5', '.5', '5.',
    '-5', '+5', '1e5', '1_000', '15 lakh', '1 crore', '१५abc', 'Rs 5', '₹5', '1 500', '٣', 'abc'];
  for (const text of odd) assert.deepEqual(parseRupees(text), { error: 'number' }, text);
});

test('an amount over the contract\'s limit is refused, however many digits it has', () => {
  const top = BALANCE.low.maximum;
  assert.deepEqual(parseRupees(String(top)), { value: top });
  assert.deepEqual(parseRupees(String(top + 1)), { error: 'too_big' });
  assert.deepEqual(parseRupees('9'.repeat(40)), { error: 'too_big' });
  assert.deepEqual(parseRupees('9'.repeat(400)), { error: 'too_big' });
});

// What the page says back under an amount as it is typed (echoRupees, 5 Dec 2026), so that a long run of digits is read as the person means it: the rupees in Indian grouping, and in lakh or crore
// when the amount comes to a whole number of them to two decimals (never rounded). Nothing when the box holds nothing the card can read.
const SAY = (key) => ({ 'amount.lakh': 'LAKH', 'amount.crore': 'CRORE' })[key];

test('an amount is said back in Indian grouping, and in lakh or crore when it comes to a whole number of them to two decimals', () => {
  const said = {
    '1500000': '₹15,00,000 = 15 LAKH', '15,00,000': '₹15,00,000 = 15 LAKH', '1,500,000': '₹15,00,000 = 15 LAKH', '१५,००,०००': '₹15,00,000 = 15 LAKH',
    '150000': '₹1,50,000 = 1.5 LAKH', '100000': '₹1,00,000 = 1 LAKH', '1234000': '₹12,34,000 = 12.34 LAKH', '10050000': '₹1,00,50,000 = 100.5 LAKH',
    '20000000': '₹2,00,00,000 = 2 CRORE', '21500000': '₹2,15,00,000 = 2.15 CRORE', '1000000000000': '₹10,00,00,00,00,000 = 1,00,000 CRORE',
    '99999': '₹99,999', '85000': '₹85,000', '500': '₹500', '0': '₹0', '100001': '₹1,00,001', '1234567': '₹12,34,567', '10050123': '₹1,00,50,123',
  };
  for (const [text, line] of Object.entries(said)) assert.equal(echoRupees(text, SAY), line, text);
});

test('nothing is said back for a blank amount, or for one the card would refuse', () => {
  const say = () => assert.fail('a line was asked for where nothing is said');
  for (const text of ['', ' ', 'lots', '1,5', '15,00', '1.5', '₹5', '-5', '15 lakh', '9'.repeat(40), '1000000000001']) assert.equal(echoRupees(text, say), '', JSON.stringify(text));
});

test('the first figure said back is the amount the card would send, however it was written', () => {
  for (const text of ['0', '5', '99,999', '1,00,000', '12,34,567', '१५,००,०००', '1,000,000,000,000']) {
    const first = echoRupees(text, SAY).slice(1).split(' ')[0].replaceAll(',', '');
    assert.equal(Number(first), parseRupees(text).value, text);
  }
});

// What the two answers about a bank's limit put in the boxes (LIMITS and sides, 5 Dec 2026). The rules draw a limit for each bank (engine/data.py; engine/test_limits.py pins this table to it), and the sources count exactly
// the limit as a boundary that none of them settles, so "less than" and "more than" stop a rupee short of it, and an amount that is exactly the limit is for the boxes.
test('the page knows the limit of each bank it offers, and says it in the words a family uses', () => {
  assert.deepEqual(Object.keys(LIMITS), ACCOUNT_FIELDS.find((f) => f.key === 'bank').options);
  assert.deepEqual(Object.values(LIMITS).map((limit) => inWords(limit, SAY)), ['₹15 LAKH', '₹15 LAKH', '₹2 CRORE']);
});

test('a limit is said as lakh or crore when it comes to a whole number of them, and as the rupees when it does not', () => {
  const said = { 1500000: '₹15 LAKH', 150000: '₹1.5 LAKH', 20000000: '₹2 CRORE', 21500000: '₹2.15 CRORE', 99999: '₹99,999', 1234567: '₹12,34,567', 10050123: '₹1,00,50,123' };
  for (const [n, line] of Object.entries(said)) assert.equal(inWords(Number(n), SAY), line, n);
});

test('"less than" and "more than" a limit stop one rupee short of it, so that exactly the limit is left to the boxes', () => {
  assert.deepEqual(sides(1500000), { less: { low: '', high: '1499999' }, more: { low: '1500001', high: '' } });
  assert.deepEqual(sides(20000000), { less: { low: '', high: '19999999' }, more: { low: '20000001', high: '' } });
});

test('what each answer puts in the boxes is an amount the card accepts, and it reaches the draft as a ceiling or as a floor', () => {
  for (const limit of Object.values(LIMITS)) {
    const { less, more } = sides(limit);
    assert.deepEqual(balance(less.low, less.high), { low: 0, high: limit - 1 });
    assert.deepEqual(balance(more.low, more.high), { low: limit + 1, high: null });
  }
});

// --- from the form to a draft -----------------------------------------------------------------------------------------------

test('a filled card becomes a draft with exactly the facts the server reads, and nothing it does not', () => {
  const draft = built(form());
  assert.deepEqual(sorted(Object.keys(draft)), sorted(Object.keys(SCHEMA.properties)));
  assert.deepEqual(sorted(Object.keys(draft.accounts[0])), sorted(Object.keys(ACCOUNT).filter((k) => k !== 'id')));
  assert.deepEqual(draft, {
    accounts: [{ bank: 'sbi', kind: 'savings', holders: 'single', survivorship: 'unknown', other_holder_alive: 'unknown', nominee: 'no',
      balance: { low: 0, high: null } }],
    claimant_role: 'legal_heir', will: 'no', will_probated: 'unknown', dispute: 'no', restraining_order: 'no', out_of_scope: [],
  });
});

test('every account on the card is in the draft, in order, with its own answers', () => {
  const draft = built(form({}, [account({ bank: 'sbi' }), account({ bank: 'hdfc', nominee: 'yes' }), account({ bank: 'icici', kind: 'term_deposit', holders: 'joint' })]));
  assert.deepEqual(draft.accounts.map((a) => [a.bank, a.kind, a.holders, a.nominee]),
    [['sbi', 'savings', 'single', 'no'], ['hdfc', 'savings', 'single', 'yes'], ['icici', 'term_deposit', 'joint', 'no']]);
});

test('a balance is the interval the person gave: nothing known, at least, at most, between, exactly, or none', () => {
  assert.deepEqual(balance('', ''), { low: 0, high: null });
  assert.deepEqual(balance('400000', ''), { low: 400000, high: null });
  assert.deepEqual(balance('', '600000'), { low: 0, high: 600000 });
  assert.deepEqual(balance('4,00,000', '6,00,000'), { low: 400000, high: 600000 });
  assert.deepEqual(balance('15,00,000', '1500000'), { low: 1500000, high: 1500000 });
  assert.deepEqual(balance('0', '0'), { low: 0, high: 0 }, 'an empty account is not an unknown one');
  assert.deepEqual(balance('0', ''), { low: 0, high: null });
  assert.deepEqual(balance('७', ' '), { low: 7, high: null });
});

test('a bank or kind not chosen goes to the server as null, so it can say what is missing', () => {
  const [a] = built(form({}, [account({ bank: '', kind: '' })])).accounts;
  assert.deepEqual([a.bank, a.kind], [null, null]);
  const [b] = built(form({}, [account({ bank: 'hdfc', kind: '' })])).accounts;
  assert.deepEqual([b.bank, b.kind], ['hdfc', null]);
});

test('an amount that cannot be read is pointed at with its reason, and no draft is made', () => {
  const r = buildDraft(form({}, [account(), account({ low: '1,5', high: '99999999999999' })]));
  assert.equal('draft' in r, false);
  assert.deepEqual(r.errors, [{ pointer: '/accounts/1/balance/low', slug: 'number' }, { pointer: '/accounts/1/balance/high', slug: 'too_big' }]);
  assert.deepEqual(buildDraft(form({}, [account({ high: 'many' })])).errors, [{ pointer: '/accounts/0/balance/high', slug: 'number' }]);
  assert.deepEqual(buildDraft(form({}, [account({ low: '9999999999999' })])).errors, [{ pointer: '/accounts/0/balance/low', slug: 'too_big' }]);
});

test('a ceiling below the floor is pointed at on the ceiling, and only when both amounts can be read', () => {
  assert.deepEqual(buildDraft(form({}, [account({ low: '700000', high: '600000' })])).errors, [{ pointer: '/accounts/0/balance/high', slug: 'order' }]);
  assert.deepEqual(buildDraft(form({}, [account(), account({ low: '2', high: '1' })])).errors, [{ pointer: '/accounts/1/balance/high', slug: 'order' }]);
  assert.deepEqual(buildDraft(form({}, [account({ low: 'x', high: '1' })])).errors, [{ pointer: '/accounts/0/balance/low', slug: 'number' }]);
  assert.ok('draft' in buildDraft(form({}, [account({ low: '5', high: '5' })])), 'equal amounts are one known amount');
});

test('an answer to a question the card does not show is not sent', () => {
  for (const will of ['no', 'unknown']) assert.equal(built(form({ will, will_probated: 'yes' })).will_probated, 'unknown', `will ${will}`);
  assert.equal(built(form({ will: 'yes', will_probated: 'yes' })).will_probated, 'yes');
  for (const holders of ['single', 'unknown']) {
    const [a] = built(form({}, [account({ holders, survivorship: 'yes', other_holder_alive: 'no' })])).accounts;
    assert.deepEqual([a.survivorship, a.other_holder_alive], ['unknown', 'unknown'], holders);
  }
  const [j] = built(form({}, [account({ holders: 'joint', survivorship: 'yes', other_holder_alive: 'no' })])).accounts;
  assert.deepEqual([j.survivorship, j.other_holder_alive], ['yes', 'no']);
});

test('a will and a dispute are asked, and sent, only while some account could use them (engine/test_skips.py proves the engine never does)', () => {
  const asked = (accounts) => CASE_FIELDS.filter((f) => shown(f, form({}, accounts))).map((f) => f.key);
  const all = ['claimant_role', 'will', 'dispute', 'restraining_order', 'out_of_scope'];
  const sans = ['claimant_role', 'restraining_order', 'out_of_scope'];
  assert.deepEqual(asked([account()]), all, 'one name, no nominee');
  assert.deepEqual(asked([account({ nominee: 'unknown' })]), all, 'one name, a nominee that may be there');
  assert.deepEqual(asked([account({ holders: 'unknown' })]), all, 'holders not known: it may be one name');
  assert.deepEqual(asked([blankAccount()]), all, 'a new card does not know yet');
  assert.deepEqual(asked([account({ holders: 'joint' })]), sans, 'joint: the surviving holder is paid');
  assert.deepEqual(asked([account({ nominee: 'yes' })]), sans, 'the nominee will be paid');
  assert.deepEqual(asked([account({ holders: 'unknown', nominee: 'yes' })]), sans);
  assert.deepEqual(asked([account({ holders: 'joint' }), account({ nominee: 'yes' })]), sans, 'two that cannot use them');
  assert.deepEqual(asked([account({ holders: 'joint' }), account()]), all, 'one that can is enough');
  // an answer left from before is not sent for a question that is no longer asked; the one after a will follows the will
  const d = built(form({ will: 'yes', will_probated: 'yes', dispute: 'yes' }, [account({ holders: 'joint', survivorship: 'yes', other_holder_alive: 'yes' })]));
  assert.deepEqual([d.will, d.will_probated, d.dispute, d.restraining_order, d.claimant_role], ['unknown', 'unknown', 'unknown', 'no', 'legal_heir']);
  const e = built(form({ will: 'yes', will_probated: 'yes', dispute: 'yes' }, [account({ nominee: 'unknown' })]));
  assert.deepEqual([e.will, e.will_probated, e.dispute], ['yes', 'yes', 'yes']);
});

test('what was ticked under "not covered here" is sent, and the draft shares nothing with the form', () => {
  const v = form({ out_of_scope: ['locker', 'loan'] }, [account({ low: '1,00,000' })]);
  const before = clone(v);
  const draft = built(v);
  assert.deepEqual(draft.out_of_scope, ['locker', 'loan']);
  assert.deepEqual(v, before, 'the form values are not changed');
  draft.out_of_scope.push('other');
  draft.accounts[0].bank = 'changed';
  assert.deepEqual(v, before, 'changing the draft does not change the form values');
});

// --- from a draft to the form -----------------------------------------------------------------------------------------------

const ODD_DRAFT = {
  accounts: [
    { bank: null, kind: null, holders: 'joint', survivorship: 'yes', other_holder_alive: 'no', nominee: 'yes', balance: { low: 400000, high: 600000 } },
    { bank: 'icici', kind: 'term_deposit', holders: 'single', survivorship: 'unknown', other_holder_alive: 'unknown', nominee: 'unknown', balance: { low: 5, high: null } },
    { bank: 'hdfc', kind: 'recurring_deposit', holders: 'unknown', survivorship: 'unknown', other_holder_alive: 'unknown', nominee: 'no', balance: { low: 0, high: 0 } },
    { bank: 'sbi', kind: 'savings', holders: 'single', survivorship: 'unknown', other_holder_alive: 'unknown', nominee: 'no', balance: { low: 0, high: 7 } },
  ],
  claimant_role: 'nominee', will: 'yes', will_probated: 'yes', dispute: 'unknown', restraining_order: 'unknown', out_of_scope: ['locker', 'loan'],
  evidence: { '/will': 'ek will hai' }, notices: [],
};

test('a draft read from the person\'s words fills the card, and the card sends back the same facts', () => {
  for (const draft of [SAMPLE.draft, ODD_DRAFT]) {
    const want = clone(draft);
    delete want.evidence;
    delete want.notices;
    assert.deepEqual(built(draftToValues(draft)), want);
  }
});

test('a draft with no account still gives a card with one empty account', () => {
  const v = draftToValues({ ...clone(ODD_DRAFT), accounts: [] });
  assert.deepEqual(v.accounts, [blankAccount()]);
});

test('a draft that leaves an answer out fills the card with "unanswered", never with "undefined" or a crash', () => {
  const v = draftToValues({ accounts: [{ bank: 'sbi', balance: { low: 5 } }], claimant_role: 'nominee' });
  assert.deepEqual(v.out_of_scope, []);
  assert.equal(v.will, 'unknown');
  const [a] = v.accounts;
  assert.deepEqual([a.bank, a.kind, a.holders, a.low, a.high], ['sbi', '', 'unknown', '5', '']);
});

test('amounts come back as the person would type them: nothing for zero or unbounded', () => {
  const v = draftToValues(ODD_DRAFT);
  assert.deepEqual(v.accounts.map((a) => [a.low, a.high]), [['400000', '600000'], ['5', ''], ['', '0'], ['', '7']]);
  assert.deepEqual(v.accounts.map((a) => [a.bank, a.kind]), [['', ''], ['icici', 'term_deposit'], ['hdfc', 'recurring_deposit'], ['sbi', 'savings']]);
});

test('filling the card from a draft never changes the draft, and the card shares nothing with it', () => {
  const before = clone(SAMPLE);
  const v = draftToValues(SAMPLE.draft);
  v.out_of_scope.push('loan');
  v.accounts[0].bank = 'changed';
  v.accounts.push(blankAccount());
  assert.deepEqual(SAMPLE, before);
});

// --- reading the form -----------------------------------------------------------------------------------------------------

// what a browser sends for the card drawn from v: one entry per radio group and select, one per ticked box, two amounts per account
function formDataOf(v) {
  const fd = new FormData();
  for (const f of CASE_FIELDS) for (const x of [].concat(v[f.key])) fd.append(`/${f.key}`, x);
  v.accounts.forEach((a, i) => {
    for (const f of ACCOUNT_FIELDS) fd.append(`/accounts/${i}/${f.key}`, a[f.key]);
    fd.append(`/accounts/${i}/balance/low`, a.low);
    fd.append(`/accounts/${i}/balance/high`, a.high);
  });
  return fd;
}

test('what the form holds reads back into the same values, for one account and for twelve', () => {
  for (const n of [1, 2, 3, 10, 11, 12]) {
    const accounts = Array.from({ length: n }, (_, i) => account({ bank: ['sbi', 'hdfc', 'icici'][i % 3], low: String(i), high: `${i + 1},000` }));
    const v = form({ out_of_scope: ['locker', 'other'], will: 'yes', will_probated: 'no' }, accounts);
    assert.deepEqual(valuesFromFormData(formDataOf(v)), v, `${n} accounts`);
  }
  assert.deepEqual(valuesFromFormData(formDataOf(form())), form());
});

test('a question left unanswered reads as "unknown", and an untouched card reads as a new card', () => {
  assert.deepEqual(valuesFromFormData(new FormData()), blankValues());
  const fd = new FormData();
  fd.append('/accounts/0/bank', '');
  assert.deepEqual(valuesFromFormData(fd), blankValues());
  const some = new FormData();
  some.append('/accounts/1/bank', 'hdfc');
  const v = valuesFromFormData(some);
  assert.deepEqual(v.accounts, [blankAccount(), { ...blankAccount(), bank: 'hdfc' }]);
});

test('the number of accounts is the highest one the form names, in whatever order, and a name that is not an account\'s own adds none', () => {
  const fd = new FormData();
  fd.append('/accounts/2/bank', 'icici');
  fd.append('/accounts/0/bank', 'sbi');
  assert.equal(valuesFromFormData(fd).accounts.length, 3);
  const other = new FormData();
  other.append('/accounts/7', 'x');
  other.append('/other/accounts/8/bank', 'x');
  assert.equal(valuesFromFormData(other).accounts.length, 1);
});

// --- adding and removing accounts -----------------------------------------------------------------------------------------

test('an account can be added up to the contract\'s limit and no further, and the old values are left alone', () => {
  const v = blankValues();
  const two = addAccount(v);
  assert.equal(v.accounts.length, 1);
  assert.deepEqual(two.accounts, [blankAccount(), blankAccount()]);
  let full = v;
  for (let k = 1; k < MAX_ACCOUNTS; k++) full = addAccount(full);
  assert.equal(full.accounts.length, MAX_ACCOUNTS);
  assert.equal(addAccount(full).accounts.length, MAX_ACCOUNTS);
  assert.deepEqual(addAccount(form()).accounts[0], account(), 'what was already filled in stays');
});

test('adding an account keeps every answer already given, and the new account starts empty, not as a copy of the last', () => {
  const v = form({ out_of_scope: ['loan'] }, [account({ low: '5' })]);
  assert.deepEqual(addAccount(v), { ...v, accounts: [...v.accounts, blankAccount()] });
});

test('removing an account takes its "you wrote" notes with it and renumbers the later ones', () => {
  const v = form({}, [account({ bank: 'sbi' }), account({ bank: 'hdfc' }), account({ bank: 'icici' })]);
  const evidence = {
    '/claimant_role': 'beta', '/accounts/0/bank': 'SBI', '/accounts/1/bank': 'HDFC', '/accounts/1/nominee': 'koi nahi',
    '/accounts/2/bank': 'ICICI', '/accounts/2/balance': '5 lakh', '/out_of_scope/0': 'locker',
  };
  const was = [clone(v), clone(evidence)];
  const out = dropAccount(v, evidence, 1);
  assert.deepEqual(out.values.accounts.map((a) => a.bank), ['sbi', 'icici']);
  assert.deepEqual(out.evidence, {
    '/claimant_role': 'beta', '/accounts/0/bank': 'SBI', '/accounts/1/bank': 'ICICI', '/accounts/1/balance': '5 lakh', '/out_of_scope/0': 'locker',
  });
  assert.deepEqual([v, evidence], was, 'the old values and notes are left alone');
  assert.deepEqual(dropAccount(v, evidence, 0).evidence['/accounts/0/bank'], 'HDFC');
  assert.deepEqual(dropAccount(v, { '/x/accounts/1/bank': 'not an account note' }, 1).evidence, { '/x/accounts/1/bank': 'not an account note' });
  assert.deepEqual(Object.keys(dropAccount(v, evidence, 2).evidence).filter((k) => k.startsWith('/accounts/')).sort(),
    ['/accounts/0/bank', '/accounts/1/bank', '/accounts/1/nominee']);
});

test('removing an account works with ten or more: /accounts/1 is never mistaken for /accounts/10 or /accounts/11', () => {
  const v = form({}, Array.from({ length: 12 }, (_, i) => account({ bank: ['sbi', 'hdfc', 'icici'][i % 3], low: String(i) })));
  const evidence = Object.fromEntries(Array.from({ length: 12 }, (_, i) => [`/accounts/${i}/bank`, `quote ${i}`]));
  const out = dropAccount(v, evidence, 1);
  assert.deepEqual(out.values.accounts.map((a) => a.low), ['0', '2', '3', '4', '5', '6', '7', '8', '9', '10', '11']);
  assert.deepEqual(out.evidence, Object.fromEntries(Array.from({ length: 11 }, (_, j) => [`/accounts/${j}/bank`, `quote ${j < 1 ? j : j + 1}`])));
});

test('removing one of two accounts keeps the other, and every answer outside the accounts', () => {
  const v = form({ out_of_scope: ['loan'] }, [account({ bank: 'sbi' }), account({ bank: 'hdfc' })]);
  assert.deepEqual(dropAccount(v, {}, 0).values, { ...v, accounts: [v.accounts[1]] });
});

test('removing the only account leaves one empty account, never none', () => {
  const out = dropAccount(form(), { '/accounts/0/bank': 'SBI', '/will': 'no will' }, 0);
  assert.deepEqual(out.values.accounts, [blankAccount()]);
  assert.deepEqual(out.evidence, { '/will': 'no will' });
});

// --- the example --------------------------------------------------------------------------------------------------------------

test('the example\'s notes quote its own words, at the points of the draft the server knows', () => {
  const draft = SAMPLE.draft;
  assert.ok(Object.keys(draft.evidence).length >= 8);
  for (const [pointer, quote] of Object.entries(draft.evidence)) {
    assert.ok(SAMPLE.text.includes(quote), `${pointer}: "${quote}" is in the example text`);
    assert.ok(quote.length > 0 && quote.length <= 120, pointer);
    const m = /^\/accounts\/(\d+)\/(bank|kind|holders|survivorship|other_holder_alive|nominee|balance)$/.exec(pointer);
    if (m) assert.ok(+m[1] < draft.accounts.length, `${pointer}: that account exists`);
    else assert.match(pointer, /^\/(claimant_role|will|will_probated|dispute|restraining_order)$/);
  }
  assert.deepEqual(draft.notices, []);
});

test('the example is the two-bank case the stored fixtures use, so what it shows is what the engine\'s tests check', () => {
  const draft = built(draftToValues(SAMPLE.draft));
  assert.deepEqual(draft.accounts, FIXTURE.accounts.map(({ id, ...rest }) => rest));
  for (const key of ['claimant_role', 'will', 'will_probated', 'dispute', 'restraining_order', 'out_of_scope']) assert.deepEqual(draft[key], FIXTURE[key], key);
});

test('the example text is plain: one short paragraph, no digits to mistake for an account number', () => {
  assert.ok(SAMPLE.text.length > 40 && SAMPLE.text.length < 400);
  assert.doesNotMatch(SAMPLE.text, /\d/);
  assert.doesNotMatch(SAMPLE.text, /[<>]/);
});

// --- what a tab keeps (static/keep.js): the answers, cleaned to what the card itself can hold --------------------------------------------------------------------

test('cleanValues gives back values the card itself made, as they were', () => {
  for (const values of [blankValues(), draftToValues(SAMPLE.draft), valuesFromFormData(new FormData())]) assert.deepEqual(cleanValues(clone(values)), values);
});

test('cleanValues keeps only what the card can hold: an option of the question, a list of options, an amount of digits, and no key the card does not have', () => {
  const dirty = clone(draftToValues(SAMPLE.draft));
  Object.assign(dirty, {
    will: 'maybe', claimant_role: 'her son Ramesh', out_of_scope: ['locker', 'her name', 7, 'locker'], name: 'Ramesh',
    accounts: [{ ...dirty.accounts[0], bank: 'axis', kind: 'term_deposit', low: 'about fifteen lakh', high: ' १५,००,००० ', extra: 'x' }],
  });
  const clean = cleanValues(dirty);
  assert.equal(clean.will, 'unknown', 'not an option of the question');
  assert.equal(clean.claimant_role, 'unknown', 'words');
  assert.deepEqual(clean.out_of_scope, ['locker'], 'a list keeps only its own options, once');
  assert.equal('name' in clean, false, 'no key the card does not have');
  assert.deepEqual(clean.accounts, [{ bank: '', kind: 'term_deposit', holders: 'single', nominee: 'no', survivorship: 'unknown', other_holder_alive: 'unknown', low: '', high: '१५,००,०००' }]);
});

test('cleanValues refuses what is not values at all, and takes no more accounts than the card allows', () => {
  for (const bad of [null, undefined, 3, 'x', [], {}, { accounts: 'x' }, { accounts: [] }]) assert.equal(cleanValues(bad), null, JSON.stringify(bad) ?? 'undefined');
  const many = { ...blankValues(), accounts: Array.from({ length: MAX_ACCOUNTS + 5 }, () => blankAccount()) };
  assert.equal(cleanValues(many).accounts.length, MAX_ACCOUNTS);
  assert.deepEqual(cleanValues({ ...blankValues(), accounts: [null, 'x', 4] }).accounts, [blankAccount(), blankAccount(), blankAccount()], 'an account that is not an account is an empty one');
});

test('an amount is kept only as digits (ASCII or Devanagari) and commas, twenty at most: never words', () => {
  const twenty = '1'.repeat(20);
  for (const [typed, kept] of [['1500000', '1500000'], [' 15,00,000 ', '15,00,000'], ['१५,००,०००', '१५,००,०००'], ['', ''], ['fifteen lakh', ''], ['15 lakh', ''], ['15.5', ''], ['-5', ''],
    [twenty, twenty], [`${twenty}1`, ''], [15, ''], [null, ''], [undefined, ''], [['1'], ''], ['1\n2', '']]) {
    assert.equal(cleanAmount(typed), kept, JSON.stringify(typed) ?? 'undefined');
  }
});

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import { FIELDS, ACCOUNT_FIELDS } from '../../../static/extras/whatif/controller.js';
import {
  TEXT, FIELD_LABEL, VALUE_LABEL, BANK, KIND, ROUTE, NEED, DOC, say, summaryText,
} from '../../../static/extras/whatif/strings.js';

const contract = (name) => JSON.parse(readFileSync(new URL(`../../../contract/${name}`, import.meta.url), 'utf8'));
const CASE_SCHEMA = contract('case.schema.json');
const RESULT_SCHEMA = contract('result.schema.json');
const DOC_INFO = contract('doc_info.json');
const ACCOUNT = CASE_SCHEMA.$defs.Account.properties;

const sorted = (list) => [...list].sort();
const sortedValues = (table) => Object.fromEntries(Object.entries(table).map(([name, values]) => [name, sorted(values)]));
// the answers a schema lists by name, each with the values it may take
const answers = (properties, except = []) =>
  Object.fromEntries(
    Object.entries(properties).filter(([name, p]) => p.enum && !except.includes(name)).map(([name, p]) => [name, sorted(p.enum)]),
  );

// the panel's tables against the contract's published schemas

test('the panel flips every answer on the case that the contract lists, and no other', () => {
  assert.deepEqual(sortedValues(FIELDS), answers(CASE_SCHEMA.properties));
});

test('the panel flips every answer on an account that the contract lists, except which bank and which kind it is', () => {
  assert.deepEqual(sortedValues(ACCOUNT_FIELDS), answers(ACCOUNT, ['bank', 'kind']));
});

test('every answer has a question and every value it can take has a name', () => {
  const all = { ...FIELDS, ...ACCOUNT_FIELDS };
  assert.equal(Object.keys(all).length, Object.keys(FIELDS).length + Object.keys(ACCOUNT_FIELDS).length, 'a name used twice');
  assert.deepEqual(sorted(Object.keys(FIELD_LABEL)), sorted(Object.keys(all)));
  const named = Object.fromEntries(Object.entries(VALUE_LABEL).map(([field, names]) => [field, Object.keys(names)]));
  assert.deepEqual(sortedValues(named), sortedValues(all));
});

test('every route, need, document, bank and account kind the contract has is named, and nothing else is', () => {
  assert.deepEqual(sorted(Object.keys(ROUTE)), sorted(RESULT_SCHEMA.$defs.Branch.properties.route.enum));
  assert.deepEqual(sorted(Object.keys(NEED)), sorted(RESULT_SCHEMA.$defs.ChecklistItem.properties.need.enum));
  assert.deepEqual(sorted(Object.keys(DOC)), sorted(RESULT_SCHEMA.$defs.Doc.properties.key.enum));
  assert.deepEqual(sorted(Object.keys(BANK)), sorted(ACCOUNT.bank.enum));
  assert.deepEqual(sorted(Object.keys(KIND)), sorted(ACCOUNT.kind.enum));
});

test('the document names are the contract\'s own, in both languages', () => {
  assert.deepEqual(DOC, Object.fromEntries(Object.entries(DOC_INFO).map(([key, info]) => [key, info.label])));
});

// what every word looks like

const TABLES = { TEXT, FIELD_LABEL, VALUE_LABEL, BANK, KIND, ROUTE, NEED, DOC };
const leaves = (x) => (typeof x === 'string' ? [x] : Object.values(x).flatMap(leaves));
// every { en, hi } pair in a table, however deep
const pairs = (x) => (typeof x?.en === 'string' ? [x] : typeof x === 'object' ? Object.values(x).flatMap(pairs) : []);

test('every word the panel shows is one line of plain text, as the contract\'s own texts are', () => {
  for (const [table, value] of Object.entries(TABLES)) {
    for (const text of leaves(value)) {
      assert.notEqual(text.trim(), '', `${table} holds blank text`);
      assert.doesNotMatch(text, /[<>]/u, `${table}: ${text}`);
      for (const c of text) {
        const joiner = c === '‌' || c === '‍';
        assert.ok(joiner || !/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/u.test(c), `${table}: ${text} holds an invisible character`);
        assert.ok(c < '\u0080' || !/\p{Nd}/u.test(c), `${table}: ${text} holds a digit that is not 0-9`);
      }
    }
  }
});

test('every Hindi text is written in Devanagari and is not the English text again', () => {
  for (const [table, value] of Object.entries(TABLES)) {
    if (table === 'BANK') continue; // a bank is named the same in both languages
    const found = pairs(value);
    assert.ok(found.length > 0, `${table} holds no texts`);
    for (const { en, hi } of found) {
      assert.match(hi, /[ऀ-ॿ]/u, `${table}: ${en}`);
      assert.notEqual(hi, en, `${table}: ${en}`);
    }
  }
});

test('every text has both languages and nothing else', () => {
  for (const [table, value] of Object.entries(TABLES)) {
    if (table === 'BANK') continue;
    for (const found of pairs(value)) assert.deepEqual(Object.keys(found).sort(), ['en', 'hi'], table);
    const strays = leaves(value).length - pairs(value).length * 2;
    assert.equal(strays, 0, `${table} holds a text that is not an { en, hi } pair`);
  }
});

test('a bank is named in full, the same in both languages', () => {
  assert.deepEqual(BANK, { sbi: 'State Bank of India', hdfc: 'HDFC Bank', icici: 'ICICI Bank' });
});

// finding a word

test('say gives the word for the language asked', () => {
  assert.equal(say(ROUTE, 'nominee_or_survivor', 'en'), ROUTE.nominee_or_survivor.en);
  assert.equal(say(ROUTE, 'nominee_or_survivor', 'hi'), ROUTE.nominee_or_survivor.hi);
});

test('say gives a bank its full name in either language', () => {
  assert.equal(say(BANK, 'hdfc', 'en'), 'HDFC Bank');
  assert.equal(say(BANK, 'hdfc', 'hi'), 'HDFC Bank');
});

test('say gives English for a language the panel does not have', () => {
  assert.equal(say(ROUTE, 'nominee_or_survivor', 'fr'), ROUTE.nominee_or_survivor.en);
  assert.equal(say(ROUTE, 'nominee_or_survivor', undefined), ROUTE.nominee_or_survivor.en);
  assert.equal(summaryText({ ok: false, accounts: [] }, 'fr'), TEXT.cannotCompare.en);
});

test('say shows the key itself, as plain text, when the contract has a word the panel does not know', () => {
  assert.equal(say(ROUTE, 'a_route_from_a_later_contract', 'en'), 'a_route_from_a_later_contract');
  assert.equal(say(DOC, '<b>x</b>', 'hi'), '<b>x</b>');
  assert.equal(say(DOC, 'toString', 'en'), 'toString');
  assert.equal(say(DOC, '__proto__', 'en'), '__proto__');
});

test('say reads only what the table itself holds, never what it inherits', () => {
  const inheriting = Object.create({ word: { en: 'inherited', hi: 'inherited' } });
  assert.equal(say(inheriting, 'word', 'en'), 'word');
});

// the sentence that says how many things changed

const added = (key, ...needs) => ({ key, needs });
// every count is a different number (1 to 6), so a count taken from the wrong place cannot match by luck
const ACCOUNTS = [
  { account_id: 'a', bank: 'sbi', kind: 'savings', state: 'added',
    routes: { added: ['nominee_or_survivor', 'legal_heir_up_to_limit', 'will_with_probate'], removed: [] },
    docs: { added: [added('claim_form', 'required'), added('ovd'), added('death_proof', 'required')], removed: [] } },
  { account_id: 'b', bank: 'hdfc', kind: 'savings', state: 'removed',
    routes: { added: [], removed: ['legal_heir_up_to_limit', 'legal_heir_above_limit'] },
    docs: { added: [], removed: [added('probate', 'required'), added('will_copy'), added('claim_form', 'required')] } },
  { account_id: 'c', bank: 'hdfc', kind: 'term_deposit', state: 'removed',
    routes: { added: [], removed: ['nominee_or_survivor', 'disputed_or_restrained'] },
    docs: { added: [], removed: [added('ovd'), added('death_proof'), added('indemnity_bond')] } },
  { account_id: 'd', bank: 'icici', kind: 'term_deposit', state: 'kept',
    routes: { added: [], removed: [] },
    docs: { added: [added('will_copy', 'if_applicable'), added('probate')], removed: [] } },
];

test('the sentence counts every change in the comparison and says what each count is', () => {
  assert.equal(
    summaryText({ ok: true, accounts: ACCOUNTS }, 'en'),
    'Compared with your answers. Accounts added: 1. Accounts dropped: 2. Routes added: 3. Routes dropped: 4. Documents added: 5. Documents dropped: 6.',
  );
});

test('the six counts have six different names, in each language', () => {
  const names = ['accountsAdded', 'accountsDropped', 'routesAdded', 'routesDropped', 'docsAdded', 'docsDropped'];
  for (const lang of ['en', 'hi']) assert.equal(new Set(names.map((name) => TEXT[name][lang])).size, names.length, lang);
});

test('the sentence leaves out what did not change', () => {
  const one = [{ account_id: 'c', bank: 'icici', kind: 'savings', state: 'kept',
    routes: { added: [], removed: [] }, docs: { added: [], removed: [added('probate', 'required')] } }];
  assert.equal(summaryText({ ok: true, accounts: one }, 'en'), 'Compared with your answers. Documents dropped: 1.');
});

test('the Hindi sentence has the same counts in the same order, in Hindi words', () => {
  const english = summaryText({ ok: true, accounts: ACCOUNTS }, 'en').match(/\d+/g);
  const hindi = summaryText({ ok: true, accounts: ACCOUNTS }, 'hi');
  assert.deepEqual(hindi.match(/\d+/g), english);
  assert.match(hindi, /^[ऀ-ॿ0-9 :।]+$/u);
  assert.ok(hindi.startsWith(TEXT.compared.hi));
});

test('the sentence says so when nothing was added or dropped', () => {
  assert.equal(summaryText({ ok: true, accounts: [] }, 'en'), TEXT.nothingChanged.en);
  assert.equal(summaryText({ ok: true, accounts: [] }, 'hi'), TEXT.nothingChanged.hi);
});

test('the sentence says so when the two results could not be compared, or there is no comparison', () => {
  assert.equal(summaryText({ ok: false, accounts: [] }, 'en'), TEXT.cannotCompare.en);
  assert.equal(summaryText(null, 'hi'), TEXT.cannotCompare.hi);
});

test('building the sentence leaves the comparison as it was', () => {
  const diff = { ok: true, accounts: ACCOUNTS };
  const before = JSON.stringify(diff);
  summaryText(diff, 'en');
  assert.equal(JSON.stringify(diff), before);
});

// the texts the user's review of 25 November 2026 changed, pinned letter for letter (the ids are the review sheet's)

const REVIEWED = [
  ['C2', TEXT.intro.hi, 'कोई जवाब बदलकर देखें कि कौन-से रास्ते और दस्तावेज़ जुड़ते या हटते हैं। जब तक आप अपने जवाबों पर वापस नहीं जाते, इस पेज पर दिख रही योजना आपके बदलाव पर आधारित रहेगी।'],
  ['C4', TEXT.banner.hi, 'आप देख रहे हैं कि जवाब बदलने पर क्या होगा। इस पेज पर दिख रही योजना नीचे बदले हुए जवाबों पर आधारित है, आपके अपने जवाबों पर नहीं।'],
  ['C5', TEXT.back.hi, 'अपने जवाबों पर वापस जाएँ'],
  ['C8', TEXT.timeout.hi, 'जाँच का नतीजा समय पर नहीं आया। पेज वैसा ही है जैसा था।'],
  ['C8 English', TEXT.timeout.en, 'No result arrived in time. The page is as it was.'],
  ['C11', TEXT.nothingChanged.hi, 'कोई भी रास्ता या दस्तावेज़ न जुड़ा, न हटा।'],
  ['C13', TEXT.compared.hi, 'यह तुलना आपके अपने जवाबों से है।'],
  ['C15', TEXT.accountsAdded.hi, 'जोड़े गए खाते'],
  ['C16', TEXT.accountsDropped.hi, 'हटाए गए खाते'],
  ['C17', TEXT.routesAdded.hi, 'जोड़े गए रास्ते'],
  ['C18', TEXT.routesDropped.hi, 'हटाए गए रास्ते'],
  ['C19', TEXT.docsAdded.hi, 'जोड़े गए दस्तावेज़'],
  ['C20', TEXT.docsDropped.hi, 'हटाए गए दस्तावेज़'],
  ['C21', TEXT.planAdded.hi, 'योजना जोड़ी गई'],
  ['C22', TEXT.planDropped.hi, 'योजना हटाई गई'],
  ['C23', TEXT.planChanged.hi, 'योजना बदली गई'],
  ['C25', FIELD_LABEL.will.hi, 'जिनका निधन हुआ है, क्या उन्होंने वसीयत छोड़ी थी?'],
  ['C26', FIELD_LABEL.will_probated.hi, 'क्या न्यायालय ने वसीयत का प्रोबेट दिया है?'],
  ['C28', FIELD_LABEL.restraining_order.hi, 'क्या न्यायालय ने भुगतान पर रोक का कोई आदेश दिया है?'],
  ['C30', FIELD_LABEL.survivorship.hi, 'क्या खाते में लिखा है कि जीवित खाताधारक को राशि मिलेगी (जैसे "Either or Survivor")?'],
  ['C32', FIELD_LABEL.nominee.hi, 'क्या इस खाते में नॉमिनी दर्ज है?'],
  ['C33', VALUE_LABEL.claimant_role.nominee.hi, 'नॉमिनी'],
  ['A4', ROUTE.nominee_or_survivor.hi, 'नॉमिनी या जीवित खाताधारक'],
  ['A7', ROUTE.will_with_probate.hi, 'वसीयत, प्रोबेट या प्रशासन पत्र सहित'],
  ['A9', ROUTE.disputed_or_restrained.hi, 'विवादित दावा या न्यायालय का आदेश'],
];

test('every text the review changed reads exactly as the user wrote it', () => {
  assert.deepEqual(REVIEWED.filter(([, now, wanted]) => now !== wanted).map(([id]) => id), []);
});

test('the Hindi sentence that counts the changes reads as the review wrote it', () => {
  // the user's own example (Q9): no account was dropped, so that count is left out
  const q9 = [{ account_id: 'a', bank: 'sbi', kind: 'savings', state: 'added',
    routes: { added: ['nominee_or_survivor', 'legal_heir_up_to_limit'], removed: ['will_with_probate'] },
    docs: { added: [added('claim_form', 'required'), added('ovd'), added('death_proof', 'required')], removed: [added('probate', 'required')] } }];
  assert.equal(
    summaryText({ ok: true, accounts: q9 }, 'hi'),
    'यह तुलना आपके अपने जवाबों से है। जोड़े गए खाते: 1। जोड़े गए रास्ते: 2। हटाए गए रास्ते: 1। जोड़े गए दस्तावेज़: 3। हटाए गए दस्तावेज़: 1।',
  );
  assert.equal(
    summaryText({ ok: true, accounts: ACCOUNTS }, 'hi'),
    'यह तुलना आपके अपने जवाबों से है। जोड़े गए खाते: 1। हटाए गए खाते: 2। जोड़े गए रास्ते: 3। हटाए गए रास्ते: 4। जोड़े गए दस्तावेज़: 5। हटाए गए दस्तावेज़: 6।',
  );
});

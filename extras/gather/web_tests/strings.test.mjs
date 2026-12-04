// The words the gathering list shows. The tables are checked against the contract's published schemas, so a value the
// contract adds fails here instead of showing up on the page as a bare key, and against the what-if panel's own tables, so
// the two pages call a bank, a kind of account and a need by the same words.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import { TAGS } from '../../../static/extras/gather/gather.js';
import { TEXT, TAG, BANK, KIND, DOC, UNREVIEWED, say, accountHeading } from '../../../static/extras/gather/strings.js';
// Only this test reads the what-if panel's tables; the page code of the two extras never imports each other.
import * as WHATIF from '../../../static/extras/whatif/strings.js';

const contract = (name) => JSON.parse(readFileSync(new URL(`../../../contract/${name}`, import.meta.url), 'utf8'));
const CASE_SCHEMA = contract('case.schema.json');
const RESULT_SCHEMA = contract('result.schema.json');
const DOC_INFO = contract('doc_info.json');
const ACCOUNT = CASE_SCHEMA.$defs.Account.properties;

const sorted = (list) => [...list].sort();

// the tables against the contract's published schemas

test('every document, bank and account kind the contract has is named, and nothing else is', () => {
  assert.deepEqual(sorted(Object.keys(DOC)), sorted(RESULT_SCHEMA.$defs.Doc.properties.key.enum));
  assert.deepEqual(sorted(Object.keys(BANK)), sorted(ACCOUNT.bank.enum));
  assert.deepEqual(sorted(Object.keys(KIND)), sorted(ACCOUNT.kind.enum));
});

test("the document names are the contract's own, in both languages", () => {
  assert.deepEqual(DOC, Object.fromEntries(Object.entries(DOC_INFO).map(([key, info]) => [key, info.label])));
});

test('there is a word for every thing the list can say about a document, and for nothing else', () => {
  assert.deepEqual(sorted(Object.keys(TAG)), sorted(TAGS));
  for (const tag of TAGS) {
    assert.notEqual(say(TAG, tag, 'en'), tag, tag);
    assert.notEqual(say(TAG, tag, 'hi'), tag, tag);
  }
});

// the same words as the what-if panel

test('a bank, a kind of account and a document are called what the what-if panel calls them', () => {
  assert.deepEqual(BANK, WHATIF.BANK);
  assert.deepEqual(KIND, WHATIF.KIND);
  assert.deepEqual(DOC, WHATIF.DOC);
});

test('"if it applies" and "the bank may ask" are the what-if panel\'s own words for those needs', () => {
  assert.deepEqual(TAG.if_applicable, WHATIF.NEED.if_applicable);
  assert.deepEqual(TAG.may_ask, WHATIF.NEED.bank_may_ask);
});

test('"required on every route" and "required on some routes only" are built on the what-if panel\'s word for required', () => {
  for (const tag of ['needed', 'some_routes']) {
    for (const lang of ['en', 'hi']) assert.ok(TAG[tag][lang].includes(WHATIF.NEED.required[lang]), `${tag} ${lang}`);
  }
});

// what every word looks like

const TABLES = { TEXT, TAG, BANK, KIND, DOC };
const leaves = (x) => (typeof x === 'string' ? [x] : Object.values(x).flatMap(leaves));
// every { en, hi } pair in a table, however deep
const pairs = (x) => (typeof x?.en === 'string' ? [x] : typeof x === 'object' ? Object.values(x).flatMap(pairs) : []);

test("every word the list shows is one line of plain text, as the contract's own texts are", () => {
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

test('the lines of the list are all different from each other, in each language', () => {
  for (const lang of ['en', 'hi']) assert.equal(new Set(Object.values(TEXT).map((text) => text[lang])).size, Object.keys(TEXT).length, lang);
});

test('the five tags have five different words, in each language', () => {
  for (const lang of ['en', 'hi']) assert.equal(new Set(TAGS.map((tag) => TAG[tag][lang])).size, TAGS.length, lang);
});

test('the lines the page shows on its own are the ones it needs, and no more', () => {
  assert.deepEqual(sorted(Object.keys(TEXT)), ['common', 'copied', 'empty', 'failed', 'fulltext', 'helper', 'note', 'pictures', 'policy', 'share', 'some', 'title']);
});

// The author reviewed the three lines of the switch between pictures and full text on 3 Dec 2026 and kept them as they were.
// The three lines of the share button (the button, what the page says after a copy, and after a failure) are new on 4 Dec 2026 and wait.
test('the lines of the list that wait for the author\'s review are the three of the share button', () => {
  assert.deepEqual(sorted(UNREVIEWED), ['copied', 'failed', 'share']);
});

test('the share button says what it does, and the two lines after it say what happened and what to do', () => {
  assert.equal(TEXT.share.en, 'Share the list');
  assert.match(TEXT.copied.en, /copied/);
  assert.match(TEXT.failed.en, /could|would not/);
});

test("the notice says what the counter sheet's notice says: guidance, not legal advice, and the bank's current policy governs", () => {
  assert.ok(TEXT.policy.en.includes("not legal advice, and the bank's current policy governs."));
  assert.ok(TEXT.policy.hi.includes('कानूनी सलाह नहीं। बैंक की मौजूदा नीति ही मान्य है।'));
});

// finding a word

test('say gives the word for the language asked', () => {
  assert.equal(say(KIND, 'savings', 'en'), KIND.savings.en);
  assert.equal(say(KIND, 'savings', 'hi'), KIND.savings.hi);
});

test('say gives a bank its full name in either language', () => {
  assert.equal(say(BANK, 'hdfc', 'en'), 'HDFC Bank');
  assert.equal(say(BANK, 'hdfc', 'hi'), 'HDFC Bank');
});

test('say gives English for a language the list does not have', () => {
  assert.equal(say(KIND, 'savings', 'fr'), KIND.savings.en);
  assert.equal(say(KIND, 'savings', undefined), KIND.savings.en);
});

test('say shows the key itself, as plain text, when the contract has a word the list does not know', () => {
  assert.equal(say(DOC, 'a_document_from_a_later_contract', 'en'), 'a_document_from_a_later_contract');
  assert.equal(say(DOC, '<b>x</b>', 'hi'), '<b>x</b>');
  assert.equal(say(DOC, 'toString', 'en'), 'toString');
  assert.equal(say(DOC, '__proto__', 'en'), '__proto__');
});

test('say reads only what the table itself holds, never what it inherits', () => {
  const inheriting = Object.create({ word: { en: 'inherited', hi: 'inherited' } });
  assert.equal(say(inheriting, 'word', 'en'), 'word');
});

// naming an account

const SBI = { account_id: 'sbi-savings', bank: 'sbi', kind: 'savings' };

test('an account is named by its bank, its kind and its id, in the language asked', () => {
  assert.equal(accountHeading(SBI, 'en'), 'State Bank of India, Savings account (sbi-savings)');
  assert.equal(accountHeading(SBI, 'hi'), `State Bank of India, ${KIND.savings.hi} (sbi-savings)`);
});

test('an account is named in English for a language the list does not have', () => {
  assert.equal(accountHeading(SBI, 'fr'), accountHeading(SBI, 'en'));
  assert.equal(accountHeading(SBI, undefined), accountHeading(SBI, 'en'));
});

test('a bank or a kind the list does not know is shown as it is, and one that is missing is left out', () => {
  assert.equal(accountHeading({ account_id: 'x', bank: 'newbank', kind: 'newkind' }, 'en'), 'newbank, newkind (x)');
  assert.equal(accountHeading({ account_id: 'x', bank: 'sbi', kind: '' }, 'en'), 'State Bank of India (x)');
  assert.equal(accountHeading({ account_id: 'x', bank: '', kind: 'savings' }, 'en'), 'Savings account (x)');
  assert.equal(accountHeading({ account_id: 'x', bank: '', kind: '' }, 'en'), 'x');
});

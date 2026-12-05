// The copilot panel's words: every table pinned to the contract and to the reviewed what-if tables, the shape every line must have,
// and the helpers that turn contract values into words. No page, no network.
// Run by test_web.py, or alone: node --test extras/copilot/web_tests/
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { CODES, MAX_QUESTION } from '../../../static/extras/copilot/controller.js';
import * as WHATIF from '../../../static/extras/whatif/strings.js';
import { LINES as PAGE_LINES } from '../../../static/sources.js';
import {
  TEXT, FIELD_LABEL, VALUE_LABEL, BANK, KIND, ROUTE, NEED, DOC, ERROR, HINDI_REVIEWED,
  say, fill, amount, valueText, failureText, draftNotice, accountName, docLine, sourceLine, sourceName, sourceDate,
} from '../../../static/extras/copilot/strings.js';

const contract = (name) => JSON.parse(readFileSync(new URL(`../../../contract/${name}`, import.meta.url), 'utf8'));
const CASE_SCHEMA = contract('case.schema.json');
const RESULT_SCHEMA = contract('result.schema.json');
const DOC_INFO = contract('doc_info.json');
const ACCOUNT = CASE_SCHEMA.$defs.Account.properties;
const sorted = (list) => [...list].sort();
const keys = (table) => sorted(Object.keys(table));
const enums = (properties, except = []) =>
  Object.fromEntries(Object.entries(properties).filter(([name, p]) => p.enum && !except.includes(name)).map(([name, p]) => [name, sorted(p.enum)]));

// ---- the tables against the contract ----

test('every answer the contract lists has a question, and every value it can take has a name', () => {
  const answers = { ...enums(CASE_SCHEMA.properties), ...enums(ACCOUNT, ['bank', 'kind']) };
  assert.equal(Object.keys(answers).length, 9);
  assert.deepEqual(keys(VALUE_LABEL), keys(answers));
  for (const [field, values] of Object.entries(answers)) assert.deepEqual(keys(VALUE_LABEL[field]), values, field);
  assert.deepEqual(keys(FIELD_LABEL), sorted([...Object.keys(answers), 'balance']));
  assert.ok(Object.hasOwn(ACCOUNT, 'balance'), 'the contract no longer has a balance on an account');
});

test('routes, needs, documents, banks and kinds are exactly the contract\'s', () => {
  assert.deepEqual(keys(ROUTE), sorted(RESULT_SCHEMA.$defs.Branch.properties.route.enum));
  assert.deepEqual(keys(NEED), sorted(RESULT_SCHEMA.$defs.ChecklistItem.properties.need.enum));
  assert.deepEqual(keys(DOC), sorted(RESULT_SCHEMA.$defs.Doc.properties.key.enum));
  assert.deepEqual(keys(BANK), sorted(ACCOUNT.bank.enum));
  assert.deepEqual(keys(KIND), sorted(ACCOUNT.kind.enum));
  assert.deepEqual(BANK, { sbi: 'State Bank of India', hdfc: 'HDFC Bank', icici: 'ICICI Bank' });
});

test('the document names are the contract\'s own labels', () => {
  assert.deepEqual(DOC, Object.fromEntries(Object.entries(DOC_INFO).map(([key, info]) => [key, info.label])));
});

test('the tables shared with the what-if panel are word for word its reviewed ones', () => {
  for (const [name, table] of Object.entries({ VALUE_LABEL, BANK, KIND, ROUTE, NEED, DOC })) assert.deepEqual(table, WHATIF[name], name);
  assert.deepEqual({ ...WHATIF.FIELD_LABEL, balance: FIELD_LABEL.balance }, FIELD_LABEL);
});

test('the lines reused from the reviewed what-if panel and counter sheet are word for word the reviewed ones', () => {
  for (const key of ['caseGroup', 'changesTitle', 'nothingChanged', 'routesAdded', 'routesDropped', 'docsAdded', 'docsDropped']) {
    assert.deepEqual(TEXT[key], WHATIF.TEXT[key], key);
  }
  assert.deepEqual(TEXT.asOf, { en: 'as of {date}', hi: '{date} की स्थिति के अनुसार' });
  assert.deepEqual(ERROR.no_route, WHATIF.TEXT.noRoute);
  assert.deepEqual(ERROR.timeout, WHATIF.TEXT.timeout);
});

// ---- the shape of every line ----

const TABLES = { TEXT, FIELD_LABEL, VALUE_LABEL, BANK, KIND, ROUTE, NEED, DOC, ERROR };
const WORDS = Object.fromEntries(Object.entries(TABLES).filter(([name]) => name !== 'BANK')); // a bank is the same in both languages
const leaves = (x) => (typeof x === 'string' ? [x] : Object.values(x).flatMap(leaves));
const pairs = (x) => (typeof x?.en === 'string' ? [x] : typeof x === 'object' ? Object.values(x).flatMap(pairs) : []);
const JOINERS = ['‌', '‍'];
const DEVANAGARI = /[ऀ-ॿ]/u;

test('every line is one line of plain text: no markup, no control or invisible characters, ASCII digits only', () => {
  for (const [name, table] of Object.entries(TABLES)) {
    for (const text of leaves(table)) {
      assert.notEqual(text.trim(), '', name);
      assert.doesNotMatch(text, /[<>]/u, `${name}: ${text}`);
      for (const c of text) {
        assert.ok(JOINERS.includes(c) || !/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/u.test(c), `${name}: ${JSON.stringify(text)}`);
        assert.ok(c < '\u0080' || !/\p{Nd}/u.test(c), `${name}: ${text}`);
      }
    }
  }
});

test('every line has an English and a Hindi form, nothing else, and the Hindi is in Devanagari', () => {
  for (const [name, table] of Object.entries(WORDS)) {
    const found = pairs(table);
    assert.ok(found.length > 0, name);
    assert.equal(leaves(table).length, found.length * 2, `${name} has a line that is not an {en, hi} pair`);
    for (const word of found) {
      assert.deepEqual(Object.keys(word).sort(), ['en', 'hi'], `${name}: ${word.en}`);
      assert.match(word.hi, DEVANAGARI, `${name}: ${word.en}`);
      assert.doesNotMatch(word.en, DEVANAGARI, `${name}: ${word.en}`);
      assert.notEqual(word.hi, word.en, `${name}: ${word.en}`);
    }
  }
});

const blanks = (text) => [...text.matchAll(/\{([a-z]+)\}/g)].map((m) => m[1]).sort();
const BLANKS = {
  asOf: ['date'], fact: ['now', 'question', 'scope', 'was'], retryIn: ['n'], scenario: ['n'],
  balAtLeast: ['amount'], balUpTo: ['amount'], balRange: ['high', 'low'],
};

test('a template names the same blanks in both languages, each once, and nothing else is in braces', () => {
  for (const [name, table] of Object.entries(WORDS)) {
    for (const { en, hi } of pairs(table)) {
      assert.deepEqual(blanks(hi), blanks(en), `${name}: ${en}`);
      assert.equal(new Set(blanks(en)).size, blanks(en).length, `${name}: ${en}`);
      for (const text of [en, hi]) assert.doesNotMatch(text.replace(/\{[a-z]+\}/g, ''), /[{}]/, `${name}: ${text}`);
    }
  }
  for (const [key, word] of Object.entries(TEXT)) assert.deepEqual(blanks(word.en), BLANKS[key] ?? [], key);
});

test('a sentence ends with its own full stop', () => {
  const sentences = ['intro', 'ai', 'privacy', 'agree', 'answered', 'tooLong', 'notAnswered', 'automated', 'draft', 'retryIn', 'retryInOne', 'nothingChanged', 'freshLimit'];
  for (const key of sentences) {
    assert.ok(TEXT[key].en.endsWith('.'), key);
    assert.ok(TEXT[key].hi.endsWith('।'), key);
  }
  for (const [code, { en, hi }] of Object.entries(ERROR)) {
    assert.ok(en.endsWith('.'), code);
    assert.ok(hi.endsWith('।'), code);
  }
});

test('the panel says the question and the answers go to a third-party AI service, and that the rules decide what changes', () => {
  assert.equal(
    TEXT.ai.en,
    'Your question and your answers about the case are sent to a third-party AI service. It picks which answers to change and writes a short summary. The rules decide what changes.',
  );
  assert.match(TEXT.ai.hi, /\bAI\b/u);
});

test('the length the panel names is the length the reducer enforces', () => {
  for (const lang of ['en', 'hi']) assert.ok(TEXT.tooLong[lang].includes(String(MAX_QUESTION)), lang);
});

test('every failure the panel can show has words', () => {
  assert.deepEqual(keys(ERROR), sorted([...CODES, 'consent', 'timeout', 'unexpected']));
});

test('the tick box says what is agreed to, and the message for a press without the tick says that nothing is sent', () => {
  assert.match(TEXT.agree.en, /third-party AI service/);
  assert.match(TEXT.agree.hi, /बाहरी AI सेवा/u);
  assert.match(ERROR.consent.en, /nothing is sent/i);
  assert.match(ERROR.consent.hi, /टिक/u);
  assert.doesNotMatch(TEXT.agree.hi + ERROR.consent.hi, /ता हूँ|ती हूँ|ता हूं|ती हूं/u, 'no verb that changes with the reader\'s sex');
});

test('the list of days the sources were checked has a heading and the limit of a check, and the limit is the sentence the page has reviewed', () => {
  assert.deepEqual(TEXT.freshTitle, { en: 'When the sources were last checked', hi: 'स्रोतों की पिछली जाँच कब हुई' });
  assert.deepEqual(TEXT.freshLimit, PAGE_LINES['checks.limit']);
  assert.match(TEXT.freshLimit.en, /does not show that nothing else changed/, 'a check never says that nothing changed');
});

test("the Hindi is marked reviewed (the tick box's sentence and the heading of the list of checked days, of 2 and 3 Dec 2026, were read on 4 Dec 2026), so the draft notice shows only if a line waits again", () => {
  assert.equal(HINDI_REVIEWED, true);
  assert.equal(draftNotice('hi', false), TEXT.draft.hi);
  assert.equal(draftNotice('en', false), null);
  assert.equal(draftNotice('hi', true), null);
  assert.equal(draftNotice('fr', false), null);
  assert.equal(draftNotice('hi'), null);
  assert.equal(draftNotice('en'), null);
});

// ---- the helpers ----

test('say finds the word for a key in the language asked and shows an unknown key as it is', () => {
  assert.equal(say(ROUTE, 'nominee_or_survivor', 'en'), 'Nominee or surviving holder');
  assert.equal(say(ROUTE, 'nominee_or_survivor', 'hi'), 'नॉमिनी या जीवित खाताधारक');
  assert.equal(say(BANK, 'sbi', 'hi'), 'State Bank of India');
  for (const lang of ['fr', 'HI', undefined, null, 7]) assert.equal(say(KIND, 'savings', lang), 'Savings account');
  for (const key of ['a_route_from_a_later_contract', '<b>x</b>', 'toString', '__proto__', 'constructor']) assert.equal(say(ROUTE, key, 'hi'), key);
  assert.equal(say(Object.create({ word: { en: 'inherited', hi: 'inherited' } }), 'word', 'en'), 'word');
});

test('fill puts values into a template in one pass and leaves a blank it has no value for as written', () => {
  assert.equal(fill('{a} and {b}', { a: '1', b: '2' }), '1 and 2');
  assert.equal(fill('{a} {b}', { a: '{b}', b: 'x' }), '{b} x');
  assert.equal(fill('{a} {zzz}', { a: 1 }), '1 {zzz}');
  assert.equal(fill('{constructor}', {}), '{constructor}');
  assert.equal(fill('$& {a}', { a: '$&' }), '$& $&');
});

const AMOUNTS = [
  [{ low: 0, high: null }, 'Not known', 'पता नहीं'],
  [{ low: 500000, high: null }, '₹5,00,000 or more', '₹5,00,000 या उससे अधिक'],
  [{ low: 0, high: 500000 }, 'Up to ₹5,00,000', '₹5,00,000 तक'],
  [{ low: 20000000, high: 20000000 }, '₹2,00,00,000', '₹2,00,00,000'],
  [{ low: 400000, high: 600000 }, '₹4,00,000 to ₹6,00,000', '₹4,00,000 से ₹6,00,000 तक'],
  [{ low: 0, high: 0 }, '₹0', '₹0'],
];

test('a balance is an amount in rupees, grouped the Indian way, in the language asked', () => {
  for (const [balance, en, hi] of AMOUNTS) {
    assert.equal(amount(balance, 'en'), en, JSON.stringify(balance));
    assert.equal(amount(balance, 'hi'), hi, JSON.stringify(balance));
    assert.equal(amount(balance, 'fr'), en);
  }
  for (const [n, text] of [[999, '₹999'], [1000, '₹1,000'], [12345, '₹12,345'], [123456, '₹1,23,456'], [15000000, '₹1,50,00,000']]) {
    assert.equal(amount({ low: n, high: n }, 'en'), text);
  }
  assert.equal(amount(Object.freeze({ low: 1, high: 2 }), 'en'), '₹1 to ₹2');
});

test('what is not a balance is shown as the text it is, and never throws', () => {
  const loop = {};
  loop.self = loop;
  for (const bad of [
    { low: -1, high: null }, { low: 1.5, high: null }, { low: 10, high: 5 }, { low: '5', high: null }, { low: 0 }, { low: null, high: 5 },
    { low: 1e21, high: null }, null, 'x', 7, [], undefined,
  ]) {
    assert.equal(amount(bad, 'en'), String(JSON.stringify(bad)), String(bad));
  }
  assert.equal(amount(10n, 'hi'), '10');
  assert.doesNotThrow(() => amount(loop, 'en'));
});

test('valueText names an answer\'s value in the language asked, and a balance as an amount', () => {
  assert.equal(valueText('will', 'yes', 'hi'), 'हाँ');
  assert.equal(valueText('will', 'unknown', 'en'), "Don't know");
  assert.equal(valueText('claimant_role', 'legal_heir', 'en'), 'A legal heir');
  assert.equal(valueText('holders', 'joint', 'hi'), 'संयुक्त खाताधारक');
  assert.equal(valueText('balance', { low: 0, high: 500000 }, 'en'), 'Up to ₹5,00,000');
  assert.equal(valueText('a_new_field', 'maybe', 'en'), 'maybe');
  assert.equal(valueText('will', 'a_new_value', 'hi'), 'a_new_value');
  assert.equal(valueText('toString', 'x', 'en'), 'x');
  assert.equal(valueText('will', 7, 'en'), '7');
  assert.equal(valueText('will', { low: 1 }, 'en'), '{"low":1}');
  assert.equal(valueText('will', null, 'en'), 'null');
});

test('failureText says what went wrong, and after a rate limit when to try again', () => {
  for (const lang of ['en', 'hi']) assert.equal(failureText({ code: 'copilot_failed', retryAfter: null }, lang), ERROR.copilot_failed[lang]);
  assert.equal(failureText({ code: 'rate_limited', retryAfter: 7 }, 'en'), `${ERROR.rate_limited.en} Try again in 7 seconds.`);
  assert.equal(failureText({ code: 'rate_limited', retryAfter: 1 }, 'en'), `${ERROR.rate_limited.en} Try again in 1 second.`);
  const hi = failureText({ code: 'rate_limited', retryAfter: 7 }, 'hi');
  assert.ok(hi.startsWith(`${ERROR.rate_limited.hi} `) && hi.endsWith('।') && hi.includes('7'), hi);
  assert.equal(failureText({ code: 'rate_limited', retryAfter: null }, 'en'), ERROR.rate_limited.en);
  assert.equal(failureText({ code: 'brand_new', retryAfter: null }, 'en'), 'brand_new');
});

test('an account is named by its bank and kind, a document by its name and what the checklist needs of it', () => {
  assert.equal(accountName('sbi', 'savings', 'en'), 'State Bank of India, Savings account');
  assert.equal(accountName('hdfc', 'term_deposit', 'hi'), 'HDFC Bank, सावधि जमा');
  assert.equal(accountName('zzz', 'kind_x', 'hi'), 'zzz, kind_x');
  assert.equal(docLine({ key: 'probate', needs: ['required'] }, 'en'), 'Probate of the Will (Required)');
  assert.equal(docLine({ key: 'probate', needs: ['required', 'if_applicable'] }, 'hi'), 'वसीयत का प्रोबेट (आवश्यक, यदि आप पर लागू हो)');
  assert.equal(docLine({ key: 'probate', needs: [] }, 'en'), 'Probate of the Will');
  assert.equal(docLine({ key: 'a_doc_from_later', needs: ['x'] }, 'en'), 'a_doc_from_later (x)');
});

test('a source is named by its title and place, with its date when it has one, and never by its internal id', () => {
  const citation = { passage_id: 'rbi.283', source: 'rbi-170md', source_title: 'RBI 170MD', locator: 'para 283', as_of: '2026-10-01' };
  assert.equal(sourceLine(citation, 'en'), 'RBI 170MD, para 283, as of 2026-10-01');
  assert.equal(sourceLine(citation, 'hi'), 'RBI 170MD, para 283, 2026-10-01 की स्थिति के अनुसार');
  assert.equal(sourceLine({ ...citation, as_of: null }, 'en'), 'RBI 170MD, para 283');
  assert.equal(sourceLine({ ...citation, as_of: undefined }, 'hi'), 'RBI 170MD, para 283');
  assert.ok(!sourceLine(citation, 'en').includes('rbi.283'));
});

test('a source line has two halves: the title and place, which are the document\'s own English, and the date, which is in the language asked', () => {
  const citation = { passage_id: 'rbi.283', source: 'rbi-170md', source_title: 'RBI 170MD', locator: 'para 283', as_of: '2026-10-01' };
  assert.equal(sourceName(citation), 'RBI 170MD, para 283');
  assert.equal(sourceDate(citation, 'en'), 'as of 2026-10-01');
  assert.equal(sourceDate(citation, 'hi'), '2026-10-01 की स्थिति के अनुसार');
  assert.equal(sourceDate({ ...citation, as_of: null }, 'en'), '');
  assert.equal(sourceDate({ ...citation, as_of: undefined }, 'hi'), '');
  for (const lang of ['en', 'hi']) assert.equal(sourceLine(citation, lang), `${sourceName(citation)}, ${sourceDate(citation, lang)}`, 'the two halves are the line');
});

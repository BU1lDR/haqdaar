// The daily check of the sources, as the page reads it (static/sources.js): what a source line says about the last check of its file, and the words it says it in.
// What the server sends (GET /api/checks, app/readcheck.py) is read as plain data here: no DOM, no fetch, so node can test it.
import { test } from 'node:test';
import assert from 'node:assert/strict';

import { LINES, UNREVIEWED, lostDay, namedSources, rowFor, say, stampFor } from '../static/sources.js';

// The shape app/readcheck.py sends: a file read again by Olostep (SBI and HDFC) has the day, the passages not found and the passages that could not be judged;
// a file checked by hand (ICICI, RBI) has the day and how: a saved copy of the file, or the page's own date and version.
const CHECKS = {
  live: {
    'sbi-forms': { date: '2026-12-03', bad: ['sbi.i-a.1'], unread: ['sbi.i-b.2'] },
    'hdfc-i-b': { date: '2026-12-02', bad: [], unread: [] },
  },
  hand: {
    'icici-policy': { date: '2026-12-03', how: 'copy' },
    'rbi-170md-web-page': { date: '2026-12-03', how: 'page' },
  },
};

// --- a stamp for one source line ---------------------------------------------------------------------------------------------

test('a passage of a file that was read again and found is stamped as found, with the day it was read', () => {
  assert.deepEqual(stampFor(CHECKS, 'sbi-forms', 'sbi.i-b.6'), { key: 'stamp.found', date: '2026-12-03' });
  assert.deepEqual(stampFor(CHECKS, 'hdfc-i-b', 'hdfc.i-b.6'), { key: 'stamp.found', date: '2026-12-02' });
});

test('a passage the reading did not find is stamped as not found', () => {
  assert.deepEqual(stampFor(CHECKS, 'sbi-forms', 'sbi.i-a.1'), { key: 'stamp.missing', date: '2026-12-03' });
});

test('a passage the reader could not judge has no stamp, whatever the rest of its file did', () => {
  assert.equal(stampFor(CHECKS, 'sbi-forms', 'sbi.i-b.2'), null);
});

test('a file checked by hand is stamped with how it was checked', () => {
  assert.deepEqual(stampFor(CHECKS, 'icici-policy', 'icici.1'), { key: 'stamp.hand.copy', date: '2026-12-03' });
  assert.deepEqual(stampFor(CHECKS, 'rbi-170md-web-page', 'rbi.290'), { key: 'stamp.hand.page', date: '2026-12-03' });
});

test('a file with no check on record has no stamp', () => {
  assert.equal(stampFor(CHECKS, 'hdfc-policy', 'hdfc.policy.5.i.d'), null);
  assert.equal(stampFor(CHECKS, undefined, 'x'), null);
});

test('what the server sends is read as data: anything that is not a plain check is no stamp, and nothing throws', () => {
  const odd = [null, undefined, 5, 'sbi-forms', [], {}, { live: 5 }, { live: [] }, { live: { 'sbi-forms': null } }, { live: { 'sbi-forms': 'today' } },
    { live: { 'sbi-forms': { date: 'yesterday', bad: [], unread: [] } } }, { live: { 'sbi-forms': { date: '2026-13-45', bad: [], unread: [] } } },
    { live: { 'sbi-forms': { date: '2026-12-03<b>', bad: [], unread: [] } } }, { live: { 'sbi-forms': { date: 20261203, bad: [], unread: [] } } },
    { live: { 'sbi-forms': { date: '2026-12-03', bad: 'sbi.i-b.6', unread: [] } } }, { live: { 'sbi-forms': { date: '2026-12-03' } } },
    { hand: { 'sbi-forms': { date: '2026-12-03', how: 'magic' } } }, { hand: { 'sbi-forms': { date: 'soon', how: 'copy' } } }, { hand: { 'sbi-forms': 'copy' } }, { hand: 7 }];
  for (const checks of odd) {
    assert.equal(stampFor(checks, 'sbi-forms', 'sbi.i-b.6'), null, JSON.stringify(checks));
    assert.deepEqual(rowFor(checks, 'sbi-forms'), { key: 'checks.none', date: null }, JSON.stringify(checks));
  }
});

test('a name every object inherits is not a source', () => {
  for (const name of ['constructor', '__proto__', 'toString', 'hasOwnProperty']) {
    assert.equal(stampFor(CHECKS, name, 'x'), null, name);
    assert.deepEqual(rowFor(CHECKS, name), { key: 'checks.none', date: null }, name);
  }
});

test('a check the object only inherits is no check', () => {
  const inherited = { live: Object.create({ 'sbi-forms': { date: '2026-12-03', bad: [], unread: [] } }), hand: Object.create({ 'icici-policy': { date: '2026-12-03', how: 'copy' } }) };
  assert.equal(stampFor(inherited, 'sbi-forms', 'x'), null);
  assert.equal(stampFor(inherited, 'icici-policy', 'x'), null);
  assert.deepEqual(rowFor(inherited, 'sbi-forms'), { key: 'checks.none', date: null });
});

// --- the warning at the top of an account ---------------------------------------------------------------------------------------

const LOST = { live: { 'sbi-forms': { date: '2026-12-03', bad: ['sbi.i-a.1'], unread: [] }, 'hdfc-i-b': { date: '2026-12-02', bad: ['hdfc.i-b.6'], unread: [] } } };
const at = (source, passage) => ({ source, passage });

test('the day an account\'s words were last not found again is the day of the check that lost them, the latest when it lost several, and nothing when it lost none', () => {
  assert.equal(lostDay(LOST, [at('hdfc-i-b', 'hdfc.i-b.6')]), '2026-12-02');
  assert.equal(lostDay(LOST, [at('hdfc-i-b', 'hdfc.i-b.6'), at('sbi-forms', 'sbi.i-a.1')]), '2026-12-03', 'the latest of them, whatever the order');
  assert.equal(lostDay(LOST, [at('sbi-forms', 'sbi.i-a.1'), at('hdfc-i-b', 'hdfc.i-b.6')]), '2026-12-03');
  assert.equal(lostDay(LOST, [at('hdfc-i-b', 'hdfc.i-b.7'), at('sbi-forms', 'sbi.i-b.1')]), null, 'passages that were found');
  assert.equal(lostDay(LOST, []), null, 'an account that rests on no source');
});

test('a passage the reader could not judge, a file checked by hand, a file with no check and anything that is not a check do not make the account say its words were lost', () => {
  assert.equal(lostDay(CHECKS, [at('sbi-forms', 'sbi.i-b.2')]), null, 'could not be judged');
  assert.equal(lostDay(CHECKS, [at('icici-policy', 'icici.1'), at('rbi-170md-web-page', 'rbi.290')]), null, 'by hand');
  assert.equal(lostDay(CHECKS, [at('hdfc-policy', 'hdfc.policy.5.i.d')]), null, 'no check on record');
  for (const odd of [null, undefined, 5, 'sbi-forms', [], {}, { live: 5 }, { live: { 'sbi-forms': { date: 'yesterday', bad: ['sbi.i-a.1'], unread: [] } } }]) {
    assert.equal(lostDay(odd, [at('sbi-forms', 'sbi.i-a.1')]), null, JSON.stringify(odd));
  }
});

// --- a row of the list of sources ---------------------------------------------------------------------------------------------

test('a file read again is listed with the day it was read, even when some of its passages were not found', () => {
  assert.deepEqual(rowFor(CHECKS, 'sbi-forms'), { key: 'checks.live', date: '2026-12-03' });
  assert.deepEqual(rowFor(CHECKS, 'hdfc-i-b'), { key: 'checks.live', date: '2026-12-02' });
});

test('a file checked by hand is listed with the day, and one with no check on record says so', () => {
  assert.deepEqual(rowFor(CHECKS, 'icici-policy'), { key: 'checks.hand', date: '2026-12-03' });
  assert.deepEqual(rowFor(CHECKS, 'rbi-170md-web-page'), { key: 'checks.hand', date: '2026-12-03' });
  assert.deepEqual(rowFor(CHECKS, 'hdfc-policy'), { key: 'checks.none', date: null });
});

// --- the sources the server names ----------------------------------------------------------------------------------------------

test('the sources the server names are read as data: each with its title, in the order sent, and nothing that is not a title', () => {
  assert.deepEqual(namedSources({ titles: { 'sbi-forms': 'SBI forms', 'hdfc-policy': 'HDFC policy' } }), [['sbi-forms', 'SBI forms'], ['hdfc-policy', 'HDFC policy']]);
  assert.deepEqual(namedSources({ titles: { a: 'A', b: 5, c: '', d: null, e: ['E'], f: '  ' } }), [['a', 'A']]);
  for (const odd of [null, undefined, 5, 'titles', [], {}, CHECKS, { titles: null }, { titles: 'SBI' }, { titles: ['SBI forms'] }, { titles: {} }, { titles: 7 }]) {
    assert.deepEqual(namedSources(odd), [], JSON.stringify(odd));
  }
});

test('names the object only inherits are no names', () => {
  assert.deepEqual(namedSources({ titles: Object.create({ 'sbi-forms': 'SBI forms' }) }), []);
  assert.deepEqual(namedSources(Object.create({ titles: { 'sbi-forms': 'SBI forms' } })), []);
});

// --- the words ----------------------------------------------------------------------------------------------------------------

const DEVANAGARI = /[ऀ-ॿ]/;
const entries = Object.entries(LINES);
const slots = (s) => [...new Set([...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]))].sort();
const withoutSlots = (s) => s.replace(/\{\w+\}/g, '');
// The only Latin words a Hindi line may hold: the banks, the RBI and the service that reads the files, as the page's own table keeps them (web_tests/strings.test.mjs).
const LATIN = ['SBI', 'HDFC', 'ICICI', 'RBI', 'Olostep'];
const PROMISE = /guarantee|100\s?(%|percent)|hundred percent|(always|completely|fully) (correct|right|accurate)|error[- ]free|गारंटी|गारण्टी|प्रतिशत|फीसदी|त्रुटिहीन/i;

test('the table has the lines the page says, and no others', () => {
  assert.deepEqual(Object.keys(LINES).sort(), ['checks.hand', 'checks.intro', 'checks.limit', 'checks.live', 'checks.none', 'checks.title', 'checks.warn',
    'stamp.found', 'stamp.hand.copy', 'stamp.hand.page', 'stamp.missing']);
});

test('the one line written after the author\'s review of 3 Dec 2026 is the only one of the stamps that waits for it', () => {
  assert.deepEqual([...UNREVIEWED], ['checks.warn']);
});

test('every line has an English and a Hindi form, and nothing else, written plainly', () => {
  for (const [key, text] of entries) {
    assert.match(key, /^[a-z][a-z0-9_]*(\.[a-z0-9_]+)+$/, key);
    assert.deepEqual(Object.keys(text).sort(), ['en', 'hi'], key);
    for (const lang of ['en', 'hi']) {
      const s = text[lang];
      assert.ok(typeof s === 'string' && s !== '' && s === s.trim(), `${key}.${lang} is not a trimmed, non-empty string`);
      assert.doesNotMatch(s, /[<>]/, `${key}.${lang}`);
      assert.doesNotMatch(s.replace(/[‌‍]/g, ''), /[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/u, `${key}.${lang}`);
      assert.doesNotMatch(s, /(?![0-9])\p{Nd}/u, `${key}.${lang}`);
      assert.equal(s, s.normalize('NFC'), `${key}.${lang} is not NFC`);
      assert.doesNotMatch(s, PROMISE, `${key}.${lang} promises more than a check can`);
    }
  }
});

test('English is Latin and Hindi is Devanagari, apart from the names the page keeps in Latin, and both ask for the same placeholders', () => {
  for (const [key, { en, hi }] of entries) {
    assert.doesNotMatch(en, DEVANAGARI, `${key}.en`);
    assert.match(hi, DEVANAGARI, `${key}.hi`);
    const rest = LATIN.reduce((s, word) => s.replaceAll(word, ''), withoutSlots(hi));
    assert.doesNotMatch(rest, /[A-Za-z]/, `${key}.hi holds Latin letters that are not a name the page keeps in Latin`);
    assert.deepEqual(slots(hi), slots(en), key);
    for (const s of [en, hi]) assert.doesNotMatch(withoutSlots(s), /[{}]/, key);
  }
});

test('every sentence is short: 20 words at most', () => {
  const long = [];
  for (const [key, { en }] of entries) {
    for (const sentence of en.split(/(?<=[.!?:])\s+(?=[A-Z“"])/)) {
      const words = sentence.trim().split(/\s+/).length;
      if (words > 20) long.push(`${key} (${words} words): ${sentence.trim()}`);
    }
  }
  assert.deepEqual(long, [], 'shorten these, or split them in two');
});

test('the lines whose Hindi is not reviewed yet are lines of the table, each named once', () => {
  assert.ok(Array.isArray(UNREVIEWED));
  assert.deepEqual(UNREVIEWED.filter((k) => !(k in LINES)), []);
  assert.deepEqual(UNREVIEWED.filter((k, i) => UNREVIEWED.indexOf(k) !== i), []);
});

test('the lines say what a check is, and what it is not', () => {
  assert.match(LINES['checks.limit'].en, /quoted words were in the file/);
  assert.match(LINES['checks.limit'].en, /does not show that nothing else changed/);
  assert.match(LINES['stamp.missing'].en, /not found/);
  assert.match(LINES['stamp.missing'].en, /may have changed/);
  assert.match(LINES['stamp.missing'].en, /Ask the branch/);
  assert.match(LINES['stamp.hand.page'].en, /same date and version/);
  assert.match(LINES['checks.intro'].en, /Olostep/);
  assert.match(LINES['checks.intro'].en, /by hand/);
});

// The author reviewed these on 3 Dec 2026 and changed two: the service is described with "उद्धृत" (quoted), and the version is "वर्ज़न".
test('the Hindi the author changed on 3 Dec 2026 keeps its words', () => {
  assert.match(LINES['checks.intro'].hi, /^Olostep वेब की फ़ाइलें पढ़ने वाली एक सेवा है। वह SBI और HDFC की फ़ाइलें फिर से पढ़ती है। वह यहाँ उद्धृत शब्द ढूँढती है।/u);
  assert.match(LINES['stamp.hand.page'].hi, /वही तारीख़ और वर्ज़न है/u);
});

test('say gives the line in the language asked, English for any other, with the day written in', () => {
  assert.equal(say('stamp.found', 'en', { date: '3 Dec 2026' }), LINES['stamp.found'].en.replace('{date}', '3 Dec 2026'));
  assert.equal(say('stamp.found', 'hi', { date: '3 दिसंबर 2026' }), LINES['stamp.found'].hi.replace('{date}', '3 दिसंबर 2026'));
  assert.equal(say('stamp.found', 'fr', { date: 'x' }), say('stamp.found', 'en', { date: 'x' }));
  assert.equal(say('stamp.found', 'en'), LINES['stamp.found'].en, 'a day not given stays visible as {date}');
});

test('say fills a slot once, so a day that looks like a slot is left as it is, and a line it does not have is an error', () => {
  assert.equal(say('stamp.found', 'en', { date: '{date}' }), LINES['stamp.found'].en);
  assert.throws(() => say('stamp.nothing', 'en'), /no line/);
  assert.throws(() => say('constructor', 'en'), /no line/);
});

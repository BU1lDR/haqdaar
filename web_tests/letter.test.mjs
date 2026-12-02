// The Letter view as plain data (static/letter.js): which bank, what is written, what came back. No browser needed.
// The page (static/letter-view.js, static/app.js) draws this and sends the letter; the tests for that are the page scenes (web_tests/browser/page.mjs).
import { test } from 'node:test';
import assert from 'node:assert/strict';

import { errorView } from '../static/api.js';
import { MAX_LETTER, answered, sending, start } from '../static/letter.js';

const READ = { ok: true, data: { bank: 'sbi', hidden: 1, requests: [{ quote: 'a cancelled cheque', doc: null, passages: [] }], reply: 'To,' } };
const NOTHING = { ok: true, data: { bank: 'sbi', hidden: 0, requests: [], reply: '' } };
const written = (draft, bank = 'sbi') => Object.assign(start(), { draft, bank });
const refusal = (reason) => ({ ok: false, status: 422, slug: 'rejected', reason });

test('a new letter page is closed, empty, has no bank chosen, is not waiting and holds no error or result', () => {
  assert.deepEqual(start(), { open: false, bank: '', draft: '', reading: false, error: null, result: null });
  assert.notEqual(start(), start(), 'two pages must not share one object');
});

test('the longest letter is the server\'s own: a number, not a guess', () => {
  assert.ok(Number.isInteger(MAX_LETTER) && MAX_LETTER > 0);
});

test('sending gives back the letter as written, without the spaces round it, with its bank, and the page waits for the reading', () => {
  const letter = written('  Kindly send a cancelled cheque.  \n', 'hdfc');
  assert.deepEqual(sending(letter), { letter: 'Kindly send a cancelled cheque.', bank: 'hdfc' });
  assert.equal(letter.reading, true);
  assert.equal(letter.error, null);
  assert.equal(letter.draft, '  Kindly send a cancelled cheque.  \n', 'the words stay in the box, so a failure loses nothing and the letter can be read again');
});

test('sending nothing written reads nothing, and says what the server says to an empty letter, so the page can show it without asking the server', () => {
  for (const draft of ['', ' ', '\n\t \n', '\u00a0']) { // the last is a no-break space, which a phone's keyboard can type
    const letter = written(draft);
    assert.equal(sending(letter), null, JSON.stringify(draft));
    assert.equal(letter.reading, false, `${JSON.stringify(draft)}: nothing was sent, so nothing is waited for`);
    assert.deepEqual(letter.error, refusal('empty'), JSON.stringify(draft));
    assert.equal(errorView(letter.error).reasonKey, 'reject.empty', 'the page already has this line, in both languages');
  }
});

test('sending with no bank chosen reads nothing and says so, as a refusal the page has a line for', () => {
  const letter = written('Kindly send a cancelled cheque.', '');
  assert.equal(sending(letter), null);
  assert.equal(letter.reading, false);
  assert.deepEqual(letter.error, refusal('no_bank'));
  assert.equal(errorView(letter.error).key, 'error.rejected');
  assert.equal(errorView(letter.error).reasonKey, 'reject.no_bank');
});

test('with no bank and nothing written, the bank is asked for first: it is the first thing on the page', () => {
  const letter = written('', '');
  assert.equal(sending(letter), null);
  assert.deepEqual(letter.error, refusal('no_bank'));
});

test('a letter turned back for want of a bank or words leaves the reading already on the page where it is', () => {
  const letter = written('first', 'sbi');
  sending(letter);
  answered(letter, READ);
  Object.assign(letter, { draft: '', bank: 'sbi' });
  assert.equal(sending(letter), null);
  assert.deepEqual(letter.result, READ.data, 'nothing was asked, so what was shown stays');
});

test('while a letter is read, sending changes nothing and asks nothing more', () => {
  const letter = written('first');
  assert.notEqual(sending(letter), null);
  Object.assign(letter, { draft: 'second', bank: 'icici' }); // the page locks the box and the banks, but this must not rest on that
  const before = structuredClone(letter);
  assert.equal(sending(letter), null);
  assert.deepEqual(letter, before);
});

test('a reading is kept as the server sent it; the page stops waiting and the words and bank stay', () => {
  const letter = written('Kindly send a cancelled cheque.', 'icici');
  sending(letter);
  answered(letter, READ);
  assert.deepEqual(letter.result, READ.data);
  assert.equal(letter.error, null);
  assert.equal(letter.reading, false);
  assert.equal(letter.draft, 'Kindly send a cancelled cheque.');
  assert.equal(letter.bank, 'icici');
});

test('"the letter asks for nothing" is a reading like another: it is kept as the result, not shown as an error', () => {
  const letter = written('Thank you for your visit.');
  sending(letter);
  answered(letter, NOTHING);
  assert.deepEqual(letter.result, NOTHING.data);
  assert.equal(letter.error, null);
});

test('a refusal or a failure keeps what was written, is shown as the error and leaves no result', () => {
  const failures = [
    { ok: false, status: 0, slug: 'network' },
    { ok: false, status: 429, slug: 'rate_limited' },
    refusal('too_long'),
    { ok: false, status: 502, slug: 'decode_failed' },
    { ok: false, status: 503, slug: 'decode_unavailable' },
  ];
  for (const res of failures) {
    const letter = written('my letter');
    sending(letter);
    answered(letter, res);
    assert.equal(letter.result, null, res.slug);
    assert.equal(letter.draft, 'my letter', res.slug);
    assert.equal(letter.error, res, res.slug);
    assert.equal(letter.reading, false, res.slug);
  }
});

test('reading again forgets the last error and the last result, so what is shown is never for another letter', () => {
  const letter = written('my letter');
  sending(letter);
  answered(letter, { ok: false, status: 0, slug: 'network' });
  assert.notEqual(letter.error, null);
  assert.notEqual(sending(letter), null);
  assert.equal(letter.error, null, 'it is read again, so the old failure is no longer true');
  answered(letter, READ);
  assert.notEqual(letter.result, null);
  assert.notEqual(sending(letter), null);
  assert.equal(letter.result, null, 'a new reading is started: the old one is not for this letter');
});

test('a turned-back send forgets an earlier error but a good letter sent after it leaves none', () => {
  const letter = written('', 'sbi');
  assert.equal(sending(letter), null);
  assert.notEqual(letter.error, null);
  letter.draft = 'now something';
  assert.notEqual(sending(letter), null);
  assert.equal(letter.error, null);
});

// The separate Chat view as plain data (static/chat.js): what is written, what was asked, what came back. No browser needed.
// The page (static/chat-view.js, static/app.js) draws this and sends the question; the tests for that are the page scenes (web_tests/browser/page.mjs).
import { test } from 'node:test';
import assert from 'node:assert/strict';

import { errorView } from '../static/api.js';
import { answered, heard, sending, start } from '../static/chat.js';

const NONE = { ok: true, data: { passages: [] } };
const FOUND = { ok: true, data: { passages: [{ citation: { source_title: 'A source', locator: 'p. 1' }, text: 'A passage.' }] } };
const written = (draft) => Object.assign(start(), { draft });

test('a new chat is closed, empty, not waiting and has no error', () => {
  assert.deepEqual(start(), { open: false, log: [], draft: '', asking: false, error: null });
  assert.notEqual(start().log, start().log, 'two chats must not share one log');
});

test('sending gives back the question as written, without the spaces round it, and the chat waits for the answer', () => {
  const chat = written('  What does SBI need from a nominee?  \n');
  assert.equal(sending(chat), 'What does SBI need from a nominee?');
  assert.equal(chat.asking, true);
  assert.equal(chat.error, null);
  assert.equal(chat.draft, '  What does SBI need from a nominee?  \n', 'the words stay in the box until the answer is in, so a failure loses nothing');
  assert.deepEqual(chat.log, []);
});

test('sending nothing written makes no question, and says what the server says to an empty one, so the page can show it without asking the server', () => {
  for (const draft of ['', ' ', '   ', '\n\t \n', '\u00a0']) { // the last is a no-break space, which a phone's keyboard can type
    const chat = written(draft);
    assert.equal(sending(chat), null, JSON.stringify(draft));
    assert.equal(chat.asking, false, `${JSON.stringify(draft)}: nothing was sent, so nothing is waited for`);
    assert.deepEqual(chat.error, { ok: false, status: 422, slug: 'rejected', reason: 'empty' }, JSON.stringify(draft));
    assert.equal(errorView(chat.error).key, 'error.rejected');
    assert.equal(errorView(chat.error).reasonKey, 'reject.empty', 'the page already has this line, in both languages');
    assert.equal(chat.draft, draft);
  }
});

test('while a question is looked up, sending changes nothing and asks nothing more', () => {
  const chat = written('first');
  assert.equal(sending(chat), 'first');
  chat.draft = 'second'; // the page makes the box read-only, but this must not rest on that
  const before = structuredClone(chat);
  assert.equal(sending(chat), null);
  assert.deepEqual(chat, before);
});

test('an answer goes to the log with the question that was sent, the box is emptied and the chat stops waiting', () => {
  const chat = written('  Is a will needed?  ');
  const question = sending(chat);
  answered(chat, question, FOUND);
  assert.deepEqual(chat.log, [{ question: 'Is a will needed?', res: FOUND }]);
  assert.equal(chat.draft, '');
  assert.equal(chat.error, null);
  assert.equal(chat.asking, false);
});

test('"the documents do not say" is an answer like another: it is logged, not shown as an error', () => {
  const chat = written('Which colour is best for a bank passbook?');
  answered(chat, sending(chat), NONE);
  assert.deepEqual(chat.log.map((turn) => turn.res), [NONE]);
  assert.equal(chat.error, null);
});

test('the questions stay in the order they were asked, each with its own answer', () => {
  const chat = start();
  chat.draft = 'one';
  answered(chat, sending(chat), FOUND);
  chat.draft = 'two';
  answered(chat, sending(chat), NONE);
  assert.deepEqual(chat.log.map((turn) => turn.question), ['one', 'two']);
  assert.deepEqual(chat.log.map((turn) => turn.res), [FOUND, NONE]);
});

test('a refusal or a failure keeps what was written, is shown as the error and adds nothing to the log', () => {
  const failures = [
    { ok: false, status: 0, slug: 'network' },
    { ok: false, status: 429, slug: 'rate_limited' },
    { ok: false, status: 422, slug: 'rejected', reason: 'pan' },
    { ok: false, status: 502, slug: 'ask_failed' },
    { ok: false, status: 503, slug: 'ask_unavailable' },
  ];
  for (const res of failures) {
    const chat = written('my question');
    answered(chat, sending(chat), res);
    assert.deepEqual(chat.log, [], res.slug);
    assert.equal(chat.draft, 'my question', res.slug);
    assert.equal(chat.error, res, res.slug);
    assert.equal(chat.asking, false, res.slug);
  }
});

test('the next send forgets the last error, and a good answer after a failure leaves none', () => {
  const chat = written('my question');
  answered(chat, sending(chat), { ok: false, status: 0, slug: 'network' });
  assert.notEqual(chat.error, null);
  assert.equal(sending(chat), 'my question');
  assert.equal(chat.error, null, 'it is looked up again, so the old failure is no longer true');
  answered(chat, 'my question', FOUND);
  assert.equal(chat.error, null);
  assert.equal(chat.log.length, 1);
});

test('the empty-box error goes when something is written and sent', () => {
  const chat = written('');
  assert.equal(sending(chat), null);
  assert.notEqual(chat.error, null);
  chat.draft = 'now something';
  assert.equal(sending(chat), 'now something');
  assert.equal(chat.error, null);
});

test('words heard by the microphone are added to what is written, with one space between, and stand alone in an empty box', () => {
  assert.equal(heard('', 'is a will needed'), 'is a will needed');
  assert.equal(heard('   \n', 'is a will needed'), 'is a will needed');
  assert.equal(heard('What does the bank need', 'for a nominee'), 'What does the bank need for a nominee');
  assert.equal(heard('What does the bank need \n ', 'for a nominee'), 'What does the bank need for a nominee');
});

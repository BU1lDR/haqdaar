// Every string the control shows lives in messages.js. These tests cover the English tables; hindi.test.mjs covers the Hindi draft.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { MESSAGES, PHASE_TEXT, LABELS } from '../../../static/extras/voice/messages.js';
import { CODES } from '../../../static/extras/voice/upload.js';

const LOCAL_CODES = ['network', 'server_error', 'timeout', 'too_short', 'empty', 'mic_denied', 'mic_missing', 'mic_failed', 'unsupported', 'decode_failed', 'used'];
const PHASES = ['checking', 'off', 'consent', 'idle', 'starting', 'recording', 'processing', 'review'];

const everyText = () => [...Object.values(MESSAGES), ...Object.values(PHASE_TEXT), ...Object.values(LABELS)];

test('there is a message for every server code and every local code, and for nothing else', () => {
  assert.deepEqual(Object.keys(MESSAGES).sort(), [...CODES, ...LOCAL_CODES].sort());
});

test('there is a status text for every phase, and for nothing else', () => {
  assert.deepEqual(Object.keys(PHASE_TEXT).sort(), [...PHASES].sort());
});

test('there is a label for each part the control shows, and for nothing else', () => {
  const parts = ['title', 'notice', 'agree', 'language', 'hindi', 'english', 'record', 'stop', 'cancel', 'timer', 'text', 'use', 'discard'];
  assert.deepEqual(Object.keys(LABELS).sort(), [...parts].sort());
});

test('every string is non-empty text', () => {
  for (const text of everyText()) {
    assert.equal(typeof text, 'string');
    assert.ok(text.trim().length > 0);
  }
});

test('the consent notice says what the brief requires', () => {
  for (const phrase of ['third-party', 'speech', 'names', 'account numbers', 'Aadhaar', 'PAN', 'phone numbers']) {
    assert.ok(LABELS.notice.includes(phrase), `the notice should mention ${phrase}`);
  }
});

test('no string claims safety or accuracy', () => {
  for (const text of everyText()) assert.doesNotMatch(text, /\b(secure|safe|accurate|accuracy|guarantee[ds]?)\b|100\s*%/i);
});

test('the voice-off message tells the user to type', () => {
  assert.match(MESSAGES.voice_off, /type/i);
  assert.match(PHASE_TEXT.off, /type/i);
});

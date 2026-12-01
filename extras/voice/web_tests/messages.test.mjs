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

// The speech service is not this site's: what it keeps, and what it does with it, the site can neither see nor control. The notice says
// so before the first recording (and says "may": which terms apply to this use of the service is not known), that the control is for adults, and that the service
// does not allow voice input from some countries (the site cannot tell where a visitor is, so it says so and sends them to typing).
test('the consent notice names the speech service, says what it may do with the recording, that the site cannot see, control or delete that, who the control is for and where it is not allowed', () => {
  for (const phrase of ['Meta Model API', 'may keep the recording', 'improve its products', 'AI models', 'cannot see, control or delete', 'aged 18 or over',
    'does not allow voice input from some countries', 'China, Pakistan and Russia', 'please type instead']) {
    assert.ok(LABELS.notice.includes(phrase), `the notice should mention ${phrase}`);
  }
  assert.doesNotMatch(LABELS.notice, /\b(does not|will not|never) (keep|store|train|use)\b/i); // nothing is promised that the site cannot know
});

// Both the per-minute limit and the site's limit for the day answer with the same code, so the one text covers both.
test('the rate-limit message covers a limit for the day as well as one for the minute, and still sends the user to typing', () => {
  assert.match(MESSAGES.rate_limited, /today/i);
  assert.match(MESSAGES.rate_limited, /type/i);
});

test('no string claims safety or accuracy', () => {
  for (const text of everyText()) assert.doesNotMatch(text, /\b(secure|safe|accurate|accuracy|guarantee[ds]?)\b|100\s*%/i);
});

test('the voice-off message tells the user to type', () => {
  assert.match(MESSAGES.voice_off, /type/i);
  assert.match(PHASE_TEXT.off, /type/i);
});

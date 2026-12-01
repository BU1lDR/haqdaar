// The Hindi text of the voice control. It is a draft until the owner has reviewed it, so these tests hold what does not depend
// on word choice (the same keys as the English, Devanagari, NFC, each button named as it is labelled, typing offered wherever the
// English offers it, no promise of safety or accuracy) and pin the few words the consent notice cannot do without.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as M from '../../../static/extras/voice/messages.js';

const en = { MESSAGES: M.MESSAGES, PHASE_TEXT: M.PHASE_TEXT, LABELS: M.LABELS };
const hi = { MESSAGES: M.MESSAGES_HI, PHASE_TEXT: M.PHASE_TEXT_HI, LABELS: M.LABELS_HI };
const strings = Object.entries(hi).flatMap(([table, entries]) => Object.entries(entries ?? {}).map(([key, value]) => [`${table}.${key}`, value]));

test('the Hindi tables exist and have exactly the English keys', () => {
  for (const table of Object.keys(en)) {
    assert.ok(hi[table], `${table}_HI is missing`);
    assert.deepEqual(Object.keys(hi[table]).sort(), Object.keys(en[table]).sort(), table);
  }
});

test('every Hindi string is Devanagari text, stored in NFC and trimmed', () => {
  assert.ok(strings.length > 0, 'no Hindi strings');
  for (const [name, value] of strings) {
    assert.match(value, /\p{Script=Devanagari}/u, name);
    assert.equal(value, value.normalize('NFC'), `${name} is not NFC`);
    assert.equal(value, value.trim(), `${name} has spaces at its ends`);
  }
});

test('the consent notice says the recording goes to a third-party service and names what not to say', () => {
  assert.ok(hi.LABELS, 'LABELS_HI is missing');
  for (const word of ['बाहरी', 'आवाज़', 'पाठ', 'नाम', 'खाता संख्या', 'आधार', 'PAN', 'फोन नंबर']) {
    assert.ok(hi.LABELS.notice.includes(word), `the notice lacks ${word}`);
  }
});

// What the English notice adds to the first sentence (messages.test.mjs): the service by name, what it may do with the recording, that the site
// cannot see, control or delete that, the age and the countries. The Hindi keeps the service's name and the AI in Latin, as the privacy page does, and the number as a number.
test('the consent notice also names the speech service, mentions AI models, says the site cannot delete the recording, who the control is for and from which countries it is not allowed', () => {
  for (const word of ['Meta Model API', 'AI', '18', 'न मिटा सकती है', 'कुछ देशों से', 'चीन', 'पाकिस्तान', 'रूस']) {
    assert.ok(hi.LABELS.notice.includes(word), `the notice lacks ${word}`);
  }
});

test('the rate-limit message covers a limit for the day as well as one for the minute', () => {
  assert.ok(hi.MESSAGES.rate_limited.includes('आज'), 'the message does not mention today');
});

test('each instruction names its button exactly as the button is labelled, in both languages', () => {
  for (const [lang, t] of [['en', en], ['hi', hi]]) {
    assert.ok(t.PHASE_TEXT?.idle.includes(t.LABELS.record), `${lang}: idle`);
    assert.ok(t.PHASE_TEXT.recording.includes(t.LABELS.stop), `${lang}: recording`);
    assert.ok(t.PHASE_TEXT.review.includes(t.LABELS.use), `${lang}: review`);
    assert.ok(t.MESSAGES.too_short.includes(t.LABELS.record) && t.MESSAGES.too_short.includes(t.LABELS.stop), `${lang}: too_short`);
  }
});

test('where the English sends the user to typing, so does the Hindi, and nowhere else', () => {
  assert.ok(hi.MESSAGES, 'MESSAGES_HI is missing');
  for (const key of Object.keys(en.MESSAGES)) {
    assert.equal(hi.MESSAGES[key].includes('टाइप'), /type/i.test(en.MESSAGES[key]), key);
  }
  assert.ok(hi.PHASE_TEXT.off.includes('टाइप'), 'PHASE_TEXT.off');
});

test('the length limit named in the messages is the same 60 seconds in both languages', () => {
  assert.match(en.MESSAGES.too_long, /\b60\b/);
  assert.ok(hi.MESSAGES.too_long.includes('60'));
});

test('no Hindi string promises safety or accuracy', () => {
  assert.ok(strings.length > 0, 'no Hindi strings');
  for (const [name, value] of strings) assert.doesNotMatch(value, /सुरक्षित|सटीक|गारंटी|शत-प्रतिशत|100\s*%/, name);
});

test('the language names use the spellings the owner chose', () => {
  assert.equal(hi.LABELS?.hindi, 'हिंदी');
  assert.equal(hi.LABELS?.english, 'अंग्रेज़ी');
});

test('the Hindi is marked reviewed (28 Nov 2026), so no draft notice shows; the notice is still there for a day the flag is false', () => {
  assert.equal(M.HINDI_REVIEWED, true);
  assert.equal(M.draftNotice?.('hi'), null);
  assert.equal(M.draftNotice('en'), null);
  assert.ok(M.DRAFT_HI?.includes('मसौदा'), 'DRAFT_HI');
  assert.equal(M.draftNotice('hi', false), M.DRAFT_HI);
  assert.equal(M.draftNotice('en', false), null);
});

test('tables() gives the Hindi tables for hi and the English ones for anything else', () => {
  assert.equal(M.tables?.('hi').LABELS, M.LABELS_HI);
  for (const other of ['en', 'fr', '', undefined]) assert.equal(M.tables(other).LABELS, M.LABELS);
});

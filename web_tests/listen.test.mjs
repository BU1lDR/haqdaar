// The Listen button's two parts that need no page (static/listen.js): which of the browser's voices reads the page, and what it reads. The voices are plain data here.
import { test } from 'node:test';
import assert from 'node:assert/strict';

import { LISTEN, voiceFor } from '../static/listen.js';
import { has } from '../static/strings.js';

const voice = (name, lang, localService = true) => ({ name, lang, localService });

test('no voice at all, or none for the language of the page, gives no voice', () => {
  assert.equal(voiceFor('en', [], true), null);
  assert.equal(voiceFor('en', [voice('Hindi voice', 'hi-IN')], true), null);
  assert.equal(voiceFor('hi', [voice('English voice', 'en-US')], true), null);
});

test('a voice is found by the language it speaks, however the browser writes that: hi-IN, hi_IN as Android has it, HI-in, hi', () => {
  for (const lang of ['hi-IN', 'hi_IN', 'HI-in', 'hi']) assert.equal(voiceFor('hi', [voice('V', lang)], true)?.name, 'V', lang);
  for (const lang of ['en-US', 'en_GB', 'EN', 'en-IN']) assert.equal(voiceFor('en', [voice('V', lang)], true)?.name, 'V', lang);
});

test('a voice of another language whose name starts the same is not taken for it, and a voice with no language is let be', () => {
  for (const lang of ['hil-IN', 'high', 'hindi', 'h', '', undefined, null]) assert.equal(voiceFor('hi', [voice('V', lang)], true), null, String(lang));
  assert.equal(voiceFor('en', [voice('V', 'eng-US'), voice('W', 'en')], true)?.name, 'W');
});

test('a voice on this device comes before an online one, which may send the words away; then a voice for India; then the browser\'s own order', () => {
  const online = voice('Online India', 'en-IN', false);
  const here = voice('Here America', 'en-US', true);
  const hereIndia = voice('Here India', 'en-IN', true);
  assert.equal(voiceFor('en', [online, here], true).name, 'Here America', 'on this device, though not for India');
  assert.equal(voiceFor('en', [online, here, hereIndia], true).name, 'Here India', 'on this device and for India');
  assert.equal(voiceFor('en', [voice('A', 'en-US', false), voice('B', 'en-GB', false)], true).name, 'A', 'the same footing: the first the browser lists');
  assert.equal(voiceFor('en', [voice('A', 'en-US', false), voice('B', 'en-IN', false)], true).name, 'B', 'online both: the one for India');
});

test('Hindi is read only once its words have been reviewed; English does not wait for that', () => {
  const hindi = [voice('Hindi', 'hi-IN')];
  assert.equal(voiceFor('hi', hindi, false), null);
  assert.equal(voiceFor('hi', hindi, true)?.name, 'Hindi');
  assert.equal(voiceFor('en', [voice('English', 'en-US')], false)?.name, 'English');
});

test('the list the browser gives is read, not changed, and what comes back is one of its own voices', () => {
  const list = [voice('B', 'en-US', false), voice('A', 'en-IN', true)];
  const before = list.map((v) => v.name);
  assert.equal(voiceFor('en', list, true), list[1]);
  assert.deepEqual(list.map((v) => v.name), before);
  assert.equal(voiceFor('en', new Set(list), true), list[1], 'anything that can be listed will do');
});

// What the Listen button reads: the page's own fixed texts, in the order the page shows them (the opening, the four steps, what to leave out), and nothing a person writes,
// no plan and no answer. A change to this list is a change to what the page says aloud: the Hindi of each line has to be reviewed before it is read (voiceFor, above).
test('what is read aloud is the page\'s own fixed text, in the order the page shows it, and each is a text the page has', () => {
  assert.deepEqual(LISTEN, ['app.purpose', 'app.scope', 'app.how', 'app.notice.guide', 'help.steps', 'intake.heading', 'flow.start', 'card.heading', 'result.heading', 'ask.heading', 'app.notice.privacy', 'app.nosave']);
  for (const key of LISTEN) assert.ok(has(key), `the page has no text ${key}`);
  assert.equal(new Set(LISTEN).size, LISTEN.length, 'no text twice');
});

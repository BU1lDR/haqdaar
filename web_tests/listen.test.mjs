// The Listen button's two parts that need no page (static/listen.js): which of the browser's voices reads the page, and what it reads. The voices are plain data here.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import { keysFor, planLines, voiceFor } from '../static/listen.js';
import { has, t } from '../static/strings.js';
import { resultView } from '../static/view.js';

const json = (path) => JSON.parse(readFileSync(new URL(`../${path}`, import.meta.url), 'utf8'));
const DOCS = json('contract/doc_info.json');
const plansOf = (name, lang = 'en') => resultView(json(`contract/fixtures/${name}.result.json`), lang, DOCS).plans;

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

test('for what comes from the case (a plan) only a voice on this device will do: an online one may send the words to its maker, and the case is not for that', () => {
  const online = voice('Online', 'en-US', false);
  assert.equal(voiceFor('en', [online], true, true), null, 'an online voice alone gives none');
  assert.equal(voiceFor('en', [online, voice('Here', 'en-GB', true)], true, true).name, 'Here', 'the one on the device is found past it');
  assert.equal(voiceFor('en', [online], true)?.name, 'Online', 'the page\'s own fixed text may still use the online one');
  assert.equal(voiceFor('hi', [voice('Hindi', 'hi-IN')], false, true), null, 'and Hindi still waits for its review');
  assert.equal(voiceFor('hi', [voice('Hindi', 'hi-IN')], true, true)?.name, 'Hindi');
});

// What the bar's Listen reads on a screen that is not a question, the Chat or a letter: the fixed texts that screen shows, in the order it shows them, and nothing a person writes. A change to
// a list is a change to what the page says aloud: the Hindi of each line has to be reviewed before it is read (voiceFor, above). The browser scenes check each against what the screen shows.
test('what is read on each screen is the page\'s own fixed text, in the order that screen shows it, and each is a text the page has', () => {
  assert.deepEqual(keysFor('first'), ['start.line', 'app.notice.guide', 'flow.start']);
  assert.deepEqual(keysFor('first', { words: true }), ['start.line', 'app.notice.guide', 'flow.start', 'start.words'], 'the words come after the questions, and only when the page has that button');
  assert.deepEqual(keysFor('typing'), ['intake.heading', 'app.notice.privacy', 'app.nosave', 'intake.label', 'intake.hint', 'intake.ai', 'consent.label'], 'the notice that the words go to an AI service, and the tick under it');
  assert.deepEqual(keysFor('card'), ['card.heading', 'card.hint']);
  assert.deepEqual(keysFor('card', { sample: true }), ['card.heading', 'card.hint', 'sample.note'], 'a card that is the made-up example says so');
  assert.deepEqual(keysFor('card', { folded: true }), ['card.heading'], 'under a plan the card is folded to one line and its hint is not on the screen, so it is not read');
  assert.deepEqual(keysFor('card', { folded: true, sample: true }), ['card.heading', 'sample.note'], 'the note that it is the example stays outside the fold');
  for (const screen of ['first', 'typing', 'card']) {
    for (const keys of [keysFor(screen), keysFor(screen, { words: true, sample: true }), keysFor(screen, { words: true, sample: true, folded: true })]) {
      for (const key of keys) assert.ok(has(key), `the page has no text ${key}`);
      assert.equal(new Set(keys).size, keys.length, `${screen}: no text twice`);
    }
  }
});

// What the Listen button of one account reads: its title, then for each way the claim could go its name and its documents, as the page lists them, and nothing else: no source, no note,
// no condition, no limit, no date. The documents are our plain names for them, not the bank's, which are English on a Hindi page.
test('an account is read as its title, then each route with its documents under the page\'s own headings: one of several, the sets to add, and nothing from the sources, notes or conditions', () => {
  const [icici] = plansOf('nominee_icici');
  assert.deepEqual(planLines(icici, 1, 'en'), [
    'Account 1: ICICI Bank, savings account',
    'Claim by the nominee or the surviving holder',
    'Documents you need',
    'Claim form',
    'Death certificate',
    'Identity and address proof (Officially Valid Document)',
    'Acknowledgement receipt for deposit accounts',
  ]);
  const [sbi] = plansOf('two_banks_no_nominee');
  assert.deepEqual(planLines(sbi, 1, 'en'), [
    'Account 1: SBI, savings account',
    'Claim by a legal heir, amount within the limit',
    'Documents you need', 'Claim form', 'Death certificate', 'Identity and address proof (Officially Valid Document)', 'Bond of indemnity',
    'Any one of these:', 'Legal Heir Certificate', 'Declaration or affidavit about the legal heirs by an independent person',
    'Documents needed only in some situations', 'Letter of disclaimer / no objection from other legal heirs',
    'Claim by a legal heir, amount above the limit',
    'Documents you need', 'Claim form', 'Death certificate', 'Identity and address proof (Officially Valid Document)',
    'Documents the bank may also ask for', 'Bond of surety from a third party',
    'Plus one of these sets of documents',
    'Set 1', 'Documents you need', 'Succession Certificate',
    'Set 2', 'Documents you need', 'Bond of indemnity', 'Any one of these:', 'Legal Heir Certificate', 'Declaration or affidavit about the legal heirs by an independent person',
    'Documents needed only in some situations', 'Letter of disclaimer / no objection from other legal heirs',
  ]);
});

test('an account is read under the number it has on the page, and no source, note, condition or form number goes with it', () => {
  const plans = plansOf('two_banks_no_nominee');
  assert.equal(planLines(plans[1], 2, 'en')[0], 'Account 2: HDFC Bank, savings account');
  assert.ok(plans[1].deciding.length > 0, 'one of the two accounts has a note of its own, one that can change the route');
  plans.forEach((plan, i) => {
    const said = planLines(plan, i + 1, 'en').join('\n');
    assert.ok(plan.sources.length > 0 && plan.branches.every((b) => b.conditions.length > 0 && b.notes.length > 0), 'the plan has what is to be left out');
    const left = [...plan.sources.map((s) => s.source_title), ...[...plan.deciding, ...plan.notes].map((n) => n.text.text),
      ...plan.branches.flatMap((b) => [...b.conditions.map((c) => c.text.text), ...b.notes.map((n) => n.text.text)])].filter(Boolean);
    for (const text of left) assert.ok(!said.includes(text), `not read: ${text}`);
    assert.ok(!/\[\d+\]/.test(said), 'no source mark');
  });
});

test('in Hindi an account is read in the page\'s Hindi: its title, the route and the headings come from the same table the page draws from', () => {
  const [plan] = plansOf('nominee_icici', 'hi');
  const lines = planLines(plan, 1, 'hi');
  assert.equal(lines[0], t('plan.title', 'hi', { n: 1, bank: t('opt.icici', 'hi'), kind: t('kind.savings', 'hi') }));
  assert.equal(lines[1], t('route.nominee_or_survivor', 'hi'));
  assert.equal(lines[2], t('need.required', 'hi'));
  assert.ok(/[ऀ-ॿ]/.test(lines[1]), 'in Devanagari');
  assert.ok(lines.length > 3 && lines.slice(3).every((line) => line.length > 0), 'and a name for each document');
});

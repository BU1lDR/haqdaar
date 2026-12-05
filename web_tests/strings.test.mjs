// The page's text as plain data (static/strings.js): every sentence the page says, in English and in Hindi. No browser needed.
// A page that asks for a text the table does not have fails here, before anyone sees a blank.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import { HINDI_REVIEWED, LANGS, LANG_NAMES, STRINGS, UNREVIEWED, has, startLang, t } from '../static/strings.js';
import '../static/privacy-strings.js'; // the privacy page's own sentences join the table when this is imported: every check below holds them to the same rules
import { UNREVIEWED as GATHER_UNREVIEWED } from '../static/extras/gather/strings.js';
import { UNREVIEWED as SOURCES_UNREVIEWED } from '../static/sources.js';
import { ACCOUNT_FIELDS, CASE_FIELDS, blankValues, buildDraft } from '../static/card.js';
import { NOTE_GROUPS, OPEN_ORDER } from '../static/view.js';

const json = (path) => JSON.parse(readFileSync(new URL(`../${path}`, import.meta.url), 'utf8'));
const SCHEMA = json('contract/result.schema.json');

const DEVANAGARI = /[ऀ-ॿ]/;
const entries = Object.entries(STRINGS);
const missing = (keys) => keys.filter((k) => !has(k));
const need = (keys, what) => assert.deepEqual(missing(keys), [], `the page has no text for these ${what}`);
const enumOf = (def, prop) => {
  const list = SCHEMA.$defs[def]?.properties?.[prop]?.enum;
  assert.ok(Array.isArray(list) && list.length > 0, `result.schema.json has no $defs.${def}.properties.${prop}.enum`);
  return list;
};

// --- the table itself -------------------------------------------------------------------------------------------------------

test('every text has an English and a Hindi form, and nothing else', () => {
  assert.deepEqual(LANGS, ['en', 'hi']);
  assert.ok(entries.length > 0, 'the table is empty');
  for (const [key, text] of entries) {
    assert.match(key, /^[a-z][a-z0-9_]*(\.[a-z0-9_]+)+$/, key);
    assert.deepEqual(Object.keys(text).sort(), ['en', 'hi'], key);
    for (const lang of LANGS) {
      const s = text[lang];
      assert.ok(typeof s === 'string' && s !== '' && s === s.trim(), `${key}.${lang} is not a trimmed, non-empty string`);
    }
  }
});

test('no text is written twice: a repeated key in the table silently replaces the first one', () => {
  // The table is written in two files: the page's own (strings.js) and the privacy page's (privacy-strings.js).
  const source = ['strings.js', 'privacy-strings.js'].map((file) => readFileSync(new URL(`../static/${file}`, import.meta.url), 'utf8')).join('\n');
  const written = [...source.matchAll(/^ {2}"([^"]+)": \{/gm)].map((m) => m[1]); // app/test_page_strings.py reads the table the same way
  assert.deepEqual(written.filter((k, i) => written.indexOf(k) !== i), [], 'these keys are written more than once');
  assert.equal(written.length, entries.length, 'an entry is not written as   "key": {   or the table builds an entry another way');
  // a key in any other spelling (single quotes, backticks, bare) is still a key, so a repeat written that way shows as one line too many
  const anySpelling = [...source.matchAll(/^\s*["'`]?[\w.]+["'`]?\s*:\s*\{/gm)];
  assert.equal(anySpelling.length, entries.length, 'a key is repeated in a spelling the check above does not read');
});

test('the privacy page keeps its sentences in a file of its own, so a first visit does not carry them', () => {
  const eager = readFileSync(new URL('../static/strings.js', import.meta.url), 'utf8');
  assert.doesNotMatch(eager, /^ {2}"privacy\.[^"]+": \{/m, 'a privacy.* sentence is in strings.js, which every visit loads: it belongs in privacy-strings.js');
  const lazy = readFileSync(new URL('../static/privacy-strings.js', import.meta.url), 'utf8');
  assert.match(lazy, /^ {2}"privacy\.title": \{/m, 'privacy-strings.js has no privacy.* sentences');
});

test('a text is plain: one line, no angle brackets, no control or invisible characters, ASCII digits only', () => {
  for (const [key, text] of entries) {
    for (const lang of LANGS) {
      const s = text[lang];
      assert.doesNotMatch(s, /[<>]/, `${key}.${lang}`);
      assert.doesNotMatch(s.replace(/[\u200c\u200d]/g, ''), /[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/u, `${key}.${lang}`); // joiners are allowed
      assert.doesNotMatch(s, /(?![0-9])\p{Nd}/u, `${key}.${lang}`);
    }
  }
});

// Bank names, and the project's own name (HaqDaar), are written the same in both languages; these are the only other Latin words a Hindi text may hold.
const SAME = new Set(['opt.sbi', 'opt.hdfc', 'opt.icici', 'app.title']);
// 'Either or Survivor' is the passbook's own wording (the user's review, C30): quoted, so a family can match it on the papers.
// The privacy page names the services that read the words, hear the voice and check the banks' pages, as their owners name them; the longer names come first, so the shorter one is not taken out of them.
const LATIN = ['Meta Model API', 'SBI', 'HDFC', 'ICICI', 'Bank', 'RBI', 'PAN', 'AI', 'Either or Survivor', 'Amazon Web Services', 'Amazon Bedrock', 'Amazon', 'Olostep', 'HaqDaar'];
const withoutSlots = (s) => s.replace(/\{\w+\}/g, '');

test('English text is Latin and Hindi text is Devanagari, apart from the few names the page keeps in Latin', () => {
  for (const [key, { en, hi }] of entries) {
    if (SAME.has(key)) {
      assert.equal(hi, en, key);
      continue;
    }
    assert.doesNotMatch(en, DEVANAGARI, `${key}.en`);
    assert.match(hi, DEVANAGARI, `${key}.hi`);
    assert.notEqual(hi, en, key);
    const rest = LATIN.reduce((s, word) => s.replaceAll(word, ''), withoutSlots(hi));
    assert.doesNotMatch(rest, /[A-Za-z]/, `${key}.hi holds Latin letters that are not a name the page keeps in Latin`);
  }
});

const slots = (s) => [...new Set([...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]))].sort();

test('both languages ask for the same placeholders, and no brace is left over', () => {
  for (const [key, { en, hi }] of entries) {
    assert.deepEqual(slots(hi), slots(en), key);
    for (const s of [en, hi]) assert.doesNotMatch(withoutSlots(s), /[{}]/, key);
  }
});

// Words that promise more than the page can keep: "guarantee", "100%", "always correct", "error-free", and the Hindi for each
// (two spellings of "guarantee", both Hindi words for "percent", and "without error").
const PROMISE = /guarantee|100\s?(%|percent)|hundred percent|(always|completely|fully) (correct|right|accurate)|error[- ]free|गारंटी|गारण्टी|प्रतिशत|फीसदी|त्रुटिहीन/i;

test('the promise check catches the usual ways to promise too much', () => {
  const promises = ['guaranteed', '100% right', '100 % right', '100 percent right', 'hundred percent sure', 'always correct', 'completely accurate', 'fully right', 'error-free', 'error free',
    'गारंटी', 'गारण्टी', 'सौ प्रतिशत सही', '100 प्रतिशत सही', 'सौ फीसदी सही', 'शत-प्रतिशत', 'त्रुटिहीन'];
  for (const s of promises) assert.match(s, PROMISE, s);
});

test('no text promises what the page cannot', () => {
  for (const [key, text] of entries) {
    for (const lang of LANGS) assert.doesNotMatch(text[lang], PROMISE, `${key}.${lang}`);
  }
});

// Everyday language for a reader who reads little (row 6 of the polish): no sentence on the page runs past 20 words. The privacy and terms page is left out: it is
// the law's own text, read by choice. A sentence ends at a full stop, a question mark, an exclamation mark or a colon that a capital letter follows.
test('every sentence the page says is short: 20 words at most, apart from the privacy page', () => {
  const long = [];
  for (const [key, { en }] of entries) {
    if (key.startsWith('privacy.')) continue;
    for (const sentence of en.split(/(?<=[.!?:])\s+(?=[A-Z“"])/)) {
      const words = sentence.trim().split(/\s+/).length;
      if (words > 20) long.push(`${key} (${words} words): ${sentence.trim()}`);
    }
  }
  assert.deepEqual(long, [], 'shorten these, or split them in two');
});

// What the page must always say, and what each label means. A pin is a word whose loss, or whose turning round ("governs" to
// "may apply", a dropped "not"), would make the page say something else. Both sides are compared after NFC, so a pasted nukta
// (ज़ as one letter or as two) does not matter. A Hindi line the reviewer rewrites fails here on purpose: check the meaning, then change the pin.
const AI_NOTICE = [[/AI/, /sent/i, /third-party/i, /leave out/i, /account numbers/i], [/AI/, /बाहरी/, /भेजा/, /खाता/, /न लिखें/]];
const MEANING = [
  ['app.notice.guide', [/not legal advice/i, /current policy governs/], [/कानूनी सलाह नहीं/, /मौजूदा नीति ही मान्य है/]],
  ['app.notice.affiliation', [/not affiliated/i, /RBI/], [/संबंध नहीं/, /RBI/]],
  ['app.notice.privacy', [/do not type/i, /account number/i, /Aadhaar/, /PAN/, /phone/i, /do not need/i], [/न लिखें/, /खाता/, /आधार/, /PAN/, /फोन/, /ज़रूरत नहीं/]],
  ['intake.ai', ...AI_NOTICE],
  ['ask.ai', ...AI_NOTICE],
  ['hindi.fallback', [/\bonly\b/], [/केवल/]],
  ['help.circles', [/press its circle/, /at the top/], [/गोल बटन/, /ऊपर/]], // the three step circles are buttons, and nothing else on the page says so
  ['help.steps', [/three steps/, /one under the other/], [/तीन चरण/, /एक के नीचे एक/]], // Questions, Check, Plan: the question box under the plan is no step
  ['app.nosave', [/stay in this tab until you close it/, /never saved in your browser/], [/इस टैब में तब तक रहते हैं/, /टैब बंद नहीं करते/, /कभी नहीं सहेजे जाते/]], // the tab keeps the answers (static/keep.js) and never the words
  ['bar.home', [/start again/i], [/फिर से शुरू/]],
  ['bar.label', [/^Help and steps$/], [/^मदद और चरण$/]], // the bar holds Help and the three steps: "Start again" is not in it any more
  ['steps.intake', [/^Questions$/], [/^सवाल$/]], // the word under each step's circle, which is also its name for a screen reader
  ['steps.card', [/^Check$/], [/^जाँच$/]],
  ['steps.result', [/^Plan$/], [/^योजना$/]],
  ['amount.less', [/^Less than \{limit\}$/], [/^\{limit\} से कम$/]], // the two answers about a bank's limit: the page puts the limit in ("₹15 lakh"), and neither answer holds the limit itself
  ['amount.more', [/^More than \{limit\}$/], [/^\{limit\} से अधिक$/]],
  ['amount.know', [/^I know the exact amount$/], [/^मुझे सही रकम पता है।$/]], // the heading over the two boxes (the author's own wording, with the full stop)
  ['bar.listen', [/^listen$/i], [/सुनें/]],
  ['letter.ai', ...AI_NOTICE],
  ['letter.hides', [/hides long numbers/, /PANs/, /email addresses/, /before the letter goes to the AI service/, /Names and short numbers are not hidden/], [/लंबी संख्याएँ/, /PAN/, /ईमेल पते/, /छिपा देती है/, /नाम और छोटी संख्याएँ नहीं छिपाई जातीं/]], // what intake.core.redact does and does not hide: names and short numbers stay
  ['letter.nopassage', [/do not mention/, /may still ask/, /Ask the bank branch/], [/ज़िक्र नहीं/, /माँग सकता है/, /शाखा से पूछें/]], // no passage is not "not required": the bank may still ask, and the page does not say it is wrong
  ['letter.reply.hint', [/not legal advice/, /current policy governs/, /in English/], [/कानूनी सलाह नहीं/, /मौजूदा नीति ही मान्य है/, /अंग्रेज़ी में/]],
  ['letter.hidden', [/\{n\}/, /hidden before reading/i], [/\{n\}/, /छिपाई/]],
  ['bar.stop', [/^stop$/i], [/रोकें/]],
  ['help.again', [/\{button\}/, /clear everything/], [/\{button\}/, /मिटाकर/]],
  ['steps.label', [/steps/i], [/चरण/]],
  ['ticks.hint', [/Tick a document/, /stay in this tab until you close it/], [/टिक करें/, /इस टैब में तब तक रहते हैं/, /टैब बंद नहीं करते/]], // the ticks are the reader's own note, kept in the tab until it is closed: it must say how long
  ['app.how', [/never decides/], [/तय नहीं करता/]],
  ['card.hint', [/cannot be worked out/, /this page says so/], [/नहीं बन पाती/, /यह पेज आपको बता देगा/]], // it promises no more than a plan or a reason why there is none
  ['open.title', [/depends on one answer/, /still open/], [/एक ऐसे जवाब/, /अभी बाकी है/]], // it names an answer that is open: it does not say which route applies
  ['open.ask', [/Ask the bank branch/], [/शाखा से पूछें/]], // said only of the answers the bank holds (a nominee, a survivor clause): no source says where to look, so the page says whom to ask
  ['limit.of.bank_stated', [/this bank's limit of \{amount\}/], [/इस बैंक की \{amount\} की सीमा/]], // the limit the bank itself states
  ['limit.of.rbi_floor', [/not stated by the bank/, /at least \{amount\}/], [/बैंक ने नहीं बताई/, /कम से कम \{amount\}/]], // only the lowest the RBI allows: never passed off as the bank's own figure
  ['limit.up.met', [/within \{limit\}/, /simpler process applies/], [/\{limit\} के भीतर है/, /सरल प्रक्रिया लागू होती है/]],
  ['limit.up.open', [/only if/, /within \{limit\}/], [/तभी/, /\{limit\} के भीतर हो/]], // while the balance is not known the sentence says "only if", never that the process applies
  ['limit.above.met', [/above \{limit\}/, /this process applies/], [/\{limit\} से अधिक है/, /यही प्रक्रिया लागू होती है/]],
  ['limit.above.open', [/only if/, /above \{limit\}/], [/तभी/, /\{limit\} से अधिक हो/]],
  ['branch.packages', [/plus/i], [/इसके साथ/]],
  ['checklist.any_one', [/any one/i], [/कोई एक/]],
  ['need.required', [/you need/], [/आवश्यक/]],
  ['need.if_applicable', [/only in some situations/], [/कुछ स्थितियों में ही/]],
  ['need.bank_may_ask', [/may also ask for/], [/माँग सकता है/]],
  ['status.met', [/\bmatches\b/i], [/मेल खाता है/]],
  ['status.unknown', [/not known/i], [/पता नहीं/]],
  ['ask.none', [/do not answer/], [/उत्तर नहीं है/]],
  ['result.several', [/more than one route/], [/एक से अधिक रास्ते/]],
  // The Back button: the word the reviewed lines use for going back (the author's decision of 3 Dec 2026).
  ['flow.back', [/^Back$/], [/^वापस$/]],
  // The line under a plan about the bank's pages (app/watch.py): when they were last checked and that none changed, or that one did and the plan may be out of date. It never says a plan is current.
  ['fresh.ok', [/once a day/i, /Last checked \{date\}/, /No change seen since \{since\}/], [/दिन में एक बार/, /पिछली जाँच \{date\} को हुई/, /कोई बदलाव नहीं दिखा/]],
  ['fresh.changed', [/changed on \{date\}/, /may be out of date/, /check the current forms with the branch/], [/\{date\} को बदला/, /पुरानी हो सकती है/, /शाखा से मौजूदा फॉर्म पता कर लें/]],
  ['error.not_covered', [/not covered/], [/शामिल नहीं/]],
  ['error.reason', [/in English/], [/अंग्रेज़ी में/]],
  ['sample.note', [/invented/, /not a real/], [/काल्पनिक/]],
  // The privacy and terms page: what each paragraph must keep saying, because each is a claim about the code and a test somewhere shows it.
  ['privacy.what.body', [/free guide/, /no login/, /no adverts/, /takes no payment/], [/मुफ़्त/, /लॉगिन/, /विज्ञापन/, /कोई भुगतान नहीं/]],
  ['privacy.what.operator', [/run by \{operator\}/, /31 December 2026/, /may change or stop/], [/\{operator\}/, /31 दिसंबर 2026/, /बंद हो सकता है/]],
  ['privacy.send.body', [/sent from your browser/, /Amazon Bedrock/, /Amazon Web Services/, /nothing to a model/], [/भेजे जाते हैं/, /Amazon Bedrock/, /Amazon Web Services/, /नहीं भेजा जाता/]],
  ['privacy.send.screen', [/long number or a PAN/, /turned back before anything is sent/, /cannot catch names/], [/लंबी संख्या या PAN/, /भेजे जाने से पहले लौटा/, /नाम नहीं पहचान/]],
  ['privacy.send.letter', [/bank's letter/, /hides long numbers, PANs and email addresses/, /tells you how many/, /Names and short numbers are not hidden/, /only while it is read/, /No model writes it/],
    [/बैंक का पत्र/, /लंबी संख्याएँ, PAN और ईमेल पते छिपा देता है/, /कितने छिपाए गए/, /नाम और छोटी संख्याएँ नहीं छिपाई जातीं/, /केवल पढ़े जाने तक/, /कोई मॉडल नहीं लिखता/]],
  ['privacy.send.theirs', [/cannot see or control/, /outside India/, /own terms/], [/न देख सकती है और न नियंत्रित/, /भारत के बाहर/, /अपनी शर्तें/]],
  ['privacy.send.voice', [/Where this page offers voice input/, /Meta Model API/, /does not keep it/, /may keep the recording/, /improve its products/, /AI models/, /cannot see, control or delete/, /not screened/, /aged 18 or over/, /does not allow voice input from some countries/, /China, Pakistan and Russia/, /type instead/],
    [/जहाँ यह पेज बोलकर लिखने की सुविधा देता है/, /Meta Model API/, /उसके बाद न रिकॉर्डिंग रखती है, न उससे बना पाठ/, /रिकॉर्डिंग को रख सकती है/, /AI मॉडल/, /न नियंत्रित कर सकती है और न मिटा सकती है/, /जाँच नहीं/, /18 साल/, /कुछ देशों से बोलकर लिखने की अनुमति नहीं/, /चीन, पाकिस्तान और रूस/, /टाइप/]],
  ['privacy.send.listen', [/“Listen” button/, /fixed text/, /under each account of a plan/, /the question and the answers it offers/, /never reads out what you typed or which answers you chose/, /only by a voice kept on your phone or computer/, /only an online voice/, /online voice/, /sends the text being read/, /cannot see or control/, /only when your browser has a voice/],
    [/“सुनें” बटन/, /तय पाठ/, /हर खाते के नीचे/, /सवाल और उसके दिए हुए जवाब/, /कभी नहीं पढ़े जाते/, /केवल वही आवाज़ पढ़ती है जो आपके फोन या कंप्यूटर में रखी है/, /केवल ऑनलाइन आवाज़/, /ऑनलाइन आवाज़/, /अपने निर्माता की उस सेवा को भेजता है/, /न देख सकती है और न नियंत्रित/, /तभी दिखता है/]],
  ['privacy.send.watch', [/Olostep/, /once a day/, /records whether each page changed/, /may ask Olostep/, /only dates and whether a page changed/, /Nothing you write or choose is sent to Olostep/, /does not see your browser/, /only the listing page/, /may not show up as a change/, /own terms/],
    [/Olostep/, /दिन में एक बार/, /दर्ज करती है कि हर पेज बदला या नहीं/, /Olostep से वह दर्ज किया हुआ ब्योरा माँग सकता है/, /केवल तारीख़ें दिखती हैं/, /कुछ भी Olostep को नहीं भेजा जाता/, /ब्राउज़र नहीं देखती/, /केवल सूची वाले पेज/, /बदलाव के रूप में न दिखे/, /अपनी शर्तें/]],
  ['privacy.send.checks', [/Olostep/, /once a day/, /only the public address of each file/, /Nothing you write or choose is sent to Olostep/, /does not see your browser/, /does not show that nothing else changed/, /not read by Olostep/, /checked by hand/, /own terms apply/],
    [/Olostep/, /दिन में एक बार/, /केवल हर फ़ाइल का सार्वजनिक पता/, /कुछ भी Olostep को नहीं भेजा जाता/, /ब्राउज़र नहीं देखती/, /और कुछ नहीं बदला/, /Olostep नहीं पढ़ती/, /हाथ से जाँचे/, /अपनी शर्तें/]],
  ['privacy.keeps.nothing', [/does not keep what you type/, /not written to a file or a database/, /sets no cookies/, /Your own browser keeps your answers/, /in this browser tab until you close it/, /“Start again” clears them/, /close the tab when you finish/, /never kept in your browser/, /nothing from any other website/],
    [/आपका लिखा हुआ नहीं रखती/, /फ़ाइल या डेटाबेस में नहीं लिखा/, /कोई कुकी नहीं/, /आपका अपना ब्राउज़र/, /इस ब्राउज़र टैब में तब तक रखता है/, /“फिर से शुरू करें” दबाने पर वे मिट जाते हैं/, /टैब बंद कर दें/, /कभी नहीं रखा जाता/, /दूसरी वेबसाइट से कुछ नहीं/]],
  ['privacy.keeps.copy', [/saves a copy of the page's own files/, /holds nothing about your case/, /clearing this site's data/, /all need this site's server/, /only once you are back online/],
    [/पेज की अपनी फ़ाइलों/, /मामले की कोई जानकारी नहीं होती/, /इस साइट का डेटा मिटाकर/, /सर्वर की ज़रूरत होती है/, /दोबारा ऑनलाइन होंगे/]],
  ['privacy.keeps.logs', [/never holds anything you typed/], [/आपका लिखा कुछ भी कभी नहीं/]],
  ['privacy.keeps.counts', [/in its memory only/, /lost when the server restarts/], [/केवल अपनी मेमोरी में/, /मिट जाती हैं/]],
  ['privacy.keeps.host', [/may keep ordinary logs/, /does not control those logs/], [/लॉग रख सकती है/, /नियंत्रण नहीं है/]],
  ['privacy.terms.sources', [/published documents/, /date each plan shows/, /Check with the branch/], [/प्रकाशित दस्तावेज़ों/, /हर योजना में दिखाई गई/, /शाखा से पूछ लें/]],
  ['privacy.terms.extracts', [/belong to their publishers/, /word for word/, /not been asked for permission/, /taken down/], [/स्वामित्व उनके संबंधित प्रकाशकों के पास है/, /शब्दशः/, /अनुमति नहीं ली गई/, /हटवाना/]],
  ['privacy.terms.access', [/cannot reach any account or move any money/, /only from the bank/, /never asks for a password, an account number or a login/],
    [/किसी खाते तक नहीं पहुँच सकती/, /केवल बैंक से/, /कभी पासवर्ड, खाता संख्या या लॉगिन नहीं माँगती/]],
];
const nfc = (s) => s.normalize('NFC');
const kept = (key, lang, p) => has(key) && new RegExp(nfc(p.source), p.flags).test(nfc(STRINGS[key][lang]));

test('the notices and labels still say what the page rests on', () => {
  const lost = [];
  for (const [key, en, hi] of MEANING) {
    for (const [lang, pins] of [['en', en], ['hi', hi]]) lost.push(...pins.filter((p) => !kept(key, lang, p)).map((p) => `${key}.${lang} ${p}`));
  }
  assert.deepEqual(lost, [], 'a text no longer holds a word its meaning rests on: check what it says now, then change the pin');
});

// The page states no limit of the project (the user, 4 Dec 2026): not what it covers, not that its Hindi is unreviewed. The README's Known limits and the video say those. The two lines that stay
// were cut down from lines the author had read, by deleting a sentence or a clause and adding no word, so each is pinned whole.
test('the page states no limit of the project: no scope line, no notice about its Hindi, and the two lines cut down say only their question', () => {
  for (const key of ['app.scope', 'hindi.unreviewed']) assert.equal(has(key), false, `${key} is gone`);
  const said = (key) => [STRINGS[key].en, nfc(STRINGS[key].hi)];
  assert.deepEqual(said('start.more'), ['How it works', 'यह कैसे काम करता है']);
  assert.deepEqual(said('q.out_of_scope'), ['Did the person also have any of these at the bank?', 'जिनका निधन हुआ है, क्या उनका बैंक में इनमें से कुछ और भी था?']);
});

test('a text that quotes a label quotes it as the page shows it', () => {
  const quoted = (s) => `“${s}”`;
  const lost = [];
  for (const lang of LANGS) {
    for (const [key, label] of [['card.hint', 'opt.unknown'], ['amount.order', 'card.balance.to'], ['amount.order', 'card.balance.from'], ['privacy.send.listen', 'bar.listen']]) {
      if (!STRINGS[key][lang].includes(quoted(STRINGS[label][lang]))) lost.push(`${key}.${lang} does not quote ${label}`);
    }
    if (!STRINGS['help.again'][lang].includes(quoted('{button}'))) lost.push(`help.again.${lang} does not quote the button it is told`); // the page puts the bar's own label there
  }
  assert.deepEqual(lost, []);
});

test('the character counter reads "n of max" in both languages', () => {
  assert.match(t('text.counter', 'en', { n: 11, max: 22 }), /^11 of 22\b/);
  assert.match(t('text.counter', 'hi', { n: 11, max: 22 }), /22 में से 11/);
});

test('the count of documents ready reads "n of total" in both languages', () => {
  assert.equal(t('ready.count', 'en', { n: 3, total: 7 }), '3 of 7 documents ready');
  assert.equal(t('ready.count', 'hi', { n: 3, total: 7 }), '7 में से 3 दस्तावेज़ तैयार');
});

test('the card, folded under a plan, is titled "Your answers (change)" in both languages', () => {
  assert.equal(t('card.answers', 'en'), 'Your answers (change)');
  assert.equal(t('card.answers', 'hi'), 'आपके जवाब (बदलें)');
});

// --- looking a text up --------------------------------------------------------------------------------------------------------

test('t() picks the language, and falls back to English for any language it does not know', () => {
  const { en, hi } = STRINGS['app.title'];
  assert.equal(t('app.title', 'en'), en);
  assert.equal(t('app.title', 'hi'), hi);
  for (const odd of ['fr', '', undefined, null, 'HI', 'hi ']) assert.equal(t('app.title', odd), en, String(odd));
});

test('t() fills each {placeholder} once, in one pass, and never reads a value as a pattern', () => {
  assert.equal(t('card.account', 'en', { n: 2 }), STRINGS['card.account'].en.replace('{n}', '2'));
  assert.equal(t('card.account', 'hi', { n: 2 }), STRINGS['card.account'].hi.replace('{n}', '2'));
  assert.ok(t('card.account', 'en', { n: 0 }).includes('0'), 'a zero fills like any other value');
  // a value that looks like a placeholder is not filled a second time
  assert.equal(t('plan.title', 'en', { n: '{bank}', bank: 'SBI', kind: 'savings' }), 'Account {bank}: SBI, savings');
  assert.ok(t('card.account', 'en', { n: '$&' }).includes('$&'), 'a value goes in as written');
  assert.ok(t('card.account', 'en').includes('{n}'), 'a value that was not given stays visible as {n}');
});

test('t() refuses a key the page does not have, including the names every object has', () => {
  for (const key of ['no.such.key', 'constructor', '__proto__']) {
    assert.throws(() => t(key, 'en'), { message: new RegExp(`no page string "${key}"`) }, key);
  }
});

test('has() is true only for the page\'s own keys, never for the names every object has', () => {
  assert.equal(has('app.title'), true);
  for (const key of ['no.such.key', '', 'constructor', '__proto__', 'toString', 'hasOwnProperty']) assert.equal(has(key), false, key);
});

test('startLang() takes the language a link asks for from its query, and only one of the page\'s own two', () => {
  assert.equal(startLang('?lang=hi'), 'hi');
  assert.equal(startLang('?lang=en'), 'en');
  assert.equal(startLang('?a=1&lang=hi'), 'hi');
  assert.equal(startLang('?lang=hi&lang=en'), 'hi', 'the first one counts');
  for (const odd of ['', '?', '?lang=', '?lang=fr', '?lang=HI', '?lang=hi%20', '?lang[]=hi', '?language=hi', '?lang=__proto__', '?lang=hi,en', undefined, null]) {
    assert.equal(startLang(odd), 'en', String(odd));
  }
});

// --- everything the page can be asked to say has a text --------------------------------------------------------------------------

test('every question and option the card shows has its text', () => {
  const fields = [...CASE_FIELDS, ...ACCOUNT_FIELDS];
  need(fields.map((f) => `q.${f.key}`), 'questions');
  need([...new Set(fields.flatMap((f) => f.options))].map((o) => `opt.${o}`), 'options');
  need(fields.filter((f) => f.control === 'select').map((f) => `choose.${f.key}`), 'selects');
  need(ACCOUNT_FIELDS.find((f) => f.key === 'kind').options.map((o) => `kind.${o}`), 'kinds of account in a title');
});

test('every text the picture questions show has its own line', () => {
  need(['flow.start', 'flow.progress', 'flow.another', 'flow.back', 'flow.next'], 'picture questions');
});

test('the question box has its own lines, and the bar has none for a Chat or a letter button, which it no longer has', () => {
  need(['ask.heading', 'ask.label', 'ask.hint', 'ask.send', 'ask.working', 'ask.ai', 'reject.empty'], 'question box');
  assert.deepEqual(['bar.chat', 'bar.letter'].filter((key) => key in STRINGS), [], 'a text for a button the page does not have');
});

// The page has no Chat any more: the questions about the documents are asked in the box under the plan. A sentence that still says "chat" (the privacy page's, on what the browser never keeps)
// would tell a reader about something that is not there.
test('no line of the page, privacy page included, names a Chat, which the page no longer has', () => {
  for (const [key, line] of Object.entries(STRINGS)) {
    assert.doesNotMatch(String(line.en), /\bchat\b/i, `${key} names a Chat in English`);
    assert.doesNotMatch(String(line.hi), /चैट/, `${key} names a Chat in Hindi`);
  }
});

test('the fold that opens the letter box, the box itself and each way a letter can be refused or fail have their own lines', () => {
  need(['letter.heading', 'letter.hint', 'letter.bank', 'letter.label', 'letter.ai', 'letter.hides', 'letter.send', 'letter.working', 'letter.asks', 'letter.says', 'letter.doc',
    'letter.nopassage', 'letter.empty', 'letter.hidden', 'letter.reply', 'letter.reply.hint'], 'letter page');
  need(['opt.sbi', 'opt.hdfc', 'opt.icici', 'flow.back', 'ask.found', 'ask.source', 'hindi.fallback'], 'what the letter page takes from the lines the page already has');
  need(['reject.empty', 'reject.too_long', 'reject.no_bank', 'error.decode_unavailable', 'error.decode_failed'], 'letter refusals and failures');
});

test('every way an amount can be refused has its text', () => {
  const slugs = new Set();
  for (const [low, high] of [['1,5', ''], ['9'.repeat(14), ''], ['10', '5']]) {
    const values = blankValues();
    Object.assign(values.accounts[0], { low, high });
    for (const e of buildDraft(values).errors) slugs.add(e.slug);
  }
  assert.deepEqual([...slugs].sort(), ['number', 'order', 'too_big'], 'card.js has a new kind of amount error, or these amounts no longer reach one');
  need([...slugs].map((s) => `amount.${s}`), 'amount errors');
});

test('every route, document need, condition status, limit basis, note group and source date a result can show has its text', () => {
  need(enumOf('Branch', 'route').map((r) => `route.${r}`), 'routes');
  need(enumOf('ChecklistItem', 'need').map((n) => `need.${n}`), 'document needs');
  need(enumOf('Condition', 'status').map((s) => `status.${s}`), 'condition statuses');
  need(enumOf('Threshold', 'basis').map((b) => `limit.of.${b}`), 'limit bases');
  need(['up', 'above'].flatMap((side) => ['met', 'open'].map((s) => `limit.${side}.${s}`)), 'limit sentences');
  need(Object.keys(NOTE_GROUPS).map((g) => `group.${g}`), 'note groups');
  need(['dated.as_of', 'dated.retrieved'], 'source dates');
});

// --- the Hindi ----------------------------------------------------------------------------------------------------------------

// The author, who reads Hindi, went through every line on 28 Nov 2026, the lines added since for the low-literacy polish on 30 Nov 2026 and the 46 lines written from 1 to 3 Dec 2026
// on 3 Dec 2026, and the last 31 (six of them changed) on 4 Dec 2026, then the three lines of that day's later slices (two cut down, one new; not an independent review). When no line waits, "Listen" may read its Hindi (the page shows no notice about its Hindi either way: the user, 4 Dec 2026). A Hindi line added or changed without that review goes on the UNREVIEWED list, which
// keeps the flag false ("Listen" then stays silent in Hindi) until the author has seen the line and the list is emptied.
// The gathering list and the stamps on the sources (static/sources.js) keep their own tables and their own lists of lines that wait; the flag is the page's, so it waits for all three.
// The rule engine's own Hindi (engine/texts.json) has no such list, so a line of it that waits is named here. The author read the 13 written on 2 Dec 2026 (the will routes and the route for a
// surviving holder of a joint account) on 4 Dec 2026. One line has waited since: the note on what the branch gives (written on 4 Dec 2026). A line of it shows on the plan page, so the flag waits for it too.
const ENGINE_WAITING = ['note.at_the_counter'];
test('the Hindi is marked as reviewed exactly when no line waits for the author, and every line that waits is in the table', () => {
  assert.ok(Array.isArray(UNREVIEWED), 'strings.js has no UNREVIEWED list');
  need(UNREVIEWED, 'lines waiting for review');
  assert.equal(new Set(UNREVIEWED).size, UNREVIEWED.length, 'a line is listed twice');
  assert.ok(Array.isArray(GATHER_UNREVIEWED), 'the gathering list has no UNREVIEWED list');
  assert.ok(Array.isArray(SOURCES_UNREVIEWED), 'the stamps on the sources have no UNREVIEWED list');
  const engine = json('engine/texts.json');
  for (const key of ENGINE_WAITING) assert.equal(typeof engine[key]?.hi, 'string', `engine/texts.json has no Hindi line "${key}"`);
  assert.equal(new Set(ENGINE_WAITING).size, ENGINE_WAITING.length, 'an engine line is listed twice');
  const waiting = UNREVIEWED.length + GATHER_UNREVIEWED.length + SOURCES_UNREVIEWED.length + ENGINE_WAITING.length;
  assert.equal(HINDI_REVIEWED, waiting === 0, 'HINDI_REVIEWED must be false while a line waits for review (here, in the gathering list, in the stamps on the sources or in ENGINE_WAITING), and true when none does');
});

// The author reviewed the 46 lines written from 1 to 3 Dec 2026 on 3 Dec 2026 (33 here, 3 in the gathering list, 10 in the stamps on the sources) and changed four. The 31 lines written on 3 Dec 2026 after
// that review (the limit sentences, the first screen, the privacy page's sentence on Listen, the lines on what the tab keeps, the lead-in; 15 here, one in the stamps, two in the copilot, 13 of the engine's)
// were reviewed on 4 Dec 2026, and six of them changed. A Hindi line added or changed later goes on its list and into this test, and the flag stays false until the author has seen it.
// Three lines waited later on 4 Dec 2026: the fold's title and the last question, each cut down from a line the author had read (by deleting words and adding none) when the page stopped saying what it
// does not cover, and the count of documents ready ("{n} of {total} documents ready"), new. The author read all three that day and said they are fine (not an independent review).
// One line is new since, and waits: the title of the card once it is folded under a plan, "Your answers (change)".
// Three more wait since 4 Dec 2026, because the name in them changed: the page's title in Hindi, the way back from the privacy page and the privacy page's first paragraph now say HaqDaar, in Latin
// letters. The author has read the rest of those lines.
// Two more wait since 5 Dec 2026: the words "lakh" and "crore", which the page puts after an amount it says back under the boxes (static/card.js, echoRupees). Each is a word the author has
// read in the engine's longer lines.
// One more waits since 5 Dec 2026: Help's count of the steps, which says "three" where it said "four" (the question box is under the plan and is no step): one word changed in a line the author had read.
// And one more: the privacy page's sentence on what the site keeps, where "to chat" became "to ask a question" ("चैट करने" became "सवाल पूछने"), as the page has no Chat: one phrase changed in a line the author had read.
// Four more wait since 5 Dec 2026, because the bar changed: its label (it named "Start again" and Help; it names Help and the steps) and the word under each step's circle (सवाल, जाँच, योजना: Questions, Check, Plan).
// Each is made of words the author has read, in a combination that is new to the page.
// Three more wait since 5 Dec 2026, because the amount's question changed: the two answers about a bank's limit ("{limit} से कम" and "{limit} से अधिक": Less than and More than, the limit put in as "₹15 लाख") and the heading
// over the two boxes ("मुझे सही रकम पता है।": I know the exact amount, the author's own wording of 5 Dec 2026). "अधिक" is the word of the author's own "अधिक से अधिक"; the rest are words and phrases the author has read, in combinations that are new.
test("the lines of the page that wait for the author's review are the title of the folded card, the three lines that hold the project's name, the two words an amount is said back in, Help's count of the steps, the privacy page's sentence on what the site keeps, and the bar's label and the three words under the steps' circles, and the three lines of the amount's question", () => {
  assert.deepEqual([...UNREVIEWED], ['card.answers', 'app.title', 'privacy.home', 'privacy.what.body', 'amount.lakh', 'amount.crore', 'help.steps', 'privacy.keeps.nothing', 'bar.label', 'steps.intake', 'steps.card', 'steps.result', 'amount.less', 'amount.more', 'amount.know']);
  need(['amount.lakh', 'amount.crore'], 'the units an amount is said back in');
  need(['amount.less', 'amount.more', 'amount.know'], "the answers about a bank's limit and the heading over the two boxes");
});

// The lead-in of an account that waits on an answer (render.js) puts that answer as the card asks it, so each answer it can name has its question, in both languages.
test("each answer the lead-in can name has the card's question for it", () => {
  need(OPEN_ORDER.map((fact) => `q.${fact}`), 'questions the lead-in asks');
});

// The tick-box before the page sends what a reader wrote to the AI service (static/consent.js): its words agree with the notices above it, and what it says when it is not ticked
// says that nothing was sent. The lines say nothing about the reader's sex: Hindi has a verb that changes with it ("समझता"/"समझती"), and neither is used.
test('the tick-box before text goes to the AI service has its words in both languages, and they say what is agreed to and that nothing was sent', () => {
  need(['consent.label', 'consent.needed'], 'the tick-box');
  assert.match(t('consent.label', 'en'), /third-party AI service/);
  assert.match(t('consent.label', 'hi'), /बाहरी AI सेवा/);
  assert.match(t('consent.needed', 'en'), /nothing is sent/i);
  assert.match(t('consent.needed', 'hi'), /टिक/);
  assert.doesNotMatch(t('consent.label', 'hi') + t('consent.needed', 'hi'), /ता हूँ|ती हूँ|ता हूं|ती हूं/, 'no verb that changes with the reader\'s sex');
});

test('each language is named in its own script, outside the table of page text', () => {
  assert.deepEqual(Object.keys(LANG_NAMES), LANGS);
  assert.equal(LANG_NAMES.en, 'English');
  assert.match(LANG_NAMES.hi, DEVANAGARI);
});

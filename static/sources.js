// The daily check of the sources, on the page. GET /api/checks (app/readcheck.py) says when each source file was last read again by Olostep (the SBI and HDFC files) or checked by hand
// (the ICICI files and the RBI page). Each source line of a plan then carries a stamp ("Checked 3 Dec 2026: still in the bank's file"), and a closed list at the end of the plan names each
// source with the day of its last check; each passage an answer quotes carries the same stamp, the first screen lists every source the same way, and an account whose words were not all found again says so at its top. Nothing here decides what a plan or an answer says: a stamp says only whether the words the plan quotes were found again, a check that found nothing says
// nothing, and a reply the page cannot read is no stamp. The page loads this file, with its style sheet, only when the server says it has checks (app.js), so a first visit is no heavier for it.
import { get } from './api.js';
import { h } from './dom.js';
import { fmtDate } from './view.js';

// The project owner reviewed the Hindi of these lines on 3 Dec 2026 (not an independent review). A line added or changed without that review goes in this list, like the page's own lines in
// strings.js (web_tests/strings.test.mjs keeps the page's notice that Hindi is unreviewed up until this list and the others, and the rule engine's lines named there, are empty).
// checks.warn was written on 3 Dec 2026, after that review.
export const UNREVIEWED = ['checks.warn'];

export const LINES = {
  'checks.title': { en: 'How these sources are checked', hi: 'इन स्रोतों की जाँच कैसे होती है' },
  'checks.intro': {
    en: 'Olostep, a service that reads web files, reads the SBI and HDFC files again. It looks for the words quoted here. The ICICI files and the RBI page are checked by hand.',
    hi: 'Olostep वेब की फ़ाइलें पढ़ने वाली एक सेवा है। वह SBI और HDFC की फ़ाइलें फिर से पढ़ती है। वह यहाँ उद्धृत शब्द ढूँढती है। ICICI की फ़ाइलें और RBI का पेज हाथ से जाँचे जाते हैं।',
  },
  'checks.live': { en: 'Read again by Olostep on {date}.', hi: '{date} को Olostep ने फिर से पढ़ा।' },
  'checks.hand': { en: 'Checked by hand on {date}.', hi: '{date} को हाथ से जाँचा गया।' },
  'checks.none': { en: 'No recent check on record.', hi: 'हाल की कोई जाँच दर्ज नहीं है।' },
  'checks.limit': {
    en: 'A check shows the quoted words were in the file that day. It does not show that nothing else changed.',
    hi: 'जाँच बस इतना दिखाती है कि उस दिन ये शब्द फ़ाइल में थे। इससे यह नहीं पता चलता कि और कुछ नहीं बदला।',
  },
  // The top of an account whose words were not all found again (mark() below puts it there): the stamps at the foot of its plan are the last thing a reader reaches.
  'checks.warn': {
    en: "Checked {date}: some of the words this plan quotes were not found in the bank's file. This plan may be out of date. Before you go, ask the branch what applies now.",
    hi: '{date} को जाँचा गया: इस योजना में उद्धृत कुछ शब्द बैंक की फ़ाइल में नहीं मिले। यह योजना पुरानी हो सकती है। जाने से पहले शाखा से पूछें कि अब क्या लागू है।',
  },
  'stamp.found': { en: "Checked {date}: still in the bank's file.", hi: '{date} को जाँचा गया: ये शब्द अब भी बैंक की फ़ाइल में हैं।' },
  'stamp.missing': {
    en: "Checked {date}: not found in the bank's file. It may have changed. Ask the branch what applies now.",
    hi: '{date} को जाँचा गया: ये शब्द बैंक की फ़ाइल में नहीं मिले। फ़ाइल बदल गई हो सकती है। शाखा से पूछें कि अब क्या लागू है।',
  },
  'stamp.hand.copy': { en: "Checked by hand {date}: same words as the bank's file.", hi: '{date} को हाथ से जाँचा गया: शब्द बैंक की फ़ाइल जैसे ही हैं।' },
  'stamp.hand.page': { en: 'Checked by hand {date}: the page shows the same date and version.', hi: '{date} को हाथ से जाँचा गया: पेज पर वही तारीख़ और वर्ज़न है।' },
};

// A line in the language asked for (any language but "hi" reads as English); {date} is filled in one pass, so a day that looks like a slot is left as it is, and a day not given stays visible.
export function say(key, lang, vars = {}) {
  if (!Object.hasOwn(LINES, key)) throw new Error(`no line "${key}"`);
  return LINES[key][lang === 'hi' ? 'hi' : 'en'].replace(/\{(\w+)\}/g, (m, k) => (Object.hasOwn(vars, k) ? String(vars[k]) : m));
}

// What the server sends is read as data and trusted for nothing: a day is a real calendar day (fmtDate gives back what it cannot read), a list is a list of text, a name is the object's own.
const dayOf = (iso) => (typeof iso === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(iso) && fmtDate(iso, 'en') !== iso ? iso : null);
const own = (o, k) => (o !== null && typeof o === 'object' && Object.hasOwn(o, k) ? o[k] : undefined);
const texts = (x) => Array.isArray(x) && x.every((s) => typeof s === 'string');
const readAgain = (checks, source) => { const e = own(own(checks, 'live'), source); return e && typeof e === 'object' && dayOf(e.date) && texts(e.bad) && texts(e.unread) ? e : null; };
const byHand = (checks, source) => { const e = own(own(checks, 'hand'), source); return e && typeof e === 'object' && dayOf(e.date) && (e.how === 'copy' || e.how === 'page') ? e : null; };

// The stamp for one source line, as {key, date} for say(), or null: a file read again says whether this passage was found (one the reader could not judge says nothing), a file checked by hand says how.
export function stampFor(checks, source, passage) {
  const read = readAgain(checks, source);
  if (read) return read.unread.includes(passage) ? null : { key: read.bad.includes(passage) ? 'stamp.missing' : 'stamp.found', date: read.date };
  const hand = byHand(checks, source);
  return hand ? { key: `stamp.hand.${hand.how}`, date: hand.date } : null;
}

// The day an account's words were last not found again: the latest day of the checks that lost any of the passages it rests on (`items` are {source, passage}), or null when none was lost. A passage the
// reader could not judge, a file checked by hand and a file with no check on record are not lost.
export const lostDay = (checks, items) => items.map(({ source, passage }) => stampFor(checks, source, passage))
  .filter((stamp) => stamp?.key === 'stamp.missing').map((stamp) => stamp.date).sort().pop() ?? null;

// The line for one source in the closed list: read again (with the day), checked by hand (with the day), or no check on record.
export function rowFor(checks, source) {
  const read = readAgain(checks, source);
  if (read) return { key: 'checks.live', date: read.date };
  const hand = byHand(checks, source);
  return hand ? { key: 'checks.hand', date: hand.date } : { key: 'checks.none', date: null };
}

// The one ask of the server and the one style sheet, however often a plan is drawn. A failed ask is forgotten, so the next drawing asks again; the page's plan stands without stamps meanwhile.
let asked = null, styled = null;
const ask = () => (asked ??= get(fetch, '/api/checks', 8000).then((res) => { if (!res.ok) asked = null; return res.ok ? res.data : null; }));
const sheet = () => (styled ??= new Promise((done) => document.head.append(h('link', { rel: 'stylesheet', href: '/static/sources.css', onload: done, onerror: done }))));

// The sources the server names (`titles`, every source it has, in its order) as [source, title] pairs: a title is text, a name is the object's own, and anything else is left out.
export const namedSources = (checks) => {
  const titles = own(checks, 'titles');
  return titles !== null && typeof titles === 'object' && !Array.isArray(titles)
    ? Object.entries(titles).filter(([, title]) => typeof title === 'string' && title.trim() !== '') : [];
};

// The closed list of sources: `named` is [source, title] pairs, each line with the day of its file's last check (or that there is none on record).
const closedList = (checks, named, lang) => h('details', { class: 'checks' },
  h('summary', null, say('checks.title', lang)),
  h('p', null, say('checks.intro', lang)),
  h('ul', null, named.map(([source, title]) => {
    const row = rowFor(checks, source);
    return h('li', null, h('span', { lang: 'en' }, title), ': ', say(row.key, lang, row.date ? { date: fmtDate(row.date, lang) } : {}));
  })),
  h('p', null, say('checks.limit', lang)));

// The stamp for one element that names its file and passage (data-source, data-passage), as its last child: nothing when the checks say nothing about it.
const stampOn = (el, checks, lang) => {
  const stamp = stampFor(checks, el.dataset.source, el.dataset.passage);
  if (stamp) el.append(h('span', { class: 'stamp', 'data-state': stamp.key.split('.')[1] }, say(stamp.key, lang, { date: fmtDate(stamp.date, lang) })));
};

// Puts a stamp under each source line (render.js gives the line the file and the passage it is for) of the plan `root`, and ends the plan with the closed list of sources. Nothing is put in
// until the style sheet is in, so a stamp is never seen bare; everything is set as text, never as markup. A plan drawn again, for a new language, is a new element and is marked afresh.
export async function mark(root, lang) {
  const [checks] = await Promise.all([ask(), sheet()]);
  if (!checks) return;
  const titles = new Map(); // each source once, in the order the plan lists them, with the title its first line shows
  for (const li of root.querySelectorAll('li[data-passage]')) {
    stampOn(li, checks, lang);
    const { source } = li.dataset;
    if (!titles.has(source)) titles.set(source, li.querySelector('.src-title')?.textContent ?? source);
  }
  for (const plan of root.querySelectorAll('section[aria-labelledby^="plan-"]')) { // an account that lost words says so first, under its title and its Listen button
    const day = lostDay(checks, [...plan.querySelectorAll('li[data-passage]')].map((li) => li.dataset));
    if (day) (plan.querySelector(':scope > .listen') ?? plan.querySelector(':scope > h3'))?.after(h('p', { class: 'notice checks-warn' }, say('checks.warn', lang, { date: fmtDate(day, lang) })));
  }
  if (titles.size === 0) return;
  root.append(closedList(checks, [...titles], lang));
}

// The same list for every source the server names, for the first screen's "What this covers and how it works" (app.js asks when it is pressed open): a plan's list names only the files that plan rests on.
// Put at the end of `host` once; a page drawn again meanwhile (another language) has dropped `host`, so nothing is put into a page nobody sees. Without names, or without checks, nothing is put in.
export async function standing(host, langNow) {
  const [checks] = await Promise.all([ask(), sheet()]);
  const named = namedSources(checks);
  if (!host.isConnected || named.length === 0 || host.querySelector(':scope > details.checks')) return;
  host.append(closedList(checks, named, langNow()));
}

// The same stamp under each passage an answer quotes (static/answer.js names the file and the passage on the caption), wherever one stands under `root`: the question box, the chat, the letter page.
// The page can be drawn again while the checks come (another language, the next answer), so the passages and the language are taken when the checks are in, not when this was asked for, and a
// caption that has its stamp is left as it is.
export async function stamp(root, langNow) {
  const [checks] = await Promise.all([ask(), sheet()]);
  if (!checks) return;
  for (const caption of root.querySelectorAll('figcaption[data-passage]')) if (!caption.querySelector(':scope > .stamp')) stampOn(caption, checks, langNow());
}

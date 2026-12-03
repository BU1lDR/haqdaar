// The Letter view as the page draws it: a bank's letter read for what it asks the family for (what is kept is letter.js). The reader chooses the bank, writes or pastes the part of the letter
// that asks for something, and presses "Read the letter". Under the form the page lists each thing the letter asks for in the letter's own words, the document it is, and what the bank's own
// papers and the RBI say on it in their own words (or that they do not mention it), then a draft reply to copy. The page loads this file, with its style sheet, only when the reader presses
// "Letter" (app.js), as it does for the chat. Nothing is sent from here.
import { passage, renderAnswer } from './answer.js';
import { ACCOUNT_FIELDS } from './card.js';
import { consentBox } from './consent.js';
import { h } from './dom.js';
import { icon } from './icons.js';
import { MAX_LETTER } from './letter.js';
import { t } from './strings.js';
import { pick } from './view.js';

export { answered, sending, start } from './letter.js';

// The style sheet comes with the file; the page is not drawn until it is in (styled), so it is never seen bare. One that fails to come leaves the page plain, and it works.
export const styled = new Promise((done) => document.head.append(h('link', { rel: 'stylesheet', href: '/static/letter.css', onload: done, onerror: done })));

// The banks the card knows are the banks a letter can be read for.
const BANKS = ACCOUNT_FIELDS.find((f) => f.key === 'bank').options;
const DEVANAGARI = /[\u0900-\u097f]/;

// ctx: {lang, docInfo}. One thing the letter asks for. The words are the reader's own, quoted back, in whatever language they are in: marked, so a screen reader says them right. The document is named
// by the contract's own name for it in the language of the page (the key as English words if the page was not given the name); the passages are the server's, English, in the documents' own words.
// What the bank's papers do not mention is said so, and never taken to mean that the letter is wrong.
const request = (r, { lang, docInfo }) => {
  const say = (key) => t(key, lang);
  const label = r.doc && pick(docInfo[r.doc]?.label ?? { en: r.doc.replaceAll('_', ' ') }, lang);
  return h('li', null,
    h('p', { class: 'says' }, say('letter.says'), ' ', h('q', { lang: DEVANAGARI.test(r.quote) ? 'hi' : 'en' }, r.quote)),
    label && h('p', { class: 'doc' }, icon(r.doc),
      h('span', { class: 'doc-text' }, say('letter.doc'), ' ', h('strong', { lang: label.lang === lang ? null : label.lang }, label.text))),
    r.passages.length > 0 ? r.passages.map((p) => passage(p, lang)) : h('p', { class: 'nopassage' }, say('letter.nopassage')));
};

// What the server read out of the letter: how many long numbers it hid first (only if it hid any), then each thing asked for and a draft reply to copy (English, in a box that cannot be changed),
// or the plain statement that the letter asks for nothing. The notice that some text is only in English is on a Hindi page once: the passages and the draft are English.
const result = ({ requests, hidden, reply }, ctx) => {
  const say = (key, vars) => t(key, ctx.lang, vars);
  const draft = h('textarea', { id: 'letter-reply', readonly: true, rows: 10, lang: 'en', 'aria-labelledby': 'letter-reply-h', 'aria-describedby': 'letter-reply-hint' });
  draft.value = reply;
  return h('section', { id: 'letter-result', 'aria-labelledby': 'letter-result-h' },
    h('h3', { id: 'letter-result-h', tabindex: -1 }, say('letter.asks')),
    hidden > 0 && h('p', { id: 'letter-hidden', class: 'hint' }, say('letter.hidden', { n: hidden })),
    requests.length === 0
      ? h('p', null, say('letter.empty'))
      : [ctx.lang === 'hi' && h('p', { class: 'notice' }, say('hindi.fallback')),
        h('ol', { id: 'letter-requests', role: 'list' }, requests.map((r) => request(r, ctx))),
        h('h3', { id: 'letter-reply-h' }, say('letter.reply')),
        h('p', { id: 'letter-reply-hint', class: 'hint' }, say('letter.reply.hint')),
        draft]);
};

// root: where to look, the page, or the letter page still being built. Brings what is drawn up to what the letter holds, in place, so the box and the reader's place in it are not drawn again:
// the line that says it is reading, the button (marked busy, not disabled, so it keeps the focus the press gave it), the banks and the box (not to be changed while the letter is read), the message
// (a refusal or a failure, under the form) and the reading. A new reading is drawn in the language of the page as it is now. Does nothing when the page is not there: the reader went back.
export function patch(letter, ctx, root = document) {
  const $ = (id) => root.querySelector(`#${id}`);
  if (!$('letter-status')) return;
  $('letter-status').textContent = letter.reading ? t('letter.working', ctx.lang) : '';
  if (letter.reading) $('letter-send').setAttribute('aria-disabled', 'true');
  else $('letter-send').removeAttribute('aria-disabled');
  $('letter-bank').disabled = letter.reading;
  const box = $('letter-input');
  box.readOnly = letter.reading;
  if (box.value !== letter.draft) box.value = letter.draft;
  $('letter-error-slot').replaceChildren(...(letter.error ? [renderAnswer(letter.error, ctx.lang, 'letter-error', MAX_LETTER)] : []));
  $('letter-result-slot').replaceChildren(...(letter.result ? [result(letter.result, ctx)] : []));
}

// docInfo: the contract's names for the documents (the page has them from /api/doc-info). send and back are the page's: what the two buttons do.
export function view(letter, { lang, docInfo, send, back }) {
  const say = (key) => t(key, lang);
  const el = h('section', { id: 'letter', 'aria-labelledby': 'letter-h' },
    h('h2', { id: 'letter-h', class: 'step', tabindex: -1 }, icon('nav.letter'), say('letter.heading')),
    h('p', { id: 'letter-hint', class: 'hint' }, say('letter.hint')),
    h('fieldset', { id: 'letter-bank', onchange: (e) => { letter.bank = e.target.value; } },
      h('legend', null, say('letter.bank')),
      h('div', { class: 'opts' }, BANKS.map((bank) => h('label', { class: 'opt' },
        h('input', { type: 'radio', name: 'letter-bank', id: `letter-bank-${bank}`, value: bank, checked: letter.bank === bank }),
        say(`opt.${bank}`))))),
    h('label', { for: 'letter-input' }, say('letter.label')),
    h('textarea', { id: 'letter-input', rows: 8, autocomplete: 'off', spellcheck: 'false', 'aria-describedby': 'letter-hint letter-ai letter-hides', oninput: (e) => { letter.draft = e.target.value; } }),
    h('p', { id: 'letter-ai', class: 'hint' }, say('letter.ai')),
    h('p', { id: 'letter-hides', class: 'hint' }, say('letter.hides')),
    consentBox(lang, 'letter', 'letter-ai'),
    h('div', { class: 'actions' },
      h('button', { type: 'button', id: 'letter-send', class: 'primary', onclick: send }, say('letter.send')),
      h('button', { type: 'button', id: 'letter-back', onclick: back }, say('flow.back'))),
    h('p', { id: 'letter-status', role: 'status', class: 'working' }), // on the page empty from the start, which is what lets a screen reader announce it
    h('div', { id: 'letter-error-slot' }),
    h('div', { id: 'letter-result-slot' }));
  patch(letter, { lang, docInfo }, el);
  return el;
}

// What "Listen" reads on the letter page: its own fixed words, never a letter, a reading or what is written.
export const lines = (lang) => ['letter.heading', 'letter.hint', 'letter.bank', 'letter.label', 'letter.ai', 'letter.hides', 'consent.label'].map((key) => t(key, lang));

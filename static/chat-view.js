// The Chat view as the page draws it: the questions asked, each with its answer under it, one below the other, and the box for the next question (what is kept is chat.js).
// It is the same question as "Ask about the documents" on the page, answered by the same /api/ask. The page loads this file, with its style sheet, only when the reader presses
// "Chat" (app.js), as it does for the picture questions. Nothing is sent from here.
import { renderAnswer } from './answer.js';
import { consentBox } from './consent.js';
import { h } from './dom.js';
import { icon } from './icons.js';
import { t } from './strings.js';

export { answered, heard, sending, start } from './chat.js';

// The style sheet comes with the file; the chat is not drawn until it is in (styled), so it is never seen bare. One that fails to come leaves the chat plain, and it works.
export const styled = new Promise((done) => document.head.append(h('link', { rel: 'stylesheet', href: '/static/chat.css', onload: done, onerror: done })));

// A question as it was asked, under the page's own label for it (in a <q>: it is the reader's own words, in whatever language), then its answer. The answers are numbered in the
// order asked (chat-a-1, chat-a-2, ...), and the heading of one is where the reader is taken when it comes.
const turn = ({ question, res }, i, lang) => h('div', { class: 'turn' },
  h('p', { class: 'you' }, h('span', { class: 'who' }, t('ask.label', lang)), ' ', h('q', null, question)),
  renderAnswer(res, lang, `chat-a-${i + 1}`));

// root: where to look, the page, or the chat still being built. Brings what is drawn up to what the chat holds, in place, so the box and the reader's place in it are not drawn again:
// the turns not drawn yet, the message (a failure or a refusal, under the log), the line that says it is looking, the button (marked busy, not disabled, so it keeps the focus the press gave it)
// and the box (not to be changed while the question is looked up, and emptied once it is answered). Does nothing when the chat is not on the page: the reader went back.
export function patch(chat, lang, root = document) {
  const $ = (id) => root.querySelector(`#${id}`);
  const log = $('chat-log');
  if (!log) return;
  for (let i = log.children.length; i < chat.log.length; i++) log.append(turn(chat.log[i], i, lang));
  $('chat-error-slot').replaceChildren(...(chat.error ? [renderAnswer(chat.error, lang, 'chat-error')] : []));
  $('chat-status').textContent = chat.asking ? t('ask.working', lang) : '';
  if (chat.asking) $('chat-send').setAttribute('aria-disabled', 'true');
  else $('chat-send').removeAttribute('aria-disabled');
  const box = $('chat-input');
  box.readOnly = chat.asking;
  if (box.value !== chat.draft) box.value = chat.draft;
}

// send, back and heard are the page's: what the two buttons do, and what the voice control (voice: the server has one) heard.
export function view(chat, { lang, voice, send, back, heard }) {
  const say = (key) => t(key, lang);
  const el = h('section', { id: 'chat', 'aria-labelledby': 'chat-h' },
    h('h2', { id: 'chat-h', class: 'step', tabindex: -1 }, icon('nav.chat'), say('ask.heading')),
    h('div', { id: 'chat-log' }),
    h('div', { id: 'chat-error-slot' }),
    h('label', { for: 'chat-input' }, say('ask.label')),
    h('p', { id: 'chat-hint', class: 'hint' }, say('ask.hint')),
    h('textarea', { id: 'chat-input', rows: 3, autocomplete: 'off', spellcheck: 'false', 'aria-describedby': 'chat-hint chat-ai', oninput: (e) => { chat.draft = e.target.value; } }),
    h('p', { id: 'chat-ai', class: 'hint' }, say('ask.ai')),
    consentBox(lang, 'chat', 'chat-ai'),
    voice && h('voice-input', { lang, 'onvoice-transcript': heard }),
    h('div', { class: 'actions' },
      h('button', { type: 'button', id: 'chat-send', class: 'primary', onclick: send }, say('ask.send')),
      h('button', { type: 'button', id: 'chat-back', onclick: back }, say('flow.back'))),
    h('p', { id: 'chat-status', role: 'status', class: 'working' })); // on the page empty from the start, which is what lets a screen reader announce it
  patch(chat, lang, el);
  return el;
}

// What "Listen" reads in the chat: its own fixed words, never a question, an answer or what is written.
export const lines = (lang) => ['ask.heading', 'ask.label', 'ask.hint', 'ask.ai', 'consent.label'].map((key) => t(key, lang));

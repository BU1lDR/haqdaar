// The picture questions as the page draws them: the details card's questions one to a screen (the screens and their order are flow.js), each with a picture, the question in its
// own words, and an answer to press for each choice, "Not sure" last. An answer is recorded where the card holds it and the page goes on; after the last question the answers are
// the card, for the reader to check before any plan. Nothing is sent from here. The page loads this file only when the reader asks for the questions (app.js).
import { LIMITS, blankValues, buildDraft, echoRupees, inWords, sides } from './card.js';
import { h } from './dom.js';
import { answer, screens } from './flow.js';
import { ART_OF, ahead, art, picture } from './pictures.js';
import { t } from './strings.js';
import { ASK_THE_BRANCH } from './view.js';

export { revive } from './flow.js'; // the questions as the tab kept them, cleaned (app.js, keep.js)

// The style sheet of the questions comes with the file; a question is not drawn until it is in (styled), so none is seen bare. One that fails to come leaves them plain, and they work.
export const styled = new Promise((done) => document.head.append(h('link', { rel: 'stylesheet', href: '/static/flow.css', onload: done, onerror: done })));

// What the questions hold: values (the card's answers so far), at (the id of the question on the screen), answered (the ids the reader has answered, "Not sure" included: only an
// answered question marks an answer as the one given), and typed (what is in the two boxes of the amount, so that drawing the page again does not lose it).
export const start = () => ({ values: blankValues(), at: '/accounts/0/bank', answered: {}, typed: null });
// Puts the questions on the question with this id, or on the last one if the answers as they stand no longer have it (the browser's Back and Forward bring the reader to a question by its id).
export function to(flow, id) {
  const list = screens(flow.values);
  flow.at = list.some((s) => s.id === id) ? id : list[list.length - 1].id;
  flow.typed = null;
}

const here = (flow) => {
  const list = screens(flow.values);
  const i = list.findIndex((s) => s.id === flow.at);
  return { list, i, screen: list[i] };
};
const askKey = (s) => (s.kind === 'balance' ? 'card.balance' : s.kind === 'another' ? 'flow.another' : `q.${s.field.key}`);
// A question the family can only settle with the bank (the plan says the same of its open answers): the screen says where to ask.
const asksBranch = (s) => s.kind === 'field' && ASK_THE_BRANCH.includes(s.field.key);
// What the card holds for this question now (for "another account": whether there is one).
const held = (flow, s) => (s.kind === 'another' ? flow.values.accounts.length > s.account + 1
  : (s.account === undefined ? flow.values : flow.values.accounts[s.account])[s.field.key]);
const isList = (s) => s.kind === 'field' && s.field.control === 'check';
// The limit of the bank this account is at (card.js: LIMITS), for the amount; nothing where the bank is not known.
const limitOf = (flow, s) => (s.kind === 'balance' ? LIMITS[flow.values.accounts[s.account].bank] : undefined);
// The answers to press, as [name, what the screen takes]; "Not sure" is not among them (a list of ticks has none). On the amount they are "less" and "more", each with the figures it puts in the two boxes,
// where the limit of the bank is known.
const choices = (s, limit) => (s.kind === 'another' ? [['yes', true], ['no', false]]
  : s.kind === 'balance' ? (limit ? Object.entries(sides(limit)) : []) : s.field.options.filter((o) => o !== 'unknown').map((o) => [o, o]));
const hasUnsure = (s) => s.kind === 'balance' || (s.kind === 'field' && !isList(s));
// The words of an answer, and so its picture: the amount's own ("amount.less", "amount.more") or the card's ("opt.sbi", "opt.unknown").
const answerKey = (name) => (name === 'less' || name === 'more' ? `amount.${name}` : `opt.${name === 'unsure' ? 'unknown' : name}`);

// Whether an answer is marked as the one given: null (no mark) while the question is not answered, and always a mark on a list to tick.
function pressed(flow, s, name) {
  if (isList(s)) return String(held(flow, s).includes(name));
  if (!flow.answered[s.id]) return null;
  if (s.kind === 'balance') {
    const {low, high} = flow.values.accounts[s.account];
    const given = name === 'unsure' ? {low: '', high: ''} : sides(limitOf(flow, s))[name];
    return String(low === given.low && high === given.high);
  }
  const now = held(flow, s);
  if (s.kind === 'another') return String(now === (name === 'yes'));
  return String(name === 'unsure' ? now === '' || now === 'unknown' : now === name);
}

// Gives the answer, then goes on to the question after this one in the list as the answers now stand, or ends the questions after the last.
function forward(flow, s, value, { moved, finished }) {
  flow.values = answer(flow.values, s, value);
  flow.answered[s.id] = true;
  flow.typed = null;
  const { list, i } = here(flow);
  if (list[i + 1]) {
    flow.at = list[i + 1].id;
    moved();
  } else finished(flow.values);
}

export function view(flow, { lang, moved, finished, back }) {
  const say = (key, vars) => t(key, lang, vars);
  const { list, i, screen: s } = here(flow);
  const go = (value) => forward(flow, s, value, { moved, finished });

  const limit = limitOf(flow, s);
  const pick = (name, press) => {
    const key = answerKey(name);
    return h('button', { type: 'button', id: name === 'unsure' ? 'flow-unsure' : `flow-opt-${name}`, 'aria-pressed': pressed(flow, s, name), onclick: press }, picture(key), h('span', null, say(key, { limit: limit && inWords(limit, say) })));
  };
  // A list is ticked and unticked where it stands, so that the reader keeps their place; the ticks are kept in the card's order of options.
  const tick = (name) => (e) => {
    const ticked = new Set(held(flow, s));
    if (!ticked.delete(name)) ticked.add(name);
    flow.values = answer(flow.values, s, s.field.options.filter((o) => ticked.has(o)));
    e.currentTarget.setAttribute('aria-pressed', String(ticked.has(name)));
  };

  // The exact amount: a group of its own under the answers, with the card's own two boxes, left as typed. One that the card would not send is said in the card's own words, and the reader stays on the box that is wrong.
  const typedNow = () => ({ low: document.getElementById(`${s.id}/low`).value, high: document.getElementById(`${s.id}/high`).value });
  const next = () => {
    if (!isList(s)) {
      const typed = typedNow();
      const wrong = buildDraft(answer(flow.values, s, typed)).errors?.find((e) => e.pointer.startsWith(`${s.id}/`));
      if (wrong) {
        document.getElementById('flow-error').textContent = say(`amount.${wrong.slug}`);
        return document.getElementById(wrong.pointer).focus();
      }
      return go(typed);
    }
    return go(held(flow, s));
  };
  const amount = () => {
    const a = flow.values.accounts[s.account];
    const typed = flow.typed ?? { low: a.low, high: a.high };
    const box = (end, key) => {
      const echo = h('p', { id: `${s.id}/${end}/echo`, class: 'hint echo' }, echoRupees(typed[end], say)); // the amount said back, as it is typed
      return h('div', null,
        h('label', { for: `${s.id}/${end}` }, say(key)),
        h('input', { type: 'text', inputmode: 'numeric', autocomplete: 'off', id: `${s.id}/${end}`, value: typed[end], 'aria-describedby': `flow-hint ${s.id}/${end}/echo flow-error`,
          oninput: (e) => { flow.typed = typedNow(); echo.textContent = echoRupees(e.target.value, say); }, onkeydown: (e) => { if (e.key === 'Enter') { e.preventDefault(); next(); } } }),
        echo);
    };
    return h('fieldset', { class: 'flow-know' }, h('legend', null, say('amount.know')),
      h('p', { id: 'flow-hint', class: 'hint' }, say('card.balance.hint')),
      h('div', { class: 'pair' }, box('low', 'card.balance.from'), box('high', 'card.balance.to')),
      h('p', { id: 'flow-error', class: 'flow-error', role: 'alert' }));
  };

  // The question's own picture made for the page, where it has one, stands over it in place of its small drawing; while the question is read the next one's is asked for (the card's, after the last).
  const made = art(askKey(s));
  const upcoming = list[i + 1];
  ahead(upcoming ? ART_OF[askKey(upcoming)] : 'docs');

  return h('section', { id: 'flow', 'data-screen': s.id, 'aria-labelledby': 'flow-h' },
    h('div', { class: 'flow-top' },
      h('p', { id: 'flow-progress', class: 'flow-progress' }, say('flow.progress', { n: i + 1, total: list.length })),
      h('button', { type: 'button', id: 'flow-listen', class: 'listen', 'data-listen': 'page', hidden: true })), // Listen: the same reading as the bar's (app.js)
    s.account !== undefined && h('p', { id: 'flow-account', class: 'flow-account' }, say('card.account', { n: s.account + 1 })),
    h('div', { class: made ? 'flow-ask has-art' : 'flow-ask' }, made ?? picture(askKey(s)), h('h2', { id: 'flow-h', tabindex: -1 }, say(askKey(s)))),
    asksBranch(s) && h('p', { id: 'flow-branch', class: 'hint' }, say('open.ask')),
    h('div', { class: 'choices' },
      choices(s, limit).map(([name, value]) => pick(name, isList(s) ? tick(name) : () => go(value))),
      hasUnsure(s) && pick('unsure', () => go(null))),
    s.kind === 'balance' && amount(),
    h('div', { class: 'actions' },
      i > 0 && h('button', { type: 'button', id: 'flow-back', onclick: back }, say('flow.back')),
      (isList(s) || s.kind === 'balance') && h('button', { type: 'button', id: 'flow-next', class: 'primary', onclick: next }, say('flow.next'))));
}

// What Listen reads on this screen, in the order it stands: the account, the question, where to ask, each answer, and on the amount the heading of the exact amount, what helps with it and its two boxes.
// Not how far the reader is.
export function lines(flow, lang) {
  const say = (key, vars) => t(key, lang, vars);
  const { screen: s } = here(flow);
  const limit = limitOf(flow, s);
  return [s.account !== undefined && say('card.account', { n: s.account + 1 }), say(askKey(s)),
    asksBranch(s) && say('open.ask'),
    choices(s, limit).map(([name]) => say(answerKey(name), { limit: limit && inWords(limit, say) })), hasUnsure(s) && say('opt.unknown'),
    s.kind === 'balance' && ['amount.know', 'card.balance.hint', 'card.balance.from', 'card.balance.to'].map((key) => say(key))].flat(2).filter(Boolean);
}

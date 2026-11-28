// The message the page puts where the plan would go: what is wrong and, for answers on the card, a way to each answer to fix. Every word is the
// page's own (strings.js) except one: the engine's reason for a case it does not cover, which is English and is marked so.
import { errorView } from './api.js';
import { MAX_TEXT } from './card.js';
import { h } from './dom.js';
import { t } from './strings.js';

const MISSING = /^\/accounts\/(\d+)\/(bank|kind)$/; // the questions the server can find unanswered; "/accounts" alone means no account at all
const AMOUNT = /^\/accounts\/(\d+)\/balance\/(low|high)$/;
const SIDE = { low: 'from', high: 'to' };

/** problem: a refusal as api.js gives it, or {slug: 'amounts', amounts: [{pointer, slug}]} for amounts the card itself would not send. */
export function renderProblem(problem, lang) {
  const say = (key, vars) => t(key, lang, vars);
  const view = errorView(problem);
  const listed = problem.slug === 'incomplete' || problem.slug === 'amounts'; // these two say what is wrong, then list where

  // An item that leads to its answer. Answers on the card have their JSON pointer as their id; the link is followed by hand so the focus
  // lands on the answer, which a plain link to a field does not do in every browser.
  const lead = (pointer, text) => h('li', null,
    h('a', { href: `#${pointer}`, onclick: (e) => { e.preventDefault(); document.getElementById(pointer)?.focus(); } }, text));
  const account = (m) => say('card.account', { n: Number(m[1]) + 1 });
  const missing = (pointer) => {
    if (pointer === '/accounts') return h('li', null, say('card.missing.accounts'));
    const m = MISSING.exec(pointer);
    return m && lead(pointer, `${account(m)}, ${say(`q.${m[2]}`)}: ${say('card.missing')}`);
  };
  const amount = ({ pointer, slug }) => {
    const m = AMOUNT.exec(pointer);
    return m && lead(pointer, `${account(m)}, ${say('card.balance')}, ${say(`card.balance.${SIDE[m[2]]}`)}: ${say(`amount.${slug}`)}`);
  };
  const items = problem.slug === 'amounts' ? problem.amounts.map(amount) : view.pointers.map(missing);

  return h('section', { id: 'problem', 'aria-labelledby': 'problem-h' },
    h('h2', { id: 'problem-h', tabindex: -1 }, say(listed ? 'error.heading' : view.key)),
    listed && h('p', null, say(view.key)),
    items.some(Boolean) && h('ul', null, items),
    view.reasonKey && h('p', null, say(view.reasonKey, { max: MAX_TEXT })), // why the words were refused: the server's reason, in the page's own words
    view.english && h('p', null, say('error.reason'), ' ', h('span', { lang: 'en' }, view.english)));
}

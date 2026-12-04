// The details card: one form, built from the answers it starts with. A control's name is its JSON pointer (see card.js), so what
// a browser sends for the form is what valuesFromFormData reads back. Quotes are the person's own words behind an answer; one
// goes away as soon as its answer is changed, because the words no longer back what the card says.
import { ACCOUNT_FIELDS, CASE_FIELDS, echoRupees, valuesFromFormData } from './card.js';
import { h } from './dom.js';
import { t } from './strings.js';

const same = (a, b) => a.length === b.length && a.every((v, i) => v === b[i]);
// The controls a quote backs: an amount has two, and a ticked list is one group.
const controlsFor = (p) => (p.endsWith('/balance') ? [`${p}/low`, `${p}/high`] : p.startsWith('/out_of_scope/') ? ['/out_of_scope'] : [p]);

export function cardForm({ values, evidence, lang, onsubmit, oninput, onclear }) {
  const say = (key, vars) => t(key, lang, vars);

  const quotes = (pointer) => Object.entries(evidence)
    .filter(([p]) => p === pointer || p.startsWith(`${pointer}/`))
    .map(([p, quote]) => h('p', { class: 'quote', 'data-pointer': p, 'data-controls': controlsFor(p).join(' ') }, say('card.quote'), ' ', h('q', null, quote)));

  const ask = (f, base, value) => {
    const pointer = `${base}/${f.key}`;
    const cls = ['q', ...Object.entries(f.when ?? {}).map(([k, v]) => `when-${k}-${v}`)].join(' ');
    if (f.control === 'select') {
      return h('div', { class: cls },
        h('label', { for: pointer }, say(`q.${f.key}`)),
        h('select', { id: pointer, name: pointer },
          h('option', { value: '' }, say(`choose.${f.key}`)),
          f.options.map((o) => h('option', { value: o, selected: o === value }, say(`opt.${o}`)))),
        quotes(pointer));
    }
    const radio = f.control === 'radio';
    return h('fieldset', { class: cls, id: pointer, tabindex: -1 },
      h('legend', null, say(`q.${f.key}`)),
      h('div', { class: 'opts' }, f.options.map((o) => h('label', { class: 'opt' },
        h('input', { type: radio ? 'radio' : 'checkbox', name: pointer, id: `${pointer}/${o}`, value: o, checked: radio ? o === value : value.includes(o) }),
        say(`opt.${o}`)))),
      quotes(pointer));
  };

  const amount = (base, account) => {
    const pointer = `${base}/balance`;
    const box = (end, text) => {
      const echo = h('p', { id: `${pointer}/${end}/echo`, class: 'hint echo' }, echoRupees(account[end], say)); // the amount said back, as it is typed
      return h('div', null,
        h('label', { for: `${pointer}/${end}` }, say(text)),
        h('input', { type: 'text', inputmode: 'numeric', autocomplete: 'off', id: `${pointer}/${end}`, name: `${pointer}/${end}`, value: account[end], 'aria-describedby': `${pointer}/hint ${pointer}/${end}/echo`,
          oninput: (e) => { echo.textContent = echoRupees(e.target.value, say); } }),
        echo);
    };
    return h('fieldset', { class: 'q', id: pointer, tabindex: -1 },
      h('legend', null, say('card.balance')),
      h('p', { id: `${pointer}/hint`, class: 'hint' }, say('card.balance.hint')),
      h('div', { class: 'pair' }, box('low', 'card.balance.from'), box('high', 'card.balance.to')),
      quotes(pointer));
  };

  const form = h('form', { id: 'card', novalidate: true, onsubmit, oninput },
    values.accounts.map((a, i) => h('fieldset', { class: 'scope', id: `/accounts/${i}`, tabindex: -1 },
      h('legend', null, say('card.account', { n: i + 1 })),
      ACCOUNT_FIELDS.map((f) => ask(f, `/accounts/${i}`, a[f.key])),
      amount(`/accounts/${i}`, a))),
    h('fieldset', { class: 'scope', id: '/claim', tabindex: -1 },
      h('legend', null, say('card.case')),
      CASE_FIELDS.map((f) => ask(f, '', values[f.key]))),
    h('div', { class: 'actions' },
      h('button', { type: 'submit', class: 'primary', id: 'submit' }, say('card.submit')),
      h('button', { type: 'button', id: 'clear', onclick: onclear }, say('card.reset'))));

  // A question that waits on the accounts (card.js `needs`) goes away while no account could use it, and comes back when one could.
  const waiting = CASE_FIELDS.filter((f) => f.needs).map((f) => [f, form.querySelector(`[id="/${f.key}"]`)]);
  const sync = () => {
    const now = valuesFromFormData(new FormData(form));
    for (const [f, q] of waiting) q.hidden = !f.needs(now);
  };
  sync();

  const was = new FormData(form);
  form.addEventListener('input', () => {
    const now = new FormData(form);
    for (const q of form.querySelectorAll('[data-controls]')) q.hidden = !q.dataset.controls.split(' ').every((n) => same(now.getAll(n), was.getAll(n)));
    sync();
  });
  return form;
}

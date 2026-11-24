// The result as elements. view.js has already decided what is said and in what order; nothing here decides what the engine decided.
import { h } from './dom.js';
import { t } from './strings.js';
import { NOTE_GROUPS, resultView } from './view.js';

export function renderResult(result, lang, docInfo) {
  const say = (key, vars) => t(key, lang, vars);
  const view = resultView(result, lang, docInfo);

  // The limit, with whose figure it is: the bank's own, or only the lowest the RBI allows.
  const limit = (th) => th && h('div', { class: 'limit' },
    h('p', { class: 'limit-label' }, say('threshold.label')),
    h('p', { class: 'limit-amount' }, th.amount),
    h('p', { class: 'limit-basis' }, say(`basis.${th.basis}`)),
    h('p', null, th.text.text));

  // Notes under the heading for their group, in the fixed order; a group with nothing in it is left out.
  const notes = (list, id, heading) => Object.keys(NOTE_GROUPS).map((g) => {
    const these = list.filter((n) => n.group === g);
    return these.length > 0 && [h(heading, { id: `${id}-${g}` }, say(`group.${g}`)),
      h('ul', { 'aria-labelledby': `${id}-${g}` }, these.map((n) => h('li', null, n.text.text)))];
  });

  // A document: our plain name for it, then what the bank's own papers call it and the form it comes on, when it has one.
  const named = (d) => [h('span', { class: 'doc-label' }, d.label.text), ' ',
    h('span', { class: 'doc-name' }, say('doc.name'), ' ', d.name),
    d.form && [' ', h('span', { class: 'doc-form' }, say('doc.form'), ' ', d.form)]];
  // One line of a checklist: a document, or several of which any one will do.
  const line = (it) => h('li', null, it.anyOne
    ? [say('checklist.any_one'), h('ul', null, it.docs.map((d) => h('li', null, named(d))))]
    : named(it.docs[0]));
  // Documents under a title for how sure the need is, in the order view.js gives them; a kind with nothing in it is left out.
  const documents = (groups, id, title = 'h5') => groups.map((g) => [h(title, { id: `${id}-${g.need}` }, say(`need.${g.need}`)),
    h('ul', { 'aria-labelledby': `${id}-${g.need}` }, g.items.map(line))]);
  // The sets of documents of which one is added to the route's own: each is a title and its documents by need (paragraphs, not headings).
  const sets = (packages, id) => packages.length > 0 && [h('h5', { id: `${id}-packages` }, say('branch.packages')),
    h('ol', { 'aria-labelledby': `${id}-packages` }, packages.map((groups, k) => h('li', null,
      h('p', { class: 'set-title', id: `${id}-set${k}` }, say('branch.package', { n: k + 1 })),
      documents(groups, `${id}-set${k}`, 'p'))))];

  // One way the claim could go: what it depends on (and which of that is still open), what it takes, the sets to add, then what is said about it.
  const route = (b, id) => h('div', { class: 'route' },
    h('h4', { id }, say(`route.${b.route}`)),
    h('h5', { id: `${id}-conditions` }, say('branch.conditions')),
    h('ul', { 'aria-labelledby': `${id}-conditions` }, b.conditions.map((c) => h('li', null,
      c.text.text, ' ', h('span', { class: `status ${c.status}` }, say(`status.${c.status}`))))),
    documents(b.needs, id),
    sets(b.packages, id),
    notes(b.notes, id, 'h5'));

  return h('section', { id: 'result', 'aria-labelledby': 'result-h' },
    h('h2', { id: 'result-h', tabindex: -1 }, say('result.heading')),
    h('p', null, say('result.retrieved', { date: view.retrieved })),
    view.policy && h('p', { class: 'notice' }, view.policy.text),
    view.plans.some((p) => p.branches.length > 1) && h('p', null, say('result.several')),
    view.plans.map((plan, i) => h('section', { 'aria-labelledby': `plan-${i}` },
      h('h3', { id: `plan-${i}` }, say('plan.title', { n: i + 1, bank: say(`opt.${plan.bank}`), kind: say(`kind.${plan.kind}`) })),
      limit(plan.threshold),
      notes(plan.notes, `plan-${i}`, 'h4'),
      plan.branches.map((b, j) => route(b, `plan-${i}-b${j}`)))));
}

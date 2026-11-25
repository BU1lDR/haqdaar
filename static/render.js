// The result as elements. view.js has already decided what is said and in what order; nothing here decides what the engine decided.
import { h } from './dom.js';
import { t } from './strings.js';
import { NOTE_GROUPS, resultView } from './view.js';

export function renderResult(result, lang, docInfo) {
  const say = (key, vars) => t(key, lang, vars);
  const view = resultView(result, lang, docInfo);

  // English on a Hindi page is marked as English, so a screen reader reads it as English: a text that has no Hindi (view.js flags it), and the bank's
  // own name for a document and its form number, which are the bank's words and are never translated.
  const said = (p) => (p.fallback ? h('span', { lang: 'en' }, p.text) : p.text);
  const bankWords = (s) => (lang === 'en' ? s : h('span', { lang: 'en' }, s));

  // Source marks for one block of the page ("plan-0", "result"): after the words they are for, a space and "[n]", a link to line n of that block's list
  // of sources. The label is "Source n", since a screen reader would read "[n]" as only a number. A mark never goes inside a heading.
  const marks = (scope) => (refs) => refs.map((n) => [' ',
    h('a', { class: 'ref', href: `#${scope}-src-${n}`, 'aria-label': say('ref.label', { n }) }, `[${n}]`)]);

  // The sources a block rests on, once each. The list numbers itself, and that number is the one in the marks. The title and the place in it are
  // the document's own words, so they stay English on a Hindi page and are marked as English.
  const sourceList = (scope, sources, heading) => [h(heading, { id: `${scope}-sources` }, say('sources.heading')),
    h('ol', { 'aria-labelledby': `${scope}-sources` }, sources.map((s) => h('li', { id: `${scope}-src-${s.n}` },
      h('span', { class: 'src-title', lang: 'en' }, s.source_title), ', ', h('span', { class: 'src-locator', lang: 'en' }, s.locator),
      ` (${say(`dated.${s.dated}`, { date: s.date })})`)))];

  // The limit, with whose figure it is: the bank's own, or only the lowest the RBI allows.
  const limit = (th, m) => th && h('div', { class: 'limit' },
    h('p', { class: 'limit-label' }, say('threshold.label')),
    h('p', { class: 'limit-amount' }, th.amount),
    h('p', { class: 'limit-basis' }, say(`basis.${th.basis}`)),
    h('p', null, said(th.text), m(th.refs)));

  // Notes under the heading for their group, in the fixed order; a group with nothing in it is left out.
  const notes = (list, id, heading, m) => Object.keys(NOTE_GROUPS).map((g) => {
    const these = list.filter((n) => n.group === g);
    return these.length > 0 && [h(heading, { id: `${id}-${g}` }, say(`group.${g}`)),
      h('ul', { 'aria-labelledby': `${id}-${g}` }, these.map((n) => h('li', null, said(n.text), m(n.refs))))];
  });

  // A document: our plain name for it, then what the bank's own papers call it and the form it comes on, when it has one, then its sources.
  const named = (d, m) => [h('span', { class: 'doc-label' }, said(d.label)), ' ',
    h('span', { class: 'doc-name' }, say('doc.name'), ' ', bankWords(d.name)),
    d.form && [' ', h('span', { class: 'doc-form' }, say('doc.form'), ' ', bankWords(d.form))],
    m(d.refs)];
  // One line of a checklist: a document, or several of which any one will do.
  const line = (it, m) => h('li', null, it.anyOne
    ? [say('checklist.any_one'), h('ul', null, it.docs.map((d) => h('li', null, named(d, m))))]
    : named(it.docs[0], m));
  // Documents under a title for how sure the need is, in the order view.js gives them; a kind with nothing in it is left out.
  const documents = (groups, id, m, title = 'h5') => groups.map((g) => [h(title, { id: `${id}-${g.need}` }, say(`need.${g.need}`)),
    h('ul', { 'aria-labelledby': `${id}-${g.need}` }, g.items.map((it) => line(it, m)))]);
  // The sets of documents of which one is added to the route's own: each is a title and its documents by need (paragraphs, not headings).
  const sets = (packages, id, m) => packages.length > 0 && [h('h5', { id: `${id}-packages` }, say('branch.packages')),
    h('ol', { 'aria-labelledby': `${id}-packages` }, packages.map((groups, k) => h('li', null,
      h('p', { class: 'set-title', id: `${id}-set${k}` }, say('branch.package', { n: k + 1 })),
      documents(groups, `${id}-set${k}`, m, 'p'))))];

  // One way the claim could go: the sources for the route as a whole, what it depends on (and which of that is still open), what it takes,
  // the sets to add, then what is said about it.
  const route = (b, id, m) => h('div', { class: 'route' },
    h('h4', { id }, say(`route.${b.route}`)),
    h('p', { class: 'route-sources' }, `${say('sources.heading')}:`, m(b.refs)),
    h('h5', { id: `${id}-conditions` }, say('branch.conditions')),
    h('ul', { 'aria-labelledby': `${id}-conditions` }, b.conditions.map((c) => h('li', null,
      said(c.text), m(c.refs), ' ', h('span', { class: `status ${c.status}` }, say(`status.${c.status}`))))),
    documents(b.needs, id, m),
    sets(b.packages, id, m),
    notes(b.notes, id, 'h5', m));

  return h('section', { id: 'result', 'aria-labelledby': 'result-h' },
    h('h2', { id: 'result-h', tabindex: -1 }, say('result.heading')),
    view.fallbackCount > 0 && h('p', { class: 'notice' }, say('hindi.fallback')), // before any of the English it is about
    h('p', null, say('result.retrieved', { date: view.retrieved })),
    view.policy && h('p', { class: 'notice' }, said(view.policy)),
    notes(view.notices, 'result', 'h3', marks('result')), // what is said about the whole case, above its accounts
    view.noticeSources.length > 0 && sourceList('result', view.noticeSources, 'h3'),
    view.plans.some((p) => p.branches.length > 1) && h('p', null, say('result.several')),
    view.plans.map((plan, i) => {
      const m = marks(`plan-${i}`);
      return h('section', { 'aria-labelledby': `plan-${i}` },
        h('h3', { id: `plan-${i}` }, say('plan.title', { n: i + 1, bank: say(`opt.${plan.bank}`), kind: say(`kind.${plan.kind}`) })),
        limit(plan.threshold, m),
        notes(plan.notes, `plan-${i}`, 'h4', m),
        plan.branches.map((b, j) => route(b, `plan-${i}-b${j}`, m)),
        plan.sources.length > 0 && sourceList(`plan-${i}`, plan.sources, 'h4')); // an account that rests on no source has no list
    }));
}

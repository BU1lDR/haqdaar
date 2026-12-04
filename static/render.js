// The result as elements. view.js has already decided what is said and in what order; nothing here decides what the engine decided.
import { h } from './dom.js';
import { icon } from './icons.js';
import { t } from './strings.js';
import { NOTE_GROUPS, freshView, readiness, resultView } from './view.js';

// Each document on the page gets a box to tick with a name of its own, which the box's name points to.
let docs = 0;

// ticked holds the reader's own note of the documents they have ready, as "account id/document key". It belongs to the page (app.js): it is never sent, and the page keeps it in the tab until the
// tab is closed (keep.js), so a tab loaded again has it. A document the plan lists more than once is one tick for its account, shown in each place.
// fresh is what the server's page watch said about each bank (state.fresh in app.js; null when there is no watch or it has not answered).
export function renderResult(result, lang, docInfo, ticked = new Set(), fresh = null) {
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
    h('ol', { 'aria-labelledby': `${scope}-sources` }, sources.map((s) => h('li', { id: `${scope}-src-${s.n}`, 'data-source': s.source, 'data-passage': s.passage_id },
      h('span', { class: 'src-title', lang: 'en' }, s.source_title), ', ', h('span', { class: 'src-locator', lang: 'en' }, s.locator),
      ` (${say(`dated.${s.dated}`, { date: s.date })})`)))];

  // The limit, said by a route that depends on it: one sentence under the route's name, in the words of its side of the limit, with whose figure it is (the bank's own,
  // or only the lowest the RBI allows) inside it. Nothing else of the limit is said: the engine's own longer statement of it is left out (the author's choice of 3 Dec 2026).
  const limit = (l, m) => l && h('p', { class: 'limit' }, say(`limit.${l.side}.${l.open ? 'open' : 'met'}`, { limit: say(`limit.of.${l.basis}`, { amount: l.amount }) }), m(l.refs));

  // A name for a kind of line (a need, a group of notes, how sure a condition is): its drawing first, then its words and nothing between, in the colour of
  // its kind (style.css). The kind is the name of the drawing and of the words, the same in every account, whichever the bank.
  const kinded = (tag, attrs, kind) => h(tag, { ...attrs, class: 'kind', 'data-kind': kind }, icon(kind), say(kind));
  // The list under such a heading wears the colour of its kind and has no bullets of its own (the role keeps it a list for a screen reader that drops one without them).
  const under = (kind, id, items) => h('ul', { 'aria-labelledby': id, 'data-under': kind, role: 'list', class: 'by-kind' }, items);

  // Notes under the heading for their group, in the fixed order; a group with nothing in it is left out.
  const notes = (list, id, heading, m) => Object.keys(NOTE_GROUPS).map((g) => {
    const these = list.filter((n) => n.group === g);
    return these.length > 0 && [kinded(heading, { id: `${id}-${g}` }, `group.${g}`),
      under(`group.${g}`, `${id}-${g}`, these.map((n) => h('li', null, said(n.text), m(n.refs))))];
  });

  // A document: a box to tick (a label of its own with no words, so all of it can be pressed; the box takes its name from ours for the document), its drawing, then our
  // plain name for it, what the bank's own papers call it and the form it comes on, when it has one, then its sources. The box comes first so the keyboard meets it before the words.
  const named = (d, m) => {
    const id = `doc-${++docs}`;
    return h('div', { class: 'doc' },
      h('label', { class: 'tick' }, h('input', { type: 'checkbox', 'data-doc': d.key, 'aria-labelledby': id })),
      icon(d.key), h('div', { class: 'doc-text' },
        h('span', { class: 'doc-label', id }, said(d.label)), ' ',
        h('span', { class: 'doc-name' }, say('doc.name'), ' ', bankWords(d.name)),
        d.form && [' ', h('span', { class: 'doc-form' }, say('doc.form'), ' ', bankWords(d.form))],
        m(d.refs)));
  };
  // One line of a checklist: a document, or several of which any one will do.
  const line = (it, m) => h('li', null, it.anyOne
    ? [say('checklist.any_one'), h('ul', null, it.docs.map((d) => h('li', null, named(d, m))))]
    : named(it.docs[0], m));
  // Documents under a title for how sure the need is, in the order view.js gives them; a kind with nothing in it is left out.
  const documents = (groups, id, m, title = 'h5') => groups.map((g) => [kinded(title, { id: `${id}-${g.need}` }, `need.${g.need}`),
    under(`need.${g.need}`, `${id}-${g.need}`, g.items.map((it) => line(it, m)))]);
  // The sets of documents of which one is added to the route's own: each is a title and its documents by need (paragraphs, not headings).
  const sets = (packages, id, m) => packages.length > 0 && [h('h5', { id: `${id}-packages` }, say('branch.packages')),
    h('ol', { 'aria-labelledby': `${id}-packages` }, packages.map((groups, k) => h('li', null,
      h('p', { class: 'set-title', id: `${id}-set${k}` }, say('branch.package', { n: k + 1 })),
      documents(groups, `${id}-set${k}`, m, 'p'))))];

  // When the bank's pages were last checked (a quiet line), or that one changed (a notice): view.js reads what the watch said, and a bank it said nothing usable about has no line.
  const freshLine = (bank) => {
    const f = freshView(fresh, bank, lang);
    return f && h('p', { class: f.kind === 'ok' ? 'hint' : 'notice' }, say(f.key, f.vars));
  };

  // The answer an account waits on ("Not sure"), said before its routes: the question as the card asks it, whom to ask when only the bank can tell, and under each wording of the
  // answer the routes it leads to (view.js openAnswer: it reuses the conditions' own words, so it adds no source and no number).
  const openAnswer = (o, id) => o && h('div', { class: 'notice open-answer' },
    h('h4', { id }, say('open.title')),
    h('p', null, say(`q.${o.fact}`), o.ask && [' ', say('open.ask')]),
    h('ul', { 'aria-labelledby': id }, o.ifs.map((i) => h('li', null, said(i.text), ':',
      h('ul', null, i.routes.map((r) => h('li', null, say(`route.${r}`))))))));

  // A tick (or its undoing) is the account's: every box for that document in its plan follows it, and no other account's plan does.
  const tick = (plan, section, box) => {
    if (!box.matches('input[data-doc]')) return;
    ticked[box.checked ? 'add' : 'delete'](`${plan.id}/${box.dataset.doc}`);
    for (const other of section.querySelectorAll('input[data-doc]')) if (other.dataset.doc === box.dataset.doc) other.checked = box.checked;
  };

  // How many of the documents a route takes are ticked: its words (a status, so a screen reader says them after a tick) and a bar for the eye, which a screen reader skips since the
  // words say it all. A route that takes nothing the reader needs has no count. The section draws every count of its account again after a tick, by the functions added to repaints.
  const counter = (b, plan, repaints) => {
    const { total } = readiness(b, () => false);
    if (total === 0) return null;
    const bar = h('progress', { max: total, 'aria-hidden': 'true' });
    const words = h('span', { class: 'ready-text', role: 'status' });
    const paint = () => {
      const { done } = readiness(b, (key) => ticked.has(`${plan.id}/${key}`));
      const text = say('ready.count', { n: done, total });
      bar.value = done;
      if (words.textContent !== text) words.textContent = text; // a status is said when its words change, so they are changed only when they differ
    };
    repaints.push(paint);
    paint();
    return h('div', { class: 'ready' }, bar, words);
  };

  // One way the claim could go: the limit it depends on, if it does, the sources for the route as a whole, what it depends on (and which of that is still open),
  // how many of the documents it takes are ready, what it takes, the sets to add, then what is said about it.
  const route = (b, id, m, plan, repaints) => h('div', { class: 'route' },
    h('h4', { id }, say(`route.${b.route}`)),
    limit(b.limit, m),
    h('p', { class: 'route-sources' }, `${say('sources.heading')}:`, m(b.refs)),
    h('h5', { id: `${id}-conditions` }, say('branch.conditions')),
    h('ul', { 'aria-labelledby': `${id}-conditions` }, b.conditions.map((c) => h('li', null,
      said(c.text), m(c.refs), ' ', kinded('span', null, `status.${c.status}`)))),
    counter(b, plan, repaints),
    documents(b.needs, id, m),
    sets(b.packages, id, m),
    notes(b.notes, id, 'h5', m));

  const sections = view.plans.map((plan, i) => {
    const m = marks(`plan-${i}`);
    const repaints = []; // the count of each route's documents ready, drawn again after a tick
    const section = h('section', { 'aria-labelledby': `plan-${i}`, onchange: (e) => { tick(plan, section, e.target); for (const paint of repaints) paint(); } },
      h('h3', { id: `plan-${i}` }, say('plan.title', { n: i + 1, bank: say(`opt.${plan.bank}`), kind: say(`kind.${plan.kind}`) })),
      h('button', { type: 'button', id: `plan-${i}-listen`, class: 'listen', 'data-listen': `plan-${i}`, 'aria-describedby': `plan-${i}`, hidden: true }), // Listen: this account alone (app.js)
      freshLine(plan.bank),
      openAnswer(plan.open, `plan-${i}-open`), // the answer that decides which route applies, when it is still open: before the notes and the routes it is about
      notes(plan.deciding, `plan-${i}-decides`, 'h4', m), // what can change which route applies stands next to the routes, ahead of them
      plan.branches.map((b, j) => route(b, `plan-${i}-b${j}`, m, plan, repaints)), // the routes, each with the documents it takes: what the person came for
      notes(plan.notes, `plan-${i}`, 'h4', m), // the account's other notes come after its documents
      plan.sources.length > 0 && sourceList(`plan-${i}`, plan.sources, 'h4')); // an account that rests on no source has no list
    for (const box of section.querySelectorAll('input[data-doc]')) box.checked = ticked.has(`${plan.id}/${box.dataset.doc}`);
    return section;
  });
  const boxes = sections.flatMap((section) => [...section.querySelectorAll('input[data-doc]')]);

  return h('section', { id: 'result', 'aria-labelledby': 'result-h' },
    h('h2', { id: 'result-h', class: 'step', tabindex: -1 }, icon('step.plan'), say('result.heading')),
    view.fallbackCount > 0 && h('p', { class: 'notice' }, say('hindi.fallback')), // before any of the English it is about
    h('p', null, say('result.retrieved', { date: view.retrieved })),
    view.policy && h('p', { class: 'notice' }, said(view.policy)),
    notes(view.notices, 'result', 'h3', marks('result')), // what is said about the whole case, above its accounts
    view.noticeSources.length > 0 && sourceList('result', view.noticeSources, 'h3'),
    view.plans.some((p) => p.branches.length > 1) && h('p', null, say('result.several')),
    boxes.length > 0 && h('p', { id: 'ticks-hint', class: 'hint' }, say('ticks.hint')), // before the first box
    sections);
}

// <what-if-panel>: flip one answer of a case and see which routes and documents would be added or dropped.
// The host page gives it `case` and `result` (and a `lang` of "en" or "hi"), hears `case-change` with the changed case in
// `event.detail.case`, routes that case, and answers by setting `case` and `result` again, or calls `noRoute(case)` when the
// rules do not cover it. The panel never routes anything itself and never calls a model: the state is the pure reducer in
// controller.js, the comparison is diff.js, the words are strings.js. Every word goes on the page as text, never as markup.
import { init, step, view, FIELDS, ACCOUNT_FIELDS } from './controller.js';
import { TEXT, FIELD_LABEL, VALUE_LABEL, BANK, KIND, ROUTE, NEED, DOC, say, summaryText } from './strings.js';

const WAIT_MS = 8000; // how long to wait for the host's answer unless the timeout-ms attribute says otherwise
const MAX_WAIT_MS = 60000;
const STATE = { added: 'planAdded', removed: 'planDropped', kept: 'planChanged' };
let serial = 0;

function el(tag, { text, ...attributes } = {}, ...children) {
  const node = document.createElement(tag);
  if (text !== undefined) node.textContent = text;
  for (const [name, value] of Object.entries(attributes)) node.setAttribute(name, value);
  node.append(...children);
  return node;
}

const docLine = (doc, lang) => {
  const label = say(DOC, doc.key, lang);
  return doc.needs.length ? `${label} — ${doc.needs.map((need) => say(NEED, need, lang)).join(', ')}` : label;
};

// What one account gained or lost, as [name of the heading, the lines under it], leaving out the empty ones.
const setsOf = (account, lang) =>
  [
    ['routesAdded', account.routes.added.map((route) => say(ROUTE, route, lang))],
    ['routesDropped', account.routes.removed.map((route) => say(ROUTE, route, lang))],
    ['docsAdded', account.docs.added.map((doc) => docLine(doc, lang))],
    ['docsDropped', account.docs.removed.map((doc) => docLine(doc, lang))],
  ].filter(([, lines]) => lines.length > 0);

class WhatIfPanel extends HTMLElement {
  static observedAttributes = ['lang'];

  #state = init();
  #given = { case: undefined, result: undefined };
  #timers = new Set();
  #flushing = false;
  #wasActive = false; // a what-if was on at the last drawing
  #returned = false; // the what-if has just ended: say so
  #shape = null;
  #selects = [];
  #root = null;
  #parts = null;

  get case() {
    return this.#given.case;
  }
  set case(value) {
    this.#given.case = value;
    this.#take({ type: 'case', case: value });
  }
  get result() {
    return this.#given.result;
  }
  set result(value) {
    this.#given.result = value;
    this.#take({ type: 'result', result: value });
  }

  /** The host says the rules do not cover the case it was asked about. */
  noRoute(value) {
    this.#send({ type: 'noRoute', case: value });
  }

  connectedCallback() {
    // A property set before this class was defined sits on the element itself and hides the accessors above.
    for (const name of ['case', 'result']) {
      if (Object.hasOwn(this, name)) {
        const value = this[name];
        delete this[name];
        this[name] = value;
      }
    }
    if (!this.#root) this.#build();
    this.#render();
  }

  disconnectedCallback() {
    this.#clearTimers();
    // A panel taken off the page does not go on waiting for an answer.
    if (this.#state.awaiting) this.#send({ type: 'timeout', token: this.#state.awaiting.token });
  }

  attributeChangedCallback(name, before, after) {
    if (before !== after) this.#render();
  }

  // The host sets case and result as two properties. They are paired one tick later, once both have arrived.
  #take(input) {
    // Anything the host sets while the panel is not waiting is the host starting over, not the answer to a request.
    this.#returned = false;
    if (!view(this.#state).waiting) this.#wasActive = false;
    this.#send(input);
    if (this.#flushing) return;
    this.#flushing = true;
    queueMicrotask(() => {
      this.#flushing = false;
      this.#send({ type: 'flush' });
    });
  }

  // The state is committed before the effects run, because a host may answer inside its own event handler.
  #send(input) {
    const { state, effects } = step(this.#state, input);
    this.#state = state;
    for (const effect of effects) {
      if (effect.type === 'request') {
        this.dispatchEvent(new CustomEvent('case-change', { detail: { case: effect.case }, bubbles: true, composed: true }));
      } else if (effect.type === 'wait') {
        this.#timers.add(setTimeout(() => this.#send({ type: 'timeout', token: effect.token }), this.#waitMs()));
      }
    }
    this.#render();
  }

  #waitMs() {
    const ms = Number(this.getAttribute('timeout-ms'));
    return Number.isFinite(ms) && ms > 0 ? Math.min(ms, MAX_WAIT_MS) : WAIT_MS;
  }

  #clearTimers() {
    for (const timer of this.#timers) clearTimeout(timer);
    this.#timers.clear();
  }

  #build() {
    const parts = {
      title: el('h2'),
      intro: el('p'),
      bannerText: el('p'),
      back: el('button', { type: 'button' }),
      groups: el('div', { class: 'wip-groups' }),
      status: el('p', { role: 'status' }),
      changes: el('section', { class: 'wip-changes' }),
    };
    parts.banner = el('div', { class: 'wip-banner' }, parts.bannerText, parts.back);
    parts.back.addEventListener('click', () => this.#send({ type: 'back' }));
    this.#parts = { ...parts, id: `wip-${++serial}` };
    this.#root = el('div', { class: 'wip' }, parts.title, parts.intro, parts.banner, parts.groups, parts.status, parts.changes);
    this.append(this.#root);
  }

  #render() {
    if (!this.#root) return;
    const v = view(this.#state);
    const lang = this.lang === 'hi' ? 'hi' : 'en';
    const { title, intro, bannerText, back, banner, status, changes } = this.#parts;

    if (!v.waiting) this.#clearTimers();
    if (!v.ready || v.waiting || v.active) this.#returned = false;
    else if (this.#wasActive) this.#returned = true;
    this.#wasActive = v.active;

    this.hidden = !v.ready;
    this.toggleAttribute('data-whatif', v.active);
    this.#root.lang = lang;
    title.textContent = TEXT.title[lang];
    intro.textContent = TEXT.intro[lang];
    bannerText.textContent = TEXT.banner[lang];
    back.textContent = TEXT.back[lang];

    // The Back button goes away with the what-if; focus must not fall to the top of the page with it.
    const backHadFocus = document.activeElement === back;
    banner.hidden = !v.active;
    if (!v.ready) return;
    this.#drawGroups(v.draft, lang);
    if (backHadFocus && !v.active) this.#selects[0]?.select.focus();

    status.textContent = this.#statusText(v, lang);

    const accounts = v.active && v.diff.ok ? v.diff.accounts : [];
    changes.hidden = accounts.length === 0;
    if (accounts.length === 0) return;
    changes.replaceChildren(
      el('h3', { text: TEXT.changesTitle[lang] }),
      el(
        'ul',
        {},
        ...accounts.map((account) =>
          el(
            'li',
            {},
            el('h4', { text: `${say(BANK, account.bank, lang)}, ${say(KIND, account.kind, lang)} (${account.account_id})` }),
            el('p', { text: say(TEXT, STATE[account.state], lang) }),
            ...setsOf(account, lang).flatMap(([name, lines]) => [
              el('p', { text: say(TEXT, name, lang) }),
              el('ul', {}, ...lines.map((text) => el('li', { text }))),
            ]),
          ),
        ),
      ),
    );
  }

  #statusText(v, lang) {
    if (v.waiting) return TEXT.waiting[lang];
    if (v.failed) return v.failed === 'timeout' ? TEXT.timeout[lang] : TEXT.noRoute[lang];
    if (v.active) return summaryText(v.diff, lang);
    return this.#returned ? TEXT.returned[lang] : '';
  }

  // One group of answers for the case and one for each account. They are built again only when the accounts or the language
  // change; otherwise each select is set in place, so a person who is using one keeps their place.
  #drawGroups(draft, lang) {
    const shape = JSON.stringify([lang, draft.accounts.map((a) => [a.id, a.bank, a.kind])]);
    if (shape !== this.#shape) {
      this.#shape = shape;
      this.#selects = [];
      let count = 0;
      const group = (legend, table, account) => {
        const fieldset = el('fieldset', {}, el('legend', { text: legend }));
        for (const [field, values] of Object.entries(table)) {
          const id = `${this.#parts.id}-${++count}`;
          const select = el('select', { id });
          for (const value of values) select.append(new Option(say(VALUE_LABEL[field], value, lang), value));
          select.addEventListener('change', () => this.#send({ type: 'toggle', field, value: select.value, account }));
          fieldset.append(el('div', { class: 'wip-row' }, el('label', { for: id, text: say(FIELD_LABEL, field, lang) }), select));
          this.#selects.push({ select, field, account });
        }
        return fieldset;
      };
      this.#parts.groups.replaceChildren(
        group(TEXT.caseGroup[lang], FIELDS),
        ...draft.accounts.map((a) => group(`${say(BANK, a.bank, lang)}, ${say(KIND, a.kind, lang)} (${a.id})`, ACCOUNT_FIELDS, a.id)),
      );
    }
    for (const { select, field, account } of this.#selects) {
      const target = account === undefined ? draft : draft.accounts.find((a) => a.id === account);
      select.value = String(target?.[field]);
    }
  }
}

if (!customElements.get('what-if-panel')) customElements.define('what-if-panel', WhatIfPanel);

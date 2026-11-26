// <gather-list>: every document the whole plan asks for, each listed once, with the name and form each bank uses for it.
// The host page sets `result` (the answer it got back from the route function) and `lang` ("hi" for Hindi, anything else is
// English). The slots hand every extra a `case` too; this list does not use it. The list shows only while the result has an
// account to list. One toggle opens and closes it, and it stays open or closed through a new result, a new language, or a
// spell with no result. It sends no event and keeps nothing in the browser.
// The grouping is gather.js and the words are strings.js. Every node is made with createElement and textContent, so no text
// is ever read as markup.
import { bankWords, gatherList } from './gather.js';
import { DOC, TAG, TEXT, accountHeading, say } from './strings.js';

let serial = 0; // ids must be unique on the page, however many lists it holds

function el(tag, text, cls) {
  const node = document.createElement(tag);
  if (cls) node.className = cls;
  if (text !== undefined) node.textContent = text;
  return node;
}

function filled(node, kids) {
  node.append(...kids);
  return node;
}

// One account's line under a document: which account (only when there are several), the bank's own words, and how much it is
// needed. A line with nothing in it is not made.
function line(at, lang, several) {
  const li = el('li');
  if (several) li.append(el('span', accountHeading(at, lang), 'gl-account'));
  const words = bankWords(at);
  if (words) li.append(el('span', words, 'gl-words'));
  if (at.tags.length) li.append(filled(el('ul', undefined, 'gl-tags'), at.tags.map((tag) => el('li', say(TAG, tag, lang)))));
  return li.childElementCount ? li : null;
}

function entry({ key, at }, lang, several) {
  const li = el('li', undefined);
  li.append(el('span', say(DOC, key, lang), 'gl-doc'));
  const lines = at.map((one) => line(one, lang, several)).filter(Boolean);
  if (lines.length) li.append(filled(el('ul'), lines));
  return li;
}

// What the open list holds: the heading and the notices, the documents (under two headings when there are several accounts),
// then a note for each account that has nothing to list.
function parts(found, lang) {
  const several = found.accounts.length > 1;
  const list = (entries) => filled(el('ul'), entries.map((one) => entry(one, lang, several)));
  const out = [el('h2', say(TEXT, 'title', lang)), el('p', say(TEXT, 'note', lang)), el('p', say(TEXT, 'policy', lang), 'gl-policy')];
  if (several) {
    for (const [name, entries] of [['common', found.common], ['some', found.some]]) {
      if (entries.length) out.push(el('h3', say(TEXT, name, lang)), list(entries));
    }
  } else if (found.common.length) {
    out.push(list(found.common));
  }
  for (const account of found.accounts) {
    if (account.count === 0) {
      const empty = say(TEXT, 'empty', lang);
      out.push(el('p', several ? `${accountHeading(account, lang)}: ${empty}` : empty));
    }
  }
  return out;
}

class GatherList extends HTMLElement {
  static observedAttributes = ['lang'];
  #result = null;
  #open = false;
  #wrap = null;
  #button = null;
  #region = null;

  get result() {
    return this.#result;
  }

  set result(value) {
    this.#result = value;
    this.#render();
  }

  connectedCallback() {
    // A value set before this element was defined sits on the instance and would hide the accessor above.
    if (Object.hasOwn(this, 'result')) {
      const value = this.result;
      delete this.result;
      this.result = value;
    }
    if (!this.#wrap) this.#build();
    this.#render();
  }

  attributeChangedCallback(_name, before, after) {
    if (before !== after) this.#render();
  }

  // Built once, so the toggle is the same node for good and keeps focus whatever is redrawn.
  #build() {
    const id = `gl-${++serial}`;
    this.#button = el('button', undefined, 'gl-toggle');
    this.#button.setAttribute('type', 'button');
    this.#button.setAttribute('aria-controls', id);
    this.#button.addEventListener('click', () => {
      this.#open = !this.#open;
      this.#sync();
    });
    this.#region = el('div', undefined, 'gl-region');
    this.#region.id = id;
    this.#wrap = filled(el('div', undefined, 'gl-wrap'), [this.#button, this.#region]);
    this.replaceChildren(this.#wrap);
  }

  #render() {
    if (!this.#wrap) return; // not attached yet; connectedCallback draws it
    const lang = this.lang === 'hi' ? 'hi' : 'en';
    const found = gatherList(this.#result);
    const ready = found.ok && found.accounts.length > 0;
    this.#wrap.setAttribute('lang', lang); // the words inside are in this language, whatever the page around them is
    this.#button.textContent = say(TEXT, 'title', lang);
    this.#region.replaceChildren(...(ready ? parts(found, lang) : []));
    this.hidden = !ready;
    this.#sync();
  }

  #sync() {
    this.#button.setAttribute('aria-expanded', String(this.#open));
    this.#region.hidden = !this.#open;
  }
}

if (!customElements.get('gather-list')) customElements.define('gather-list', GatherList);

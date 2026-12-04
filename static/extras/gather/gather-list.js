// <gather-list>: every document the whole plan asks for, each listed once, with the name and form each bank uses for it.
// The host page sets `result` (the answer it got back from the route function) and `lang` ("hi" for Hindi, anything else is
// English), and may set `icon`: a function from a document's key to an <svg> drawing of it (this file cannot make one, it has no
// way to name the SVG namespace). The slots hand every extra a `case` too; this list does not use it. The list shows only while
// the result has an account to list. One toggle opens and closes it, and it stays open or closed through a new result, a new
// language, a new drawing source, or a spell with no result.
// With at least one drawing drawn, a bar offers two ways to read the open list: Pictures (the drawing, the document's name and
// its tags, with the bank's own wording stepped aside) and Full text (every word, as before), and a button that hands the phone
// to someone who can read, which shows the full text. With no drawing (no `icon`, or one that fails or gives no <svg>) there
// is no bar and every word shows, so a reader is never left with neither.
// Under the open list a Share button hands the phone's share sheet the list as plain text (shareText in gather.js: the list's own
// words, and nothing the family typed). With no share sheet, or one that refuses, it copies the text and says so, and with neither
// it says that; the message goes with the next draw or tap. It sends no event and keeps nothing in the browser.
// The grouping is gather.js and the words are strings.js. Every node is made with createElement and textContent, so no text
// is ever read as markup.
import { bankWords, gatherList, shareText } from './gather.js';
import { DOC, TAG, TEXT, accountHeading, say } from './strings.js';

let serial = 0; // ids must be unique on the page, however many lists it holds
// The two ways to read the open list when it has drawings: the value of `data-mode`, and the key of the words on its button.
const MODES = [['pictures', 'pictures'], ['text', 'fulltext']];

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

// One account's line under a document: which account (only when there are several), the bank's own words (marked as English on
// a Hindi list), and how much it is needed. A line with nothing in it is not made.
function line(at, lang, several) {
  const li = el('li');
  if (several) li.append(el('span', accountHeading(at, lang), 'gl-account'));
  const words = bankWords(at);
  if (words) {
    const said = el('span', words, 'gl-words');
    if (lang === 'hi') said.setAttribute('lang', 'en'); // the bank's own words are English, and a Hindi list says so
    li.append(said);
  }
  if (at.tags.length) li.append(filled(el('ul', undefined, 'gl-tags'), at.tags.map((tag) => el('li', say(TAG, tag, lang)))));
  return li.childElementCount ? li : null;
}

function entry({ key, at }, lang, several, pic) {
  const drawing = pic(key);
  const li = el('li', undefined, drawing ? 'gl-has-pic' : undefined);
  if (drawing) li.append(drawing);
  li.append(el('span', say(DOC, key, lang), 'gl-doc'));
  const lines = at.map((one) => line(one, lang, several)).filter(Boolean);
  if (lines.length) li.append(filled(el('ul'), lines));
  return li;
}

// What the open list holds: the heading and the notices, the documents (under two headings when there are several accounts),
// then a note for each account that has nothing to list. `pic` gives a document's drawing, or null.
function parts(found, lang, pic) {
  const several = found.accounts.length > 1;
  const list = (entries) => filled(el('ul'), entries.map((one) => entry(one, lang, several, pic)));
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
  #icon = null;
  #mode = MODES[0][0];
  #open = false;
  #drawn = 0; // how many drawings the last draw made
  #wrap = null;
  #button = null;
  #bar = null;
  #modes = [];
  #helper = null;
  #region = null;
  #row = null;
  #send = null;
  #status = null;

  get result() {
    return this.#result;
  }

  set result(value) {
    this.#result = value;
    this.#render();
  }

  get icon() {
    return this.#icon;
  }

  // Anything but a function is no source of drawings at all.
  set icon(value) {
    this.#icon = typeof value === 'function' ? value : null;
    this.#render();
  }

  connectedCallback() {
    // A value set before this element was defined sits on the instance and would hide the accessors above.
    for (const name of ['icon', 'result']) {
      if (Object.hasOwn(this, name)) {
        const value = this[name];
        delete this[name];
        this[name] = value;
      }
    }
    if (!this.#wrap) this.#build();
    this.#render();
  }

  attributeChangedCallback(_name, before, after) {
    if (before !== after) this.#render();
  }

  // Built once, so the toggle and the bar are the same nodes for good and keep focus whatever is redrawn.
  #build() {
    const id = `gl-${++serial}`;
    this.#button = el('button', undefined, 'gl-toggle');
    this.#button.setAttribute('type', 'button');
    this.#button.setAttribute('aria-controls', id);
    this.#button.addEventListener('click', () => {
      this.#open = !this.#open;
      this.#sync();
    });
    this.#modes = MODES.map(([mode]) => {
      const choice = el('button', undefined, 'gl-mode');
      choice.setAttribute('type', 'button');
      choice.addEventListener('click', () => {
        this.#mode = mode;
        this.#sync();
      });
      return choice;
    });
    // The helper shows the full text. It goes out of the page with the pictures, so the focus goes to the button for that text.
    this.#helper = el('button', undefined, 'gl-helper');
    this.#helper.setAttribute('type', 'button');
    this.#helper.addEventListener('click', () => {
      this.#mode = MODES[1][0];
      this.#sync();
      this.#modes[1].focus();
    });
    this.#bar = filled(el('div', undefined, 'gl-bar'), [...this.#modes, this.#helper]);
    this.#region = el('div', undefined, 'gl-region');
    this.#region.id = id;
    // The share row comes after the list, so the list is what a phone shows first. Its message is always in the page, so a screen
    // reader that has met it says what is written there when that changes; empty, it takes no room.
    this.#send = el('button', undefined, 'gl-send');
    this.#send.setAttribute('type', 'button');
    this.#send.addEventListener('click', () => this.#share());
    this.#status = el('p', undefined, 'gl-status');
    this.#status.setAttribute('role', 'status');
    this.#row = filled(el('div', undefined, 'gl-share'), [this.#send, this.#status]);
    this.#wrap = filled(el('div', undefined, 'gl-wrap'), [this.#button, this.#bar, this.#region, this.#row]);
    this.replaceChildren(this.#wrap);
  }

  #render() {
    if (!this.#wrap) return; // not attached yet; connectedCallback draws it
    const lang = this.#language;
    const found = gatherList(this.#result);
    const ready = found.ok && found.accounts.length > 0;
    this.#wrap.setAttribute('lang', lang); // the words inside are in this language, whatever the page around them is
    this.#button.textContent = say(TEXT, 'title', lang);
    MODES.forEach(([, key], at) => {
      this.#modes[at].textContent = say(TEXT, key, lang);
    });
    this.#helper.textContent = say(TEXT, 'helper', lang);
    this.#send.textContent = say(TEXT, 'share', lang);
    this.#status.textContent = '';
    this.#drawn = 0;
    this.#region.replaceChildren(...(ready ? parts(found, lang, (key) => this.#draw(key)) : []));
    this.hidden = !ready;
    this.#sync();
  }

  get #language() {
    return this.lang === 'hi' ? 'hi' : 'en';
  }

  // Hands the list, as plain text, to the phone's share sheet. With no share sheet, or one that refuses, it copies the text and says
  // so; with neither it says that. A person who closes the share sheet has changed their mind: nothing is copied and nothing is said.
  async #share() {
    const lang = this.#language;
    const text = shareText(gatherList(this.#result), lang);
    this.#status.textContent = '';
    if (typeof navigator.share === 'function') {
      try {
        await navigator.share({ text });
        return;
      } catch (error) {
        if (error?.name === 'AbortError') return;
      }
    }
    try {
      await navigator.clipboard.writeText(text);
      this.#status.textContent = say(TEXT, 'copied', lang);
    } catch {
      this.#status.textContent = say(TEXT, 'failed', lang);
    }
  }

  // The host's drawing of a document, or null: a source that fails, or gives anything but an <svg>, is as good as none.
  #draw(key) {
    let drawing = null;
    try {
      drawing = this.#icon?.(key);
    } catch {
      return null;
    }
    if (!(drawing instanceof SVGSVGElement)) return null;
    drawing.setAttribute('aria-hidden', 'true');
    drawing.setAttribute('focusable', 'false');
    drawing.classList.add('gl-pic');
    this.#drawn += 1;
    return drawing;
  }

  // With nothing drawn there is nothing to switch, so the list reads as full text whatever was chosen, and the bar stays away.
  #sync() {
    const mode = this.#drawn > 0 ? this.#mode : MODES[1][0];
    this.#button.setAttribute('aria-expanded', String(this.#open));
    this.#region.hidden = !this.#open;
    this.#bar.hidden = !this.#open || this.#drawn === 0;
    this.#row.hidden = !this.#open;
    this.#wrap.setAttribute('data-mode', mode);
    MODES.forEach(([name], at) => this.#modes[at].setAttribute('aria-pressed', String(name === mode)));
    this.#helper.hidden = mode !== MODES[0][0];
  }
}

if (!customElements.get('gather-list')) customElements.define('gather-list', GatherList);

// <counter-sheet-link>: one button that opens the printable claim sheet for a case, in a new tab.
// The host page sets `case` (the Case it sent to the route function), `result` (the answer it got back) and `lang` ("hi" for
// Hindi, anything else is English). The button shows only while both `case` and `result` are set. It sends no event and keeps
// nothing in the browser.
// The server makes the sheet from the case alone. `result` only says there is something to open, so a result edited in the
// browser changes nothing on the sheet.
// Every node is made with createElement and textContent, so no text is ever read as markup. The host page's security policy must
// let a form post to its own origin (form-action 'self').

// The Hindi was reviewed by the project owner, a first-language Hindi speaker, on 25 November 2026; that is not an independent review.
const TEXT = {
  en: { button: 'Open the claim checklist for the bank counter', hint: 'Opens a printable page in a new tab.' },
  hi: { button: 'बैंक काउंटर के लिए दावा-सूची खोलें', hint: 'प्रिंट करने योग्य पेज नए टैब में खुलता है।' },
};

let serial = 0; // ids must be unique on the page, however many links it holds

function el(tag, { text, ...attributes } = {}) {
  const node = document.createElement(tag);
  if (text !== undefined) node.textContent = text;
  for (const [name, value] of Object.entries(attributes)) node.setAttribute(name, value);
  return node;
}

class CounterSheetLink extends HTMLElement {
  static observedAttributes = ['lang'];
  #case = null;
  #result = null;
  #parts = null;

  get case() {
    return this.#case;
  }

  set case(value) {
    this.#case = value;
    this.#sync();
  }

  get result() {
    return this.#result;
  }

  set result(value) {
    this.#result = value;
    this.#sync();
  }

  get #language() {
    return this.lang === 'hi' ? 'hi' : 'en';
  }

  connectedCallback() {
    // A value set before this element was defined sits on the instance and would hide the accessors above.
    for (const name of ['case', 'result']) {
      if (Object.hasOwn(this, name)) {
        const value = this[name];
        delete this[name];
        this[name] = value;
      }
    }
    if (!this.#parts) this.#build();
    this.#sync();
  }

  attributeChangedCallback() {
    this.#sync();
  }

  #build() {
    const id = `csl-${++serial}`;
    const caseField = el('input', { type: 'hidden', name: 'case' });
    const langField = el('input', { type: 'hidden', name: 'lang' });
    const hint = el('span', { id: `${id}-hint`, class: 'csl-hint' });
    const button = el('button', { type: 'submit', class: 'csl-button', 'aria-describedby': hint.id });
    const form = el('form', { method: 'post', action: '/api/sheet', target: '_blank', rel: 'noopener noreferrer' });
    form.append(caseField, langField, button, hint);
    form.addEventListener('submit', (event) => {
      if (!this.#case || !this.#result) {
        event.preventDefault();
        return;
      }
      caseField.value = JSON.stringify(this.#case); // the case as it is now, not as it was when it was handed over
      langField.value = this.#language;
    });
    this.replaceChildren(form);
    this.#parts = { form, button, hint };
  }

  #sync() {
    if (!this.#parts) return;
    const { form, button, hint } = this.#parts;
    const text = TEXT[this.#language];
    form.setAttribute('lang', this.#language); // the words inside are in this language, whatever the page around them is
    button.textContent = text.button;
    hint.textContent = text.hint;
    this.hidden = !(this.#case && this.#result);
  }
}

if (!customElements.get('counter-sheet-link')) customElements.define('counter-sheet-link', CounterSheetLink);

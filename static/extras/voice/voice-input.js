// <voice-input>: the voice control as one custom element. controller.js holds all the behaviour; this file only builds the
// parts, shows the controller's state and passes clicks and typing back. Every string it shows is in messages.js.
// When the user presses "Use this text" it sends a `voice-transcript` event ({ text }) and the host page decides what to do.
// It keeps nothing in the browser. Every node is made with createElement and textContent, so nothing the server or the user
// says is ever read as markup. The control's own words are English, or Hindi when the host page writes lang="hi" on the element
// (before or after it is on the page); any other lang means English, and the attribute is corrected to say so.
import { MAX_MS, createController, formatTime } from './controller.js';
import { createApi } from './upload.js';
import { createRecorder } from './recorder.js';
import { draftNotice, tables } from './messages.js';

// The parts that show in each phase, besides the title and the status line. A phase that is not listed shows nothing else.
const SHOWN = {
  consent: ['notice', 'agree'],
  idle: ['notice', 'setup', 'actions', 'record'],
  starting: ['notice', 'actions', 'cancel'],
  recording: ['notice', 'actions', 'stop', 'cancel', 'timer'],
  processing: ['notice', 'actions', 'cancel'],
  review: ['notice', 'review'],
};
// Where keyboard focus goes when the phase changes, if it was inside the control: the part it was on may have just gone.
// (Not in consent: nothing in the control can have focus before the user has agreed.)
const FOCUS = { idle: 'record', starting: 'cancel', recording: 'stop', processing: 'cancel', review: 'text' };

let serial = 0; // ids must be unique on the page, however many controls it holds

const isHindi = (value) => /^hi(-|$)/i.test(value ?? '');

function el(tag, { text, ...attributes } = {}) {
  const node = document.createElement(tag);
  if (text !== undefined) node.textContent = text;
  for (const [name, value] of Object.entries(attributes)) node.setAttribute(name, value);
  return node;
}

const button = (primary = false) => el('button', { type: 'button', class: primary ? 'vi-btn vi-primary' : 'vi-btn' });

function row(...children) {
  const node = el('div', { class: 'vi-row' });
  node.append(...children);
  return node;
}

/** Builds the control inside `root` and starts it. Returns the function that takes it down again. */
function mount(root) {
  const id = `vi-${++serial}`;
  const title = el('p', { id: `${id}-title`, class: 'vi-title' });
  const draft = el('p', { class: 'vi-draft' }); // says the Hindi has not been reviewed; shown only while it is Hindi and HINDI_REVIEWED is false
  const status = el('p', { class: 'vi-status', role: 'status', 'aria-live': 'polite', 'aria-atomic': 'true' });
  const notice = el('p', { id: `${id}-notice`, class: 'vi-notice' });
  const agree = button(true);
  agree.setAttribute('aria-describedby', notice.id); // a screen reader reads the notice with the button that accepts it

  const select = el('select', { id: `${id}-language` });
  const hindi = el('option', { value: 'hi' });
  const english = el('option', { value: 'en' });
  select.append(hindi, english); // the options are kept, so a change of language leaves the chosen one chosen
  const languageLabel = el('label', { class: 'vi-label', for: select.id });
  const setup = row(languageLabel, select);

  const record = button(true);
  const stop = button(true);
  const cancel = button();
  const timer = el('span', { class: 'vi-timer', role: 'timer' });
  const actions = row(record, stop, cancel, timer);

  const text = el('textarea', { id: `${id}-text`, rows: '4' });
  const use = button(true);
  const discard = button();
  const textLabel = el('label', { class: 'vi-label', for: text.id });
  const review = el('div');
  review.append(textLabel, text, row(use, discard));

  // Each piece of the control's own words with its key in LABELS, so that they can all be written again in another language.
  const words = [[title, 'title'], [notice, 'notice'], [agree, 'agree'], [languageLabel, 'language'], [hindi, 'hindi'], [english, 'english'],
    [record, 'record'], [stop, 'stop'], [cancel, 'cancel'], [textLabel, 'text'], [use, 'use'], [discard, 'discard']];
  let t = tables('en'); // the control's words in the language it is in now
  const parts = { notice, agree, setup, actions, record, stop, cancel, timer, review };
  const focusable = { record, stop, cancel, text };
  let lastPhase = null;

  function render(state) {
    const hadFocus = root.contains(document.activeElement); // asked first: hiding the focused part would move focus away
    const shown = SHOWN[state.phase] ?? [];
    for (const [name, part] of Object.entries(parts)) part.hidden = !shown.includes(name);
    root.dataset.phase = state.phase;

    const message = state.message ? t.MESSAGES[state.message] : t.PHASE_TEXT[state.phase];
    if (status.textContent !== message) status.textContent = message; // an unchanged live region is not announced again
    status.classList.toggle('vi-error', Boolean(state.message) && state.message !== 'used');
    timer.textContent = `${formatTime(state.elapsedMs)} / ${formatTime(MAX_MS)}`; // role=timer is not a live region
    text.value = state.text; // writing the value the field already holds does not move the caret (HTML spec); the browser test checks it
    text.lang = select.value; // the transcript is in the language that was spoken
    use.disabled = !state.text.trim();

    if (state.phase !== lastPhase) {
      lastPhase = state.phase;
      if (hadFocus) focusable[FOCUS[state.phase]]?.focus();
    }
  }

  /** Writes the control's own words in the language the host page asked for, and draws the control again in it. */
  function relang() {
    const asked = root.getAttribute('lang');
    const lang = isHindi(asked) ? 'hi' : 'en';
    if (lang === 'en' && asked !== 'en') root.setAttribute('lang', 'en'); // the words are English, and the attribute says so
    t = tables(lang);
    for (const [node, key] of words) if (node.textContent !== t.LABELS[key]) node.textContent = t.LABELS[key];
    timer.setAttribute('aria-label', t.LABELS.timer);
    const notDone = draftNotice(lang);
    draft.hidden = !notDone;
    draft.textContent = notDone ?? '';
    render(controller.state);
  }

  const controller = createController({
    recorder: createRecorder(),
    api: createApi(),
    lang: () => select.value,
    onChange: render,
    onUse: (value) => root.dispatchEvent(new CustomEvent('voice-transcript', { detail: { text: value }, bubbles: true, composed: true })),
  });
  agree.addEventListener('click', () => controller.agree());
  record.addEventListener('click', () => controller.start());
  stop.addEventListener('click', () => controller.stop());
  cancel.addEventListener('click', () => controller.cancel());
  discard.addEventListener('click', () => controller.cancel());
  use.addEventListener('click', () => controller.use());
  text.addEventListener('input', () => controller.edit(text.value));

  root.setAttribute('role', 'group');
  root.setAttribute('aria-labelledby', title.id);
  root.replaceChildren(title, draft, status, notice, agree, setup, actions, review);
  relang(); // the transcript field carries the spoken language, whatever language the control itself is in
  controller.check();
  return { destroy: () => controller.destroy(), relang };
}

class VoiceInput extends HTMLElement {
  static observedAttributes = ['lang'];
  #view = null;

  connectedCallback() {
    this.#view = mount(this);
  }

  disconnectedCallback() {
    this.#view?.destroy();
    this.#view = null;
  }

  attributeChangedCallback() {
    this.#view?.relang(); // also called for attributes written before the control is on the page, when there is nothing to change yet
  }
}

if (!customElements.get('voice-input')) customElements.define('voice-input', VoiceInput);

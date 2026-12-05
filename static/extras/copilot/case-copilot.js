// <case-copilot>: a question box that asks the server what would change if one of the case's answers were different, and shows
// what the rules found, the sources, and a short summary. Asked whether the rules are current, it shows the day each source was
// last checked instead, in the app's own words. controller.js decides everything; this element runs the effects it asks
// for (one request, one timer) and draws what it is given, always as text and never as markup.
//
// Use: set `case` to the case object. Set `lang` to "en" or "hi". The element stays hidden until it has a case.
// Optional attribute: timeout-ms, how long to wait for an answer (kept below the server's own 40 seconds).
import { init, step, view, askForPage, MAX_QUESTION } from './controller.js';
import { TEXT, FIELD_LABEL, ROUTE, say, fill, valueText, failureText, draftNotice, accountName, docLine, sourceLine, sourceName, sourceDate } from './strings.js';

const PATH = '/api/copilot';
// The server gives up on its model after 40 seconds. The page gives up first, and says so.
const WAIT_MS = 35000;
const MAX_WAIT_MS = 39000;
let serial = 0;

function el(tag, { text, ...attributes } = {}, ...children) {
  const node = document.createElement(tag);
  if (text !== undefined) node.textContent = text;
  for (const [name, value] of Object.entries(attributes)) node.setAttribute(name, value);
  node.append(...children);
  return node;
}

// Setting the same text again would replace the node, and a screen reader may read a live region out again.
const put = (node, text) => {
  if (node.textContent !== text) node.textContent = text;
};

// Counted as the server counts: code points, not UTF-16 units.
const tooLong = (draft) => [...draft.trim()].length > MAX_QUESTION;
const changed = (entry) => entry.routes.added.length + entry.routes.removed.length + entry.docs.added.length + entry.docs.removed.length > 0;

// The person's question and the model's summary are in whatever language they were written, which may not be the panel's own: Devanagari is marked as Hindi and anything else as English,
// so that a screen reader gives each in its own voice.
const written = (text) => (/\p{Script=Devanagari}/u.test(text) ? 'hi' : 'en');

// A source: the document's own title and place are English, so they say so; the date after them is in the language asked.
const sourceItem = (citation, lang) => el('li', {}, el('span', { lang: 'en', text: sourceName(citation) }), ...(citation.as_of ? [`, ${sourceDate(citation, lang)}`] : []));

function statusLine(v) {
  if (v.busy) return say(TEXT, 'waiting', v.lang);
  if (tooLong(v.draft)) return say(TEXT, 'tooLong', v.lang);
  if (v.failed) return failureText(v.failed, v.lang);
  return v.turns.length > 0 && v.draft === '' ? say(TEXT, 'answered', v.lang) : '';
}

// One account's changes: its name, then one line for each kind of change it has.
function accountBlock(entry, lang) {
  const lists = [
    ['routesAdded', entry.routes.added.map((route) => say(ROUTE, route, lang))],
    ['routesDropped', entry.routes.removed.map((route) => say(ROUTE, route, lang))],
    ['docsAdded', entry.docs.added.map((d) => docLine(d, lang))],
    ['docsDropped', entry.docs.removed.map((d) => docLine(d, lang))],
  ].filter(([, lines]) => lines.length > 0);
  return el(
    'li',
    {},
    el('p', { class: 'cc-label', text: accountName(entry.bank, entry.kind, lang) }),
    el('ul', {}, ...lists.map(([key, lines]) => el('li', { text: `${say(TEXT, key, lang)}: ${lines.join('; ')}` }))),
  );
}

// One change the question assumed: which answers were changed, what the rules found, and the sources.
function scenarioBlock(scenario, n, lang) {
  const { accounts } = scenario.diff;
  const scope = (id) => {
    const entry = accounts.find((a) => a.account_id === id);
    return entry ? accountName(entry.bank, entry.kind, lang) : id;
  };
  const factLine = (f) =>
    fill(say(TEXT, 'fact', lang), {
      scope: f.account_id === null ? say(TEXT, 'caseGroup', lang) : scope(f.account_id),
      question: say(FIELD_LABEL, f.fact, lang),
      was: valueText(f.fact, f.from, lang),
      now: valueText(f.fact, f.to, lang),
    });
  const moved = accounts.filter(changed);
  const sources = [...new Map(scenario.citations.map((c) => [sourceLine(c, lang), c])).values()];
  return el(
    'section',
    { class: 'cc-scenario' },
    el('h4', { text: fill(say(TEXT, 'scenario', lang), { n }) }),
    el('h5', { text: say(TEXT, 'assumedTitle', lang) }),
    el('ul', {}, ...scenario.assumed.map((f) => el('li', { text: factLine(f) }))),
    el('h5', { text: say(TEXT, 'changesTitle', lang) }),
    moved.length === 0 ? el('p', { text: say(TEXT, 'nothingChanged', lang) }) : el('ul', {}, ...moved.map((entry) => accountBlock(entry, lang))),
    ...(sources.length === 0 ? [] : [el('h5', { text: say(TEXT, 'sourcesTitle', lang) }), el('ul', {}, ...sources.map((c) => sourceItem(c, lang)))]),
  );
}

// The days the sources were last checked, one line for each source. The route builds the lines (and drops the model's words, so none
// comes with them); a title is the document's own, in English, so it says so, and the line after it is in the language asked.
function freshnessBlock(items, lang) {
  const line = lang === 'hi' ? 'hi' : 'en';
  return el(
    'section',
    { class: 'cc-scenario' },
    el('h4', { text: say(TEXT, 'freshTitle', lang) }),
    el('ul', {}, ...items.map((item) => el('li', {}, el('span', { lang: 'en', text: item.title }), `: ${item.text[line]}`))),
    el('p', { class: 'cc-note', text: say(TEXT, 'freshLimit', lang) }),
  );
}

// One question and its reply. The summary comes last, after what the rules found, with the note that it was written automatically.
function turnBlock(turn, lang) {
  const summary = turn.explanation === null ? [] : [el('p', { lang: written(turn.explanation), text: turn.explanation }), el('p', { class: 'cc-note', text: say(TEXT, 'automated', lang) })];
  const days = turn.freshness.length === 0 ? [] : [freshnessBlock(turn.freshness, lang)];
  const reply = turn.answered ? [...turn.scenarios.map((s, i) => scenarioBlock(s, i + 1, lang)), ...days, ...summary] : [el('p', { text: say(TEXT, 'notAnswered', lang) })];
  return el('li', { class: 'cc-turn' }, el('h3', { text: say(TEXT, 'youAsked', lang) }), el('p', { lang: written(turn.question), text: turn.question }), ...reply);
}

class CaseCopilot extends HTMLElement {
  static observedAttributes = ['lang'];

  #state = init();
  #hostCase;
  #timers = new Set();
  #abort = null;
  #root = null;
  #parts = null;
  #shown = { turns: null, lang: null };

  get case() {
    return this.#hostCase;
  }

  set case(value) {
    this.#hostCase = value;
    this.#send({ type: 'case', case: value });
  }

  connectedCallback() {
    // A value set before this element was defined sits on the element itself and hides the accessor above.
    if (Object.hasOwn(this, 'case')) {
      const value = this.case;
      delete this.case;
      this.case = value;
    }
    if (!this.#root) this.#build();
    this.#render();
  }

  disconnectedCallback() {
    this.#stopWaiting();
    if (this.#state.awaiting) this.#send({ type: 'timeout', token: this.#state.awaiting.token });
  }

  attributeChangedCallback() {
    this.#send({ type: 'lang', lang: this.lang });
  }

  #build() {
    const id = `cc-question-${++serial}`;
    const title = el('h2');
    const intro = el('p');
    const ai = el('p', { id: `${id}-ai`, class: 'cc-note' });
    const privacy = el('p', { id: `${id}-privacy`, class: 'cc-note' });
    const draft = el('p', { class: 'cc-note' });
    const label = el('label', { for: id });
    const input = el('textarea', { id, rows: '4', autocomplete: 'off', 'aria-describedby': `${id}-ai ${id}-privacy` });
    // The tick box sits between the question and the buttons, and says what the notice above says: the question goes to an AI service.
    const box = el('input', { type: 'checkbox', id: `${id}-agree`, 'aria-describedby': `${id}-ai` });
    const agreeText = el('span');
    const agree = el('label', { for: `${id}-agree`, class: 'cc-agree' }, box, agreeText);
    const ask = el('button', { type: 'button' });
    const again = el('button', { type: 'button', class: 'cc-secondary' });
    const status = el('p', { role: 'status' });
    const turns = el('ol', { class: 'cc-turns' });
    const root = el('div', {}, title, intro, ai, privacy, draft, label, input, agree, el('div', { class: 'cc-actions' }, ask, again), status, turns);
    input.addEventListener('input', () => this.#send({ type: 'draft', text: input.value }));
    box.addEventListener('change', () => this.#send({ type: 'agree', value: box.checked }));
    ask.addEventListener('click', () => {
      this.#send({ type: 'ask' });
      if (this.#state.failed?.code === 'consent') box.focus(); // the message is about the box, so the person lands on it
    });
    again.addEventListener('click', () => this.#send({ type: 'clear' }));
    this.append(root);
    this.#root = root;
    this.#parts = { title, intro, ai, privacy, draft, label, input, box, agreeText, ask, again, status, turns };
  }

  // The new state is kept before any effect runs, so a reply that arrives at once finds it.
  #send(input) {
    const { state, effects } = step(this.#state, input);
    this.#state = state;
    for (const effect of effects) {
      if (effect.type === 'request') this.#request(effect);
      else if (effect.type === 'wait') this.#timers.add(setTimeout(() => this.#send({ type: 'timeout', token: effect.token }), this.#waitMs()));
    }
    this.#render();
  }

  #waitMs() {
    const ms = Number(this.getAttribute('timeout-ms'));
    return Number.isFinite(ms) && ms > 0 ? Math.min(ms, MAX_WAIT_MS) : WAIT_MS;
  }

  // A network error and an abort both arrive as status 0. A reply for a request nobody waits for any more is ignored by the reducer.
  async #request({ token, body }) {
    const abort = new AbortController();
    this.#abort = abort;
    let reply = { status: 0, body: null, retryAfter: null };
    try {
      const response = await fetch(PATH, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
        cache: 'no-store',
        credentials: 'omit',
        signal: abort.signal,
      });
      const header = response.headers.get('Retry-After') ?? '';
      reply = { status: response.status, body: await response.json().catch(() => null), retryAfter: /^\d{1,4}$/.test(header) ? Number(header) : null };
    } catch {
      // keep the status 0 reply
    }
    this.#send({ type: 'reply', token, ...reply });
  }

  #stopWaiting() {
    for (const timer of this.#timers) clearTimeout(timer);
    this.#timers.clear();
    this.#abort?.abort();
    this.#abort = null;
  }

  #render() {
    if (!this.#root) return;
    const v = view(this.#state);
    const { lang } = v;
    const p = this.#parts;
    this.hidden = !v.visible;
    this.#root.lang = lang;
    put(p.title, say(TEXT, 'title', lang));
    put(p.intro, say(TEXT, 'intro', lang));
    put(p.ai, say(TEXT, 'ai', lang));
    put(p.privacy, say(TEXT, 'privacy', lang));
    const notice = draftNotice(lang);
    p.draft.hidden = notice === null;
    put(p.draft, notice ?? '');
    put(p.label, say(TEXT, 'label', lang));
    if (p.input.value !== v.draft) p.input.value = v.draft;
    p.input.readOnly = v.busy;
    put(p.agreeText, say(TEXT, 'agree', lang));
    if (p.box.checked !== v.agreed) p.box.checked = v.agreed;
    // The button stays in the tab order, so focus is not lost when it cannot be used; the reducer ignores a click that cannot ask.
    put(p.ask, say(TEXT, 'ask', lang));
    p.ask.setAttribute('aria-disabled', String(!v.canAsk));
    put(p.again, say(TEXT, 'again', lang));
    put(p.status, statusLine(v));
    // The replies are drawn again only when they or the language change, not at every key, so a selection in them survives typing.
    if (this.#shown.turns !== v.turns || this.#shown.lang !== lang) {
      p.turns.replaceChildren(...v.turns.map((turn) => turnBlock(turn, lang)));
      this.#shown = { turns: v.turns, lang };
    }
    p.turns.hidden = v.turns.length === 0;
    if (!v.busy) this.#stopWaiting();
  }
}

if (!customElements.get('case-copilot')) customElements.define('case-copilot', CaseCopilot);

// What the page's box of questions (static/app.js) takes from this panel: the same one question through the same reducer (ask), the same drawing of a turn (turnBlock), the same words (line) and
// the same wait (waitMs). The page has its own box, its own tick and its own request, so nothing here asks the server for it.
export const forPage = { ask: askForPage, turnBlock, line: (key, lang) => say(TEXT, key, lang), waitMs: WAIT_MS };

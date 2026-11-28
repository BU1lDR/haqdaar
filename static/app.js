// The page. It asks the server what it can do, then draws everything from the page's own fixed strings.
// Nothing is kept in the browser, and nothing a person types is ever put into the page as markup (see dom.js).
import { renderAnswer } from './answer.js';
import { get, post } from './api.js';
import { SAMPLE, blankValues, buildDraft, draftToValues, valuesFromFormData } from './card.js';
import { cardForm } from './card-form.js';
import { fill, h } from './dom.js';
import { TAG, loadExtras } from './extras.js';
import { renderProblem } from './problem.js';
import { renderResult } from './render.js';
import { HINDI_REVIEWED, LANGS, LANG_NAMES, startLang, t } from './strings.js';

// values is null until one of the three ways to fill in the card is used. What the card last got back is a plan (result, as it came) or a problem
// (what is wrong, for problem.js), never both. working is true while a plan is being asked for, reading while the words are being read.
// notices are what the reading left for the person to check; they stay until the card is replaced.
// question is what is in the question box; answer is what /api/ask last gave back for it (as api.js gives it, passages or a refusal), asking is true while
// it is being looked up. case is the case the server made from the card, for the plan in result: the extras work from both.
const state = { lang: startLang(location.search), features: {}, docInfo: {}, text: '', values: null, evidence: {}, notices: [], sample: false, result: null, case: null, problem: null, working: false, reading: false,
  question: '', answer: null, asking: false };

// The extras on the page (see extras.js). The three that work from the plan are made once and moved with the page each time it is drawn, so what they hold (an open
// list, a question being written) survives a redraw; the voice control is made afresh by each drawing, as it starts afresh whenever it is put on a page.
// ponytail: a redraw (a language switch) while the copilot waits for a reply cancels the wait and it says so; the question can be asked again.
let extras = {};

// Counts the times the words or the card were sent and the times the card was changed or replaced. An answer that comes back after either is for
// words or answers no longer on the page, so it is dropped and nothing more is asked for it.
let run = 0;
// The same for the question box: the times a question was sent and the times it was changed.
let askRun = 0;

function useSample() {
  run++;
  Object.assign(state, { text: SAMPLE.text, values: draftToValues(SAMPLE.draft), evidence: SAMPLE.draft.evidence, notices: [], sample: true, result: null, problem: null, working: false, reading: false });
  draw();
  document.getElementById('card-h').focus();
}

// A card with nothing answered on it, for a person who would rather not describe the case in words, and the only way on when no model reads the words.
// A card already on the page is the reader's own to change, and state.values is out of date between language switches, so drawing again would lose
// their answers: it is left as it is and the reader is taken to it.
// ponytail: after the example, the card stays the example's (a blank one needs a reload); a button that blanks a card needs a way to say "keep my answers".
function useManual() {
  if (!state.values) {
    state.values = blankValues();
    draw();
  }
  document.getElementById('card-h').focus();
}

function drawOutcome() {
  const shown = state.problem ? renderProblem(state.problem, state.lang) : state.result ? renderResult(state.result, state.lang, state.docInfo) : null;
  document.getElementById('outcome').replaceChildren(...(shown ? [shown] : []));
  syncExtras();
}

// The extras that work from the plan are handed the case and the plan each time the outcome is drawn, and the language when it differs. An extra ignores what it does
// not read, and is not changed by being handed what it already holds (the copilot starts its conversation again only for a different case). A plan that goes
// (changed answers, a message, a new card) is taken from them, and they hide themselves.
function syncExtras() {
  const { result, lang } = state;
  for (const el of Object.values(extras)) {
    el.case = result ? state.case : null;
    el.result = result;
    if (el.lang !== lang) el.lang = lang;
  }
}

// What the voice control heard goes into the box after what is there (a blank line between), and the reader is taken to the box to check it.
// Nothing is read until they press Read.
function heard(e) {
  const said = typeof e.detail?.text === 'string' ? e.detail.text.trim() : '';
  if (!said) return;
  state.text = state.text.trim() ? `${state.text.trimEnd()}\n\n${said}` : said;
  const box = document.getElementById('situation');
  box.value = state.text;
  box.focus();
}

// While a plan is asked for the page says so, and the button asks for nothing more. It is marked busy, not disabled, so it keeps the focus the
// press gave it. The line is a status region that is on the page empty from the start, which is what lets a screen reader announce it.
function drawWorking() {
  const button = document.getElementById('submit');
  if (state.working) button?.setAttribute('aria-disabled', 'true');
  else button?.removeAttribute('aria-disabled');
  const line = document.getElementById('working');
  if (line) line.textContent = state.working ? t('card.working', state.lang) : '';
}

// While the words are read the page says so, and the button asks for nothing more: marked busy, not disabled, like the plan's button, so it keeps
// the focus the press gave it. The line is a status region that is on the page empty from the start, which is what lets a screen reader announce it.
function drawReading() {
  const button = document.getElementById('read');
  if (state.reading) button?.setAttribute('aria-disabled', 'true');
  else button?.removeAttribute('aria-disabled');
  const line = document.getElementById('reading');
  if (line) line.textContent = state.reading ? t('intake.working', state.lang) : '';
}

// A plan is only for the answers it was worked out from, so changing one takes it away, and lets go of any plan or reading still being asked for.
function forget() {
  run++;
  Object.assign(state, { result: null, problem: null, working: false, reading: false });
  drawWorking();
  drawReading();
  drawOutcome();
}

function show(problem) {
  Object.assign(state, { problem, result: null });
  drawOutcome();
  document.getElementById('problem-h').focus();
}

// The words go to the server to be read into a draft of the card; the server decides what it will read and what it could not match. A text it
// refuses, or cannot read, leaves the card as it was and says so where the plan would go. The words stay in their box either way. Pressing
// again while they are being read sends nothing more.
// ponytail: reading again replaces a card the reader has changed, as the example does; a warning needs a way to say "keep my answers".
async function read() {
  if (state.reading) return;
  const mine = ++run;
  Object.assign(state, { reading: true, working: false }); // a plan still being asked for is for the card this reading may replace
  drawReading();
  drawWorking();
  const res = await post(fetch, '/api/intake', { text: state.text });
  if (mine !== run) return;
  state.reading = false;
  drawReading();
  if (!res.ok) return show(res);
  const { draft } = res.data;
  Object.assign(state, { values: draftToValues(draft), evidence: draft.evidence, notices: draft.notices, sample: false, result: null, problem: null });
  draw();
  document.getElementById('card-h').focus();
}

// While a question is looked up the page says so, and the button asks for nothing more: marked busy, not disabled, like the others, so it keeps the
// focus the press gave it. The line is a status region that is on the page empty from the start, which is what lets a screen reader announce it.
// What the server last answered is drawn in the slot under it, in the page's language.
function drawAnswer() {
  const button = document.getElementById('ask-send');
  if (state.asking) button?.setAttribute('aria-disabled', 'true');
  else button?.removeAttribute('aria-disabled');
  const line = document.getElementById('asking');
  if (line) line.textContent = state.asking ? t('ask.working', state.lang) : '';
  document.getElementById('answer-slot')?.replaceChildren(...(state.answer ? [renderAnswer(state.answer, state.lang)] : []));
}

// An answer is only for the question it was found for, so changing the question takes it away, and lets go of one still being looked up.
function forgetAnswer() {
  askRun++;
  Object.assign(state, { asking: false, answer: null });
  drawAnswer();
}

// The question goes to the server, which picks the passages of the documents that match it; the page shows them as the documents word them, or says
// that the documents do not say, or says what went wrong. The question stays in its box either way. Pressing again while it is looked up sends nothing more.
async function ask() {
  if (state.asking) return;
  const mine = ++askRun;
  Object.assign(state, { asking: true, answer: null });
  drawAnswer();
  const res = await post(fetch, '/api/ask', { question: state.question });
  if (mine !== askRun) return;
  Object.assign(state, { asking: false, answer: res });
  drawAnswer();
  document.getElementById('answer-h').focus();
}

// The card goes to the server as a draft, comes back as a case, and the case is routed; the server decides each step. Amounts the card
// itself would not send are said so here, and nothing is sent.
async function submit(e) {
  e.preventDefault();
  if (state.working) return;
  const { draft, errors } = buildDraft(valuesFromFormData(new FormData(e.target)));
  if (errors) return show({ slug: 'amounts', amounts: errors });
  const mine = ++run;
  Object.assign(state, { working: true, reading: false });
  drawReading();
  drawWorking();
  try {
    let step = await post(fetch, '/api/case', draft);
    const made = step.ok ? step.data : null;
    if (mine === run && step.ok) step = await post(fetch, '/api/route', step.data);
    if (mine !== run) return;
    if (!step.ok) return show(step);
    Object.assign(state, { result: step.data, case: made, problem: null });
    drawOutcome();
    document.getElementById('result-h').focus();
  } finally {
    if (mine === run) {
      state.working = false;
      drawWorking();
    }
  }
}

// The reader picks the other language: the page is drawn again in it. What was typed, every answer on the card and a plan or message already shown
// stay, and a plan still being asked for is not let go of (no answer has changed, so it arrives, in the new language). The words written behind an
// answer that was changed are dropped for good: the card drawn again takes the answers on it as the ones written, and would bring those words back.
// ponytail: an answer changed, then put back to the original after a switch, does not get its words back; it never shows a quote that is not true.
function switchLanguage(e) {
  const lang = e.target.value;
  if (!LANGS.includes(lang)) return;
  const form = document.getElementById('card');
  if (form) {
    const changed = new Set([...form.querySelectorAll('[data-pointer][hidden]')].map((q) => q.dataset.pointer));
    state.values = valuesFromFormData(new FormData(form));
    state.evidence = Object.fromEntries(Object.entries(state.evidence).filter(([pointer]) => !changed.has(pointer))); // a new object: the old one is the example's
  }
  state.lang = lang;
  draw();
  document.getElementById('lang').focus(); // the control was drawn again with the page
}

function draw() {
  const { lang, features } = state;
  const say = (key, vars) => t(key, lang, vars);
  const situation = h('textarea', { id: 'situation', rows: 6, autocomplete: 'off', spellcheck: 'false', 'aria-describedby': 'situation-hint situation-ai', oninput: (e) => { state.text = e.target.value; } });
  situation.value = state.text;
  const question = h('textarea', { id: 'question', rows: 3, autocomplete: 'off', spellcheck: 'false', 'aria-describedby': 'question-hint question-ai', oninput: (e) => { state.question = e.target.value; forgetAnswer(); } });
  question.value = state.question;
  document.documentElement.lang = lang;
  document.title = say('app.title');

  document.getElementById('top').replaceChildren(
    h('a', { class: 'skip', href: '#main' }, say('nav.skip')),
    h('h1', null, say('app.title')),
    h('div', { class: 'lang' },
      h('label', { for: 'lang' }, say('lang.label')),
      h('select', { id: 'lang', onchange: switchLanguage }, LANGS.map((code) => h('option', { value: code, lang: code, selected: code === lang }, LANG_NAMES[code])))));

  fill(document.getElementById('main'),
    lang === 'hi' && !HINDI_REVIEWED && h('p', { class: 'notice' }, say('hindi.unreviewed')),
    h('p', { class: 'lead' }, say('app.purpose')),
    h('p', null, say('app.scope')),
    h('p', null, say('app.how')),
    h('p', { class: 'notice' }, say('app.notice.guide')),
    h('section', { 'aria-labelledby': 'intake-h' },
      h('h2', { id: 'intake-h' }, say('intake.heading')),
      h('p', null, say('app.notice.privacy'), ' ', say('app.nosave')),
      features.intake
        ? [h('label', { for: 'situation' }, say('intake.label')),
          h('p', { id: 'situation-hint', class: 'hint' }, say('intake.hint')),
          situation,
          h('p', { id: 'situation-ai', class: 'hint' }, say('intake.ai')),
          features.voice && h('voice-input', { lang, 'onvoice-transcript': heard })]
        : h('p', null, say('intake.off')),
      h('div', { class: 'actions' },
        features.intake && h('button', { type: 'button', id: 'read', class: 'primary', onclick: read }, say('intake.read')),
        h('button', { type: 'button', id: 'sample', onclick: useSample }, say('intake.sample')),
        h('button', { type: 'button', id: 'manual', onclick: useManual }, say('intake.manual'))),
      features.intake && h('p', { id: 'reading', role: 'status', class: 'working' })),
    state.values && h('section', { 'aria-labelledby': 'card-h' },
      h('h2', { id: 'card-h', tabindex: -1 }, say('card.heading')),
      h('p', { class: 'hint' }, say('card.hint')),
      state.sample && h('p', { class: 'notice' }, say('sample.note')),
      state.notices.length > 0 && h('section', { id: 'notices', class: 'notice', 'aria-labelledby': 'notices-h' },
        h('h3', { id: 'notices-h' }, say('notices.heading')),
        h('ul', null, state.notices.map((n) => h('li', null, say(`notice.${n.kind}`))))),
      cardForm({ values: state.values, evidence: state.evidence, lang, onsubmit: submit, oninput: forget }),
      h('p', { id: 'working', role: 'status', class: 'working' })),
    h('div', { id: 'outcome' }),
    Object.keys(extras).length > 0 && h('div', { id: 'extras' }, Object.values(extras)),
    h('section', { 'aria-labelledby': 'ask-h' },
      h('h2', { id: 'ask-h' }, say('ask.heading')),
      features.ask
        ? [h('label', { for: 'question' }, say('ask.label')),
          h('p', { id: 'question-hint', class: 'hint' }, say('ask.hint')),
          question,
          h('p', { id: 'question-ai', class: 'hint' }, say('ask.ai')),
          h('div', { class: 'actions' }, h('button', { type: 'button', id: 'ask-send', class: 'primary', onclick: ask }, say('ask.send'))),
          h('p', { id: 'asking', role: 'status', class: 'working' }),
          h('div', { id: 'answer-slot' })]
        : h('p', null, say('error.ask_unavailable'))));
  drawOutcome();
  drawWorking();
  drawReading();
  drawAnswer();

  // The privacy page opens in a new tab so a card being filled in is not lost; the address carries the language, as nothing is kept in the browser.
  document.getElementById('foot').replaceChildren(
    h('p', null, say('app.notice.affiliation')),
    h('p', null, h('a', { href: `/privacy?lang=${lang}`, target: '_blank', rel: 'noopener noreferrer' }, say('app.privacy_link'))));
}

async function boot() {
  const [features, docInfo] = await Promise.all([get(fetch, '/api/features'), get(fetch, '/api/doc-info')]);
  if (features.ok) state.features = await loadExtras(features.data);
  if (docInfo.ok) state.docInfo = docInfo.data;
  extras = Object.fromEntries(['counter_sheet', 'gather', 'copilot'].filter((name) => state.features[name]).map((name) => [name, document.createElement(TAG[name])]));
  draw();
  document.getElementById('main').removeAttribute('aria-busy');
}

boot();

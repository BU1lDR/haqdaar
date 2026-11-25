// The page. It asks the server what it can do, then draws everything from the page's own fixed strings.
// Nothing is kept in the browser, and nothing a person types is ever put into the page as markup (see dom.js).
import { get, post } from './api.js';
import { SAMPLE, blankValues, buildDraft, draftToValues, valuesFromFormData } from './card.js';
import { cardForm } from './card-form.js';
import { h } from './dom.js';
import { renderProblem } from './problem.js';
import { renderResult } from './render.js';
import { HINDI_REVIEWED, LANGS, LANG_NAMES, t } from './strings.js';

// values is null until one of the three ways to fill in the card is used. What the card last got back is a plan (result, as it came) or a problem
// (what is wrong, for problem.js), never both. working is true while a plan is being asked for.
const state = { lang: 'en', features: {}, docInfo: {}, text: '', values: null, evidence: {}, sample: false, result: null, problem: null, working: false };

// Counts the times the card was sent and the times it was changed or replaced. A plan that comes back after either is for answers no longer on the
// card, so it is dropped and nothing more is asked for it.
let run = 0;

function useSample() {
  run++;
  Object.assign(state, { text: SAMPLE.text, values: draftToValues(SAMPLE.draft), evidence: SAMPLE.draft.evidence, sample: true, result: null, problem: null, working: false });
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

// A plan is only for the answers it was worked out from, so changing one takes it away, and lets go of any plan still being asked for.
function forget() {
  run++;
  Object.assign(state, { result: null, problem: null, working: false });
  drawWorking();
  drawOutcome();
}

function show(problem) {
  Object.assign(state, { problem, result: null });
  drawOutcome();
  document.getElementById('problem-h').focus();
}

// The card goes to the server as a draft, comes back as a case, and the case is routed; the server decides each step. Amounts the card
// itself would not send are said so here, and nothing is sent.
async function submit(e) {
  e.preventDefault();
  if (state.working) return;
  const { draft, errors } = buildDraft(valuesFromFormData(new FormData(e.target)));
  if (errors) return show({ slug: 'amounts', amounts: errors });
  const mine = ++run;
  state.working = true;
  drawWorking();
  try {
    let step = await post(fetch, '/api/case', draft);
    if (mine === run && step.ok) step = await post(fetch, '/api/route', step.data);
    if (mine !== run) return;
    if (!step.ok) return show(step);
    Object.assign(state, { result: step.data, problem: null });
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
  document.documentElement.lang = lang;
  document.title = say('app.title');

  document.getElementById('top').replaceChildren(
    h('a', { class: 'skip', href: '#main' }, say('nav.skip')),
    h('h1', null, say('app.title')),
    h('div', { class: 'lang' },
      h('label', { for: 'lang' }, say('lang.label')),
      h('select', { id: 'lang', onchange: switchLanguage }, LANGS.map((code) => h('option', { value: code, lang: code, selected: code === lang }, LANG_NAMES[code])))));

  document.getElementById('main').replaceChildren(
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
          h('p', { id: 'situation-ai', class: 'hint' }, say('intake.ai'))]
        : h('p', null, say('intake.off')),
      h('div', { class: 'actions' },
        features.intake && h('button', { type: 'button', class: 'primary' }, say('intake.read')),
        h('button', { type: 'button', id: 'sample', onclick: useSample }, say('intake.sample')),
        h('button', { type: 'button', id: 'manual', onclick: useManual }, say('intake.manual')))),
    state.values && h('section', { 'aria-labelledby': 'card-h' },
      h('h2', { id: 'card-h', tabindex: -1 }, say('card.heading')),
      h('p', { class: 'hint' }, say('card.hint')),
      state.sample && h('p', { class: 'notice' }, say('sample.note')),
      cardForm({ values: state.values, evidence: state.evidence, lang, onsubmit: submit, oninput: forget }),
      h('p', { id: 'working', role: 'status', class: 'working' })),
    h('div', { id: 'outcome' }));
  drawOutcome();
  drawWorking();

  document.getElementById('foot').replaceChildren(h('p', null, say('app.notice.affiliation')));
}

async function boot() {
  const [features, docInfo] = await Promise.all([get(fetch, '/api/features'), get(fetch, '/api/doc-info')]);
  if (features.ok) state.features = features.data;
  if (docInfo.ok) state.docInfo = docInfo.data;
  draw();
  document.getElementById('main').removeAttribute('aria-busy');
}

boot();

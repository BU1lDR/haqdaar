// The page. It asks the server what it can do, then draws everything from the page's own fixed strings.
// Nothing is kept in the browser, and nothing a person types is ever put into the page as markup (see dom.js).
import { get, post } from './api.js';
import { SAMPLE, buildDraft, draftToValues, valuesFromFormData } from './card.js';
import { cardForm } from './card-form.js';
import { h } from './dom.js';
import { renderResult } from './render.js';
import { LANGS, LANG_NAMES, t } from './strings.js';

// values is null until one of the three ways to fill in the card is used; result is what the engine last said, as it came.
const state = { lang: 'en', features: {}, docInfo: {}, text: '', values: null, evidence: {}, sample: false, result: null };

function useSample() {
  Object.assign(state, { text: SAMPLE.text, values: draftToValues(SAMPLE.draft), evidence: SAMPLE.draft.evidence, sample: true, result: null });
  draw();
  document.getElementById('card-h').focus();
}

function drawOutcome() {
  document.getElementById('outcome').replaceChildren(...(state.result ? [renderResult(state.result, state.lang, state.docInfo)] : []));
}

// A plan is only for the answers it was worked out from, so changing one takes it away.
function forget() {
  state.result = null;
  drawOutcome();
}

// The card goes to the server as a draft, comes back as a case, and the case is routed; the server decides each step.
async function submit(e) {
  e.preventDefault();
  const draft = await post(fetch, '/api/case', buildDraft(valuesFromFormData(new FormData(e.target))).draft);
  state.result = (await post(fetch, '/api/route', draft.data)).data;
  drawOutcome();
  document.getElementById('result-h').focus();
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
      h('select', { id: 'lang' }, LANGS.map((code) => h('option', { value: code, lang: code, selected: code === lang }, LANG_NAMES[code])))));

  document.getElementById('main').replaceChildren(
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
        h('button', { type: 'button' }, say('intake.manual')))),
    state.values && h('section', { 'aria-labelledby': 'card-h' },
      h('h2', { id: 'card-h', tabindex: -1 }, say('card.heading')),
      h('p', { class: 'hint' }, say('card.hint')),
      state.sample && h('p', { class: 'notice' }, say('sample.note')),
      cardForm({ values: state.values, evidence: state.evidence, lang, onsubmit: submit, oninput: forget })),
    h('div', { id: 'outcome' }));
  drawOutcome();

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

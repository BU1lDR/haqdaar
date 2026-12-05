// The page. It asks the server what it can do, then draws everything from the page's own fixed strings.
// Of what the person types or chooses the browser keeps only their answers to the questions and their ticks, in the tab until it is closed (keep.js); what else it holds is a copy of the page's own files (floor.js, app/sw.js).
// Nothing a person types is ever put into the page as markup (see dom.js).
import { renderAnswer } from './answer.js';
import { get, post } from './api.js';
import { SAMPLE, buildDraft, cleanValues, draftToValues, valuesFromFormData } from './card.js';
import { cardForm } from './card-form.js';
import { agreed, consentBox, needed } from './consent.js';
import { fill, h } from './dom.js';
import { TAG, loadExtras } from './extras.js';
import { STEPS, icon } from './icons.js';
import * as keep from './keep.js';
import { keysFor, planLines, voiceFor } from './listen.js';
import { renderProblem } from './problem.js';
import { renderResult } from './render.js';
import { HINDI_REVIEWED, LANGS, LANG_NAMES, has, startLang, t } from './strings.js';
import { resultView } from './view.js';

// values is null until one of the ways to fill in the card is used (the questions, the words read, the example). What the card last got back is a plan (result, as it came) or a problem
// (what is wrong, for problem.js), never both. working is true while a plan is being asked for, reading while the words are being read.
// notices are what the reading left for the person to check; they stay until the card is replaced.
// question is what is in the question box; answer is what /api/ask last gave back for it (as api.js gives it, passages or a refusal), asking is true while
// it is being looked up. case is the case the server made from the card, for the plan in result: the extras work from both.
// typing is true while the box for the words is on the screen (opened by "Tell us in your own words"), in place of the first screen; the words are kept in text, so they are in the box when the reader comes back.
// offline is true when the page got no answer at all to its first question to the server (what it can do): a browser that holds a copy of the page opens it with no connection,
// and then the page says the site could not be reached, not that reading and questions are switched off.
// ticked is the reader's own note of the documents they have ready ("account id/document key", see render.js). It is never sent; it is kept in the tab until the tab is closed (keep.js),
// kept through a language switch and a changed answer, and emptied when the card is filled in anew.
// flow is the picture questions (flow-view.js) while they are answered, null otherwise; the page shows them in place of the rest, and the answers become the card (values) after the last.
// copilot: what the case copilot (extras/copilot) was asked for a question the documents did not answer, under a plan: { plan, turn }, plan being the result it was asked under and turn null while it looks
// and what it gave after; null when it was not asked or its reply was let go of (a new question, or a plan that went).
// letter: the letter box's data (letter.js), null until the fold under the questions is first opened; while letter.open the box is open there. It is no screen of its own: the page around it is drawn as it is.
const state = { lang: startLang(location.search), features: {}, docInfo: {}, text: '', values: null, evidence: {}, notices: [], sample: false, result: null, case: null, problem: null, working: false, reading: false,
  question: '', answer: null, asking: false, copilot: null, typing: false, offline: false, ticked: new Set(), flow: null, letter: null,
  fresh: null }; // fresh: what the server's page watch said about each bank (GET /api/freshness, asked once at boot), null while unanswered or when there is no watch

// The extras on the page (see extras.js). The two that work from the plan, the counter sheet link and the gathering list, are made once and moved with the page each time it is drawn, so what they hold
// (an open list) survives a redraw; the voice control is made afresh by each drawing, as it starts afresh whenever it is put on a page.
let extras = {};

// Counts the times the words or the card were sent and the times the card was changed or replaced. An answer that comes back after either is for
// words or answers no longer on the page, so it is dropped and nothing more is asked for it.
let run = 0;
// The same for the question box: the times a question was sent and the times it was changed.
let askRun = 0;
// What the page takes from the case copilot's file (case-copilot.js, forPage): null while the page has none, because the extra is off or would not load.
let copilotPage = null;

function useSample() {
  run++;
  Object.assign(state, { text: SAMPLE.text, values: draftToValues(SAMPLE.draft), evidence: SAMPLE.draft.evidence, notices: [], sample: true, result: null, problem: null, working: false, reading: false });
  state.ticked.clear();
  draw();
  document.getElementById('card-h').focus();
}

// "Tell us in your own words": the box for the words is a screen of its own, with what not to type said where it is typed (the first screen has only the two ways in). The words are kept in
// state.text, so they are in the box again when the reader comes back to it. With no model that reads words the first screen has no such button, and the questions are the way in.
function openTyping() {
  state.typing = true;
  draw();
  document.getElementById('intake-h').focus();
}

// "Answer the questions": the card's questions one to a screen, each with a picture (flow-view.js). Fetched only now, so a reader who writes never pays for it. Nothing is sent from here.
let flowView = null;
async function loadFlowView() {
  if (flowView) return true;
  try {
    flowView = await import('./flow-view.js');
    await flowView.styled;
    return true;
  } catch {
    flowView = null;
    return false;
  }
}
async function startPictures() {
  if (!(await loadFlowView())) return show({ ok: false, status: 0, slug: 'network' }); // said as any other file the page could not get
  run++; // a reading or a plan still being asked for is for a card that is gone
  Object.assign(state, { values: null, evidence: {}, notices: [], sample: false, result: null, problem: null, working: false, reading: false, flow: flowView.start() });
  state.ticked.clear();
  flowMoved();
}

// Draws the screen, puts its top just under the bar (the same place on every screen) and the reader at its question. slide: the screen is the next question, the answer to a tap, so it slides in over
// a moment (flow.css, and not for a reader who asked for less motion); the first question, one reached by Back and one drawn again for a new language are just there.
function flowMoved(slide = false) {
  draw();
  const screen = document.getElementById('flow');
  if (slide) screen.classList.add('flow-in');
  screen.scrollIntoView({ block: 'start' });
  document.getElementById('flow-h').focus({ preventScroll: true });
}

function endPictures(values) {
  lastFlow = state.flow;
  Object.assign(state, { flow: null, values, evidence: {}, notices: [], sample: false, result: null, problem: null });
  draw();
  document.getElementById('card-h').focus();
}

// The phone's Back button. The page draws its screens itself, so it makes the browser's steps itself: one for each screen the reader comes to (a question, the box for the words, the card),
// and none for what happens on a screen (a language, a plan, an answer changed on the card, the letter box opened or closed). A step holds only which screen it is for (history.state), never an answer.
// Back and Forward only say which screen the reader is to be on: the page is drawn again here, from what it holds, and the Back buttons on the page's own screens press the browser's.
const at = () => (state.flow ? `q:${state.flow.at}` : state.values ? 'card' : state.typing ? 'typing' : 'start');
// The questions as they were when the card was made from them, for the Back from the card.
let lastFlow = null;
// True while the page is first drawn and while it answers a Back or Forward: the screen drawn is then the step the reader is on, not a new one.
let quiet = true;
// Drawing a screen that the step is not for makes a step. A step with no screen (a link to a place on the page makes one) is taken as the step of the screen drawn.
function mark() {
  const here = at();
  if (history.state?.at !== here) history[quiet || !history.state ? 'replaceState' : 'pushState']({ at: here }, '');
}
const goBack = () => history.back();
// The address of the step the reader is on says the page's language.
const sayLang = () => history.replaceState(history.state, '', `${location.pathname}?lang=${state.lang}`);
history.scrollRestoration = 'manual'; // the page puts the reader where they were (the question, the button) itself

// The screen to go to, drawn again from what the page holds: the questions as they were left (with what was changed on the card), the box for the words (with the words) or the first screen. A card
// is not drawn by a Forward: the step is only taken as the screen the reader is on. A reading or a plan still being asked for is let go of (the reader left the screen it was for), so is a message
// about the words (they could not be read, they were turned back), and the example's words are not left in the box for the reader's own.
function popTo(to) {
  const q = to.startsWith('q:') ? to.slice(2) : null;
  const flow = state.flow ?? lastFlow;
  if (q ? !flow : to !== 'start' && to !== 'typing') return;
  const from = at();
  run++;
  const card = document.getElementById('card');
  if (q && card) flow.values = valuesFromFormData(new FormData(card));
  lastFlow = flow;
  if (state.sample) state.text = '';
  Object.assign(state, { flow: q ? flow : null, values: null, evidence: {}, notices: [], sample: false, result: null, problem: null, working: false, reading: false, typing: to === 'typing' });
  if (q) {
    flowView.to(flow, q);
    return flowMoved();
  }
  draw();
  document.getElementById(to === 'typing' ? 'intake-h' : from === 'typing' ? 'words' : 'pictures').focus();
}

addEventListener('popstate', (e) => {
  const to = e.state?.at;
  if (!to || to === at()) return; // a step with no screen, or the screen the reader is on
  quiet = true;
  popTo(to);
  mark();
  sayLang();
  quiet = false;
});

// "Read a letter from the bank": a fold at the end of the page, under the questions. Closed it is only its line, and nothing of its code has been asked for; the first time it is opened the page fetches the
// form's code (letter-view.js, with its style sheet, as it does for the picture questions) and draws the form in it. The form is drawn from state.letter, which keeps the bank, the words and the reading through
// a close, a language switch and any other drawing of the page. The page opens and closes the fold itself (a press on its line is not left to the browser), as the code must be there before there is a form to show.
// A letter goes to /api/decode and counts against the same allowance as a question; the box has no tick of its own, the one under the question stands for it.
let letterView = null;
function letterBox(lang) {
  const letter = state.letter;
  return h('details', { id: 'letter-box', open: letter?.open === true },
    h('summary', { id: 'letter-h', onclick: toggleLetter }, icon('nav.letter'), t('letter.heading', lang)),
    letter?.open && letterView.view(letter, { lang, docInfo: state.docInfo, send: sendLetter }));
}

// The fold drawn again in its own place, so nothing else on the page is (an answer half changed on the card, the question being written), and the reader put back on its line.
function drawLetter() {
  document.getElementById('letter-box').replaceWith(letterBox(state.lang));
  document.getElementById('letter-h').focus({ preventScroll: true });
}

async function toggleLetter(e) {
  e.preventDefault();
  if (state.letter?.open) {
    state.letter.open = false;
    return drawLetter();
  }
  if (!letterView) {
    try {
      letterView = await import('./letter-view.js');
      await letterView.styled;
    } catch {
      return show({ ok: false, status: 0, slug: 'network' }); // said as any other file the page could not get
    }
  }
  state.letter ??= letterView.start();
  if (state.letter.open) return; // a second press while the code was coming
  state.letter.open = true;
  drawLetter();
  document.getElementById('letter-h').scrollIntoView({ block: 'start' }); // the form is under its line: the reader sees it, not the end of the page
}

// The reading is drawn under the form; a refusal or a failure is said there, and the letter and the bank stay as they were. A reading that comes back after the fold was closed is kept in state, not drawn,
// and nothing buzzes for what is not on the screen.
async function sendLetter() {
  const letter = state.letter;
  if (letter.reading) return; // marked busy, not disabled, so a second press gets here
  if (!agreed()) return unagreed('question'); // the page's one tick, under the question
  const body = letterView.sending(letter);
  letterView.patch(letter, { lang: state.lang, docInfo: state.docInfo });
  if (body === null) { // no bank or nothing written: said here, and nothing is sent, as the server counts every request against the allowance, a refused one too
    document.getElementById('letter-error-h').focus();
    return;
  }
  const res = await post(fetch, '/api/decode', body);
  letterView.answered(letter, res);
  letterView.patch(letter, { lang: state.lang, docInfo: state.docInfo });
  stampAnswers();
  if (state.letter !== letter || !letter.open) return; // the box was closed (or cleared) meanwhile: the reading is in it when the reader opens it again
  document.getElementById(res.ok ? 'letter-result-h' : 'letter-error-h').focus();
  buzz();
}

function drawOutcome() {
  if (listenWho?.startsWith('plan-')) stopListening(); // the account being read is about to be drawn anew, or taken away
  const shown = state.problem ? renderProblem(state.problem, state.lang) : state.result ? renderResult(state.result, state.lang, state.docInfo, state.ticked, state.fresh) : null;
  document.getElementById('outcome')?.replaceChildren(...(shown ? [shown] : []));
  const fold = document.getElementById('answers');
  if (fold) {
    fold.firstElementChild.hidden = !state.result; // the line that opens the card is there while a plan is under it
    if (!state.result) fold.open = true; // and a card with no plan is open: the reader is back at it
  }
  if (state.result) markSources(shown);
  drawReply(); // a reply of the copilot's goes with the plan it was asked under
  drawSteps();
  syncExtras();
  syncListen(); // the buttons in the plan and on a question, and the bar's, as the browser's voices allow
  keepNow(); // the tab's note follows what the page shows (every drawing ends here)
}

// The daily check of the sources (app/readcheck.py): when the server has it, each source line of the plan says when its file was last checked. The code (static/sources.js) comes only then, and
// the plan stands without stamps while it comes, or if it never does.
let sources = null;
async function markSources(plan) {
  if (!state.features.checks) return;
  try {
    sources ??= await import('./sources.js');
    await sources.mark(plan, state.lang);
  } catch { /* no stamps */ }
}

// The same stamps under the passages an answer quotes, wherever one stands (the question box, the letter box): from the one ask the plan's stamps use. With no passage on the page nothing
// is loaded or asked; the language is taken when the stamps are written, as the page may have been drawn again meanwhile.
// "How it works" ends with the list of every source and the day it was last checked, put there when the summary is pressed to open it (not before: a first visit that does not open
// it asks for nothing and loads nothing). On a server without checks, or when the checks cannot be had, it stays as it was.
async function listSources(e) {
  const host = e.currentTarget.parentElement;
  if (host.open || !state.features.checks) return; // pressed to fold it up, or there is nothing to say
  try {
    sources ??= await import('./sources.js');
    await sources.standing(host, () => state.lang);
  } catch { /* the page stands as it was */ }
}

async function stampAnswers() {
  if (!state.features.checks || !document.querySelector('figcaption[data-passage]')) return;
  try {
    sources ??= await import('./sources.js');
    await sources.stamp(document.getElementById('main'), () => state.lang);
  } catch { /* no stamps */ }
}

// Where the reader is, as the three circles of the steps in the bar, each with its word under it ("Questions", "Check", "Plan"): the steps behind them are done, theirs is marked (to a screen reader as well), the rest are ahead. The words
// box is the first step, a card the second, a plan the third. A changed answer takes the plan away, and the reader is back at the card. A question about the documents is no step: its box is under the plan, and asking moves nobody.
// A step whose heading is on the page is a button that takes the reader to it (back to an earlier step, or on to a later one); a step not on the page yet is only a drawing. The word is also the step's name for a screen reader, so that what is read out is what is seen.
const STEP_HEADS = ['intake-h', 'card-h', 'result-h'];
const STEP_SHORT = ['steps.intake', 'steps.card', 'steps.result'];
function drawSteps() {
  const now = state.result ? 2 : state.values ? 1 : 0;
  fill(document.getElementById('steps'), STEPS.map((name, i) => {
    const word = t(STEP_SHORT[i], state.lang);
    const named = { 'aria-label': word, 'aria-current': i === now && 'step' };
    const circle = [h('span', { class: 'dot' }, icon(name)), h('span', { class: 'word' }, word)];
    return h('li', { 'data-state': i < now ? 'done' : i === now ? 'now' : 'next' },
      document.getElementById(STEP_HEADS[i])
        ? h('button', { type: 'button', ...named, onclick: () => goToStep(STEP_HEADS[i]) }, circle)
        : h('span', { class: 'part', role: 'img', ...named }, circle));
  }));
}

// Nothing is asked of the server and nothing changes but where the reader is: the step they have reached is what they have done, not where they are looking. The style sheet
// keeps the heading clear of the bar.
function goToStep(id) {
  const head = document.getElementById(id);
  if (!head) return; // a step button is drawn only for a heading that is there, and drawn again when the page changes; this is for the moment between
  head.scrollIntoView({ block: 'start' });
  head.focus({ preventScroll: true });
}

// The page keeps clear of the bar when it is stuck at the top (style.css, scroll-padding-top), and the bar is as tall as it wraps: a narrow window, the Listen button, larger text.
// So the style sheet is told how tall it is now. A script sets a property of the page's style; that is not an inline style, which the page's policy forbids.
function keepClearOfBar() {
  if (!window.ResizeObserver) return; // the style sheet's own guess (style.css) stands
  const bar = document.getElementById('bar');
  new ResizeObserver(() => document.documentElement.style.setProperty('--bar-height', `${bar.getBoundingClientRect().height}px`)).observe(bar);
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
const spoken = (e) => (typeof e.detail?.text === 'string' ? e.detail.text.trim() : '');
function heard(e) {
  const said = spoken(e);
  if (!said) return;
  state.text = state.text.trim() ? `${state.text.trimEnd()}\n\n${said}` : said;
  const box = document.getElementById('situation');
  box.value = state.text;
  box.focus();
}

// What the voice control beside the question heard goes into the question box as typing does: after what is there, with a single space (a question is a line, not paragraphs), an answer on the page is taken away
// (and a question still being looked up is let go of), and the reader is taken to the box to check it. Nothing is sent until they press Ask.
function heardInQuestion(e) {
  const said = spoken(e);
  if (!said) return;
  state.question = state.question.trim() ? `${state.question.trimEnd()} ${said}` : said;
  const box = document.getElementById('question');
  box.value = state.question;
  forgetAnswer();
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

// The card as the reader has it now, what they changed on it included, goes into state before the page is drawn anew (another language): drawn again,
// it has their answers. The words written behind an answer that was changed are dropped for good (see setLanguage). A page with no card on it leaves state as it is.
function takeCard() {
  const form = document.getElementById('card');
  if (!form) return;
  const changed = new Set([...form.querySelectorAll('[data-pointer][hidden]')].map((q) => q.dataset.pointer));
  state.values = valuesFromFormData(new FormData(form));
  state.evidence = Object.fromEntries(Object.entries(state.evidence).filter(([pointer]) => !changed.has(pointer))); // a new object: the old one is the example's
}

// A phone buzzes once, briefly, when a wait ends, whether what the reader asked for has come or has failed: feedback for a reader who is looking away (the screen says which). What the page says
// on the spot, with no wait to end (a box with nothing written, a tick not given, an amount that is not a number), buzzes nothing, and there is no pattern of several buzzes: to a reader who is
// already anxious it feels like an alarm, and the screen says what went wrong anyway. A browser with no way to buzz (an iPhone, a computer) does nothing, and there is no sound.
const buzz = () => navigator.vibrate?.([60]);

// A press that would send words to the AI service before the box under their notice is ticked sends nothing and changes nothing (consent.js): the box says why and takes the focus, and the phone
// buzzes nothing (the page answers on the spot, with no wait to end). What was written stays where it is.
function unagreed(where) {
  needed(where, state.lang);
}

// What went wrong is said where the plan would go. The phone buzzes when a wait ended in it (waited); what the page says on the spot (an amount that is not a number) buzzes nothing.
function show(problem, waited = true) {
  Object.assign(state, { problem, result: null });
  drawOutcome();
  document.getElementById('problem-h').focus();
  if (waited) buzz();
}

// The words go to the server to be read into a draft of the card; the server decides what it will read and what it could not match. A text it
// refuses, or cannot read, leaves the card as it was and says so where the plan would go. The words stay in their box either way. Pressing
// again while they are being read sends nothing more.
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
  state.ticked.clear();
  draw();
  document.getElementById('card-h').focus();
  buzz();
}

// A box over the page: it is a dialog, so the browser holds the page still behind it, keeps Tab inside it and lets Escape close it. When it closes the reader is put back
// on the button they pressed, found again by its id because the page may have been drawn again while the box was open (a reading that finished, a language switch).
// Gives what the box was closed with (its returnValue, "" for Escape).
function modal(opener, dialog) {
  const back = opener.id;
  return new Promise((resolve) => {
    dialog.addEventListener('close', () => {
      dialog.remove();
      document.getElementById(back)?.focus();
      resolve(dialog.returnValue);
    });
    document.body.append(dialog);
    dialog.showModal();
  });
}

// What is asked before something the reader wrote or answered is thrown away. The answer that loses nothing comes first, has the focus and is what Escape means.
// Gives true only for the answer that throws it away.
// ponytail: a browser without <dialog> (before Safari 15.4) is asked with its own confirm box, whose buttons are the browser's words, not the page's.
function sure(opener, question, yes) {
  const say = (key) => t(key, state.lang);
  const dialog = h('dialog', { id: 'confirm', 'aria-labelledby': 'confirm-q' },
    h('p', { id: 'confirm-q' }, say(question)),
    h('div', { class: 'actions' },
      h('button', { type: 'button', id: 'confirm-keep', class: 'primary', autofocus: true, onclick: () => dialog.close('keep') }, say('confirm.keep')),
      h('button', { type: 'button', id: 'confirm-yes', onclick: () => dialog.close('yes') }, say(yes))));
  if (!dialog.showModal) return Promise.resolve(confirm(say(question)));
  return modal(opener, dialog).then((answer) => answer === 'yes');
}

// "Help": what the page is for and its three steps, in the page's own words, and how to begin again, with the button for it ("Start again", as at the end of the page: it closes Help and then does what that one does). It explains this page and sends the reader nowhere: the documents
// the page rests on name no helpline, so none is given. The reader starts at its heading, and closing it (button or Escape) puts them back on the button they pressed.
// ponytail: a browser without <dialog> is told the same words in its own box.
const STEP_HEADINGS = ['intake.heading', 'card.heading', 'result.heading'];
function help(e) {
  const say = (key, vars) => t(key, state.lang, vars);
  const [privacy, again] = [`${say('app.notice.privacy')} ${say('app.nosave')}`, say('help.again', { button: say('bar.home') })];
  const dialog = h('dialog', { id: 'help', 'aria-labelledby': 'help-h' },
    h('h2', { id: 'help-h', tabindex: -1 }, say('help.title')),
    h('p', null, say('app.purpose')),
    h('p', null, say('help.steps')),
    h('ol', { class: 'steps' }, STEPS.map((name, i) => h('li', null, icon(name), say(STEP_HEADINGS[i])))),
    h('p', null, say('help.circles')),
    h('p', null, privacy),
    h('p', null, again),
    h('div', { class: 'actions' },
      h('button', { type: 'button', id: 'help-close', class: 'primary', onclick: () => dialog.close() }, say('help.close')),
      h('button', { type: 'button', id: 'help-again', onclick: () => dialog.close('again') }, icon('nav.home'), say('bar.home'))));
  if (!dialog.showModal) return alert([say('help.title'), say('app.purpose'), say('help.steps'), ...STEP_HEADINGS.map((key, i) => `${i + 1}. ${say(key)}`), say('help.circles'), privacy, again].join('\n\n'));
  const opener = e.currentTarget; // the button the reader pressed: Help gives the focus back to it, and so does the question that "Start again" may ask
  modal(opener, dialog).then((closedWith) => closedWith === 'again' && home({ currentTarget: opener }));
  document.getElementById('help-h').focus();
}

// "Start again", at the end of the page and in Help. A page with something on it that the reader wrote or answered asks first, as the card's own "Clear everything and start again" does (so does a letter box with a letter written or read in it);
// a page with nothing on it has nothing to lose, so nothing is asked and the reader is only taken to the top (a letter box open with nothing in it but a bank is closed, and the bank forgotten with it).
function home(e) {
  const answered = state.flow && Object.keys(state.flow.answered).length > 0;
  const lettered = state.letter && (state.letter.draft.trim() || state.letter.result); // the bank chosen alone is nothing to lose
  if (state.text.trim() || state.values || state.question.trim() || answered || lettered) return startAgain(e);
  if (state.flow || state.typing || state.letter) { // nothing answered, nothing to lose
    Object.assign(state, { flow: null, typing: false, letter: null });
    quiet = true; // nothing was lost: the first screen takes the place of the step the reader is on
    draw();
    quiet = false;
  }
  scrollTo(0, 0);
  document.getElementById('main').focus({ preventScroll: true });
}

// "Listen", for a reader who reads little: the page's own fixed texts read aloud in the browser's own voice (speechSynthesis). Nothing is asked of the server for it. A button in the bar reads the
// screen's own words (keysFor in listen.js; a question with its answers has its own; the letter box has none, being a box to write in), one on each question reads the same, and one under the title of each account of a plan
// reads that account alone: its route and the names of its documents (planLines). What the reader wrote, an answer, a source, a note and a condition are never read. An account comes from the
// reader's own case, and an online voice may send its words to its maker's speech service (the privacy page says so), so an account is read only by a voice kept on the device, and has no button where there is none.
// A button is there only while the browser has a voice that will read it (and, for Hindi, once the Hindi has been reviewed); a browser with none gets the page as it was. While a reading is on, its button says Stop.
// listenRun counts the readings begun and stopped: the browser reports a reading it was told to cancel only afterwards, and that word must not end the next reading.
// listenHeld keeps the utterances until they are done, as a browser may stop speaking one that nothing holds any more.
let listenRun = 0;
let listenWho = null; // what is being read: null, 'page' (the screen's own words: the bar's button and a question's are one reading) or 'plan-<i>' (an account)
let listenHeld = [];
const synth = () => globalThis.speechSynthesis;
const voiceFrom = (who) => voiceFor(state.lang, synth()?.getVoices?.() ?? [], HINDI_REVIEWED, who.startsWith('plan-'));

function stopListening() {
  listenRun++;
  if (listenWho === null) return;
  listenWho = null;
  listenHeld = [];
  synth().cancel();
}

// Each button says what it does: Stop on the one whose reading is on, Listen on the others. One that is hidden (no voice for it) has nothing in it.
function paintListen() {
  for (const b of document.querySelectorAll('[data-listen]:not([hidden])')) {
    const on = b.dataset.listen === listenWho;
    b.replaceChildren(icon(on ? 'nav.stop' : 'nav.listen'), t(on ? 'bar.stop' : 'bar.listen', state.lang));
  }
}

// What a reading says, in the order the screen has it.
function linesFor(who) {
  if (who.startsWith('plan-')) {
    const i = Number(who.slice(5));
    return planLines(resultView(state.result, state.lang, state.docInfo).plans[i], i + 1, state.lang);
  }
  if (state.flow) return flowView.lines(state.flow, state.lang);
  return keysFor(state.values ? 'card' : state.typing ? 'typing' : 'first', { words: Boolean(state.features.intake), sample: state.sample, folded: Boolean(state.result) }).map((key) => t(key, state.lang));
}

function listen(who) {
  const was = listenWho;
  stopListening(); // the reading that is on is stopped, whichever button was pressed: a second press on its own button is the end of it
  if (was === who) return paintListen();
  const voice = voiceFrom(who);
  if (!voice) return syncListen(); // the voice went and the page was not told
  const mine = ++listenRun;
  listenWho = who;
  const lines = linesFor(who);
  listenHeld = lines.map((line, i) => {
    const u = new SpeechSynthesisUtterance(line);
    u.voice = voice;
    u.lang = voice.lang;
    u.onend = () => {
      if (mine !== listenRun || i < lines.length - 1) return;
      listenWho = null;
      listenHeld = [];
      paintListen();
    };
    u.onerror = () => {
      if (mine !== listenRun) return;
      stopListening();
      paintListen();
    };
    return u;
  });
  listenHeld.forEach((u) => synth().speak(u));
  paintListen();
}

// The buttons follow the voices, in place so the others are not touched: the bar's is put in when the browser has a voice for the page's language and taken out when it has not; the ones on a question and
// under an account are on the page already, hidden, and shown while there is a voice for them. A reading whose voice has gone is stopped. Run at the end of each drawing and whenever the browser says its voices
// have changed, as they may load after the page.
function syncListen() {
  if (listenWho !== null && !voiceFrom(listenWho)) stopListening();
  const here = document.getElementById('bar-listen');
  if (!voiceFrom('page')) here?.remove();
  else if (!here) document.getElementById('bar').insertBefore(h('button', { type: 'button', id: 'bar-listen', 'data-listen': 'page' }), document.getElementById('steps'));
  for (const b of document.querySelectorAll('[data-listen]')) b.hidden = !voiceFrom(b.dataset.listen);
  paintListen();
}

// A press on a Listen button, wherever it is (the page is drawn anew often, and each drawing makes its buttons afresh).
document.addEventListener('click', (e) => {
  const b = e.target.closest?.('[data-listen]');
  if (b) listen(b.dataset.listen);
});

// A press on the voice control (the microphone) ends a reading: the microphone would hear the page. In the capture phase, so nothing in the control can stop it first.
document.addEventListener('click', (e) => {
  if (listenWho === null || !e.target.closest?.('voice-input')) return;
  stopListening();
  paintListen();
}, true);

// The buttons of the first screens. They are on the page only while there is no card (a card takes the first screen's place), so there is no answer of the reader's own to replace and nothing is asked first.
// Words are sent only once the box under their notice is ticked: until then nothing is sent and nothing changes.
const fillIn = { read, sample: useSample, pictures: startPictures, words: openTyping };
function press(name) {
  if (name === 'read' && state.reading) return;
  if (name === 'read' && !agreed()) return unagreed('situation');
  fillIn[name]();
}

// "Clear everything and start again": the tab's note is taken away (and the page, which says once more what it holds on its way out, is told not to bring it back), then the page is loaded anew, in the
// language it is in. That clears what the extras hold as well. It asks first, even of a card nobody changed: the reader put that card there.
async function startAgain(e) {
  if (!(await sure(e.currentTarget, 'confirm.clear', 'card.reset'))) return;
  keep.clear();
  location.assign(`${location.pathname}?lang=${state.lang}`);
}

// While a question is looked up, or while the case copilot is asked about it, the page says so and the button asks for nothing more: marked busy, not disabled, like the others, so it keeps the
// focus the press gave it. The line is a status region that is on the page empty from the start, which is what lets a screen reader announce it; once the copilot's reply is under the answer it says where.
const looking = () => state.copilot !== null && state.copilot.turn === null;
function drawAsking() {
  const button = document.getElementById('ask-send');
  if (state.asking || looking()) button?.setAttribute('aria-disabled', 'true');
  else button?.removeAttribute('aria-disabled');
  const line = document.getElementById('asking');
  if (line) line.textContent = state.asking ? t('ask.working', state.lang) : looking() ? copilotPage.line('waiting', state.lang) : state.copilot ? copilotPage.line('answered', state.lang) : '';
}

// What the server last answered is drawn in the slot under the question, in the page's language.
function drawAnswer() {
  document.getElementById('answer-slot')?.replaceChildren(...(state.answer ? [renderAnswer(state.answer, state.lang)] : []));
  stampAnswers(); // every drawing of the page ends here, so the letter box's answers drawn again (another language) are stamped too
  drawReply();
}

// What the case copilot gave is drawn in the slot under that, as its own panel draws a turn, in the page's language. It is for the plan it was asked under: a plan that goes or is made anew
// (every such change ends in drawOutcome) takes the reply away, and a reply still being waited for is let go of: what comes back is not drawn.
function drawReply() {
  if (state.copilot && state.copilot.plan !== state.result) state.copilot = null;
  const turn = state.copilot?.turn ?? null;
  document.getElementById('reply-slot')?.replaceChildren(...(turn ? [h('ol', { class: 'cc-turns' }, copilotPage.turnBlock(turn, state.lang))] : []));
  drawAsking();
}

// An answer is only for the question it was found for, so changing the question takes it away, and lets go of one still being looked up (and of the copilot's reply, or its wait).
function forgetAnswer() {
  askRun++;
  Object.assign(state, { asking: false, answer: null, copilot: null });
  drawAnswer();
}

// The question goes to the server, which picks the passages of the documents that match it; the page shows them as the documents word them, or says
// that the documents do not say, or says what went wrong. The question stays in its box either way. Pressing again while it is looked up, or while the copilot is asked, sends nothing more.
async function ask() {
  if (state.asking || looking()) return;
  if (!agreed()) return unagreed('question');
  const mine = ++askRun;
  const question = state.question;
  Object.assign(state, { asking: true, answer: null, copilot: null });
  drawAnswer();
  const res = await post(fetch, '/api/ask', { question });
  if (mine !== askRun) return;
  Object.assign(state, { asking: false, answer: res });
  drawAnswer();
  document.getElementById('answer-h')?.focus();
  buzz();
  if (copilotPage && state.result && res.ok && res.data.passages.length === 0) await askCopilot(question);
}

// A question the documents do not answer, asked under a plan, goes on to the case copilot (extras/copilot): it picks the answers on the card that the question is about, the rules work out what
// would change, and it says so in a few words. The refusal stays on the page, and so does the reader's place; the reply comes under it, and every failure (no tick any more, nothing to show, the server
// refusing, no answer in time) leaves the refusal as it was. The tick is the reader's one: it is read again here, and the case goes with the question and nothing else.
async function askCopilot(question) {
  const mine = (state.copilot = { plan: state.result, turn: null });
  drawReply();
  const send = async (body) => {
    const res = await post(fetch, '/api/copilot', body, copilotPage.waitMs);
    return { status: res.ok ? 200 : res.status ?? 0, body: res.ok ? res.data : null };
  };
  let turn = null;
  try {
    turn = await copilotPage.ask({ case: state.case, question, lang: state.lang, agreed: agreed() }, send);
  } catch { /* the refusal stands; a button left busy would be worse than a reply left out */ }
  if (state.copilot !== mine) return; // the question or the plan changed meanwhile
  if (turn) mine.turn = turn;
  else state.copilot = null;
  drawReply();
}

// The card goes to the server as a draft, comes back as a case, and the case is routed; the server decides each step. Amounts the card
// itself would not send are said so here, and nothing is sent.
async function submit(e) {
  e.preventDefault();
  if (state.working) return;
  const { draft, errors } = buildDraft(valuesFromFormData(new FormData(e.target)));
  if (errors) return show({ slug: 'amounts', amounts: errors }, false);
  return askPlan(draft);
}

// The same two steps for a draft. again is a plan asked for anew after the tab was loaded again (the tab's note holds the answers, never the plan): the reader pressed nothing, so the phone does not buzz.
async function askPlan(draft, again = false) {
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
    const fold = document.getElementById('answers');
    if (fold) fold.open = false; // the card folds to its line, so the plan starts at the top
    goToStep('result-h');
    if (!again) buzz();
  } finally {
    if (mine === run) {
      state.working = false;
      drawWorking();
    }
  }
}

// The reader picks the other language, by a tile on the first screen or by the small choice in the band: the page is drawn again in it, the address says it (?lang=), and the reader stays on
// the control they used. What was typed, every answer on the card and a plan or message already shown
// stay, and a plan still being asked for is not let go of (no answer has changed, so it arrives, in the new language). The words written behind an
// answer that was changed are dropped for good: the card drawn again takes the answers on it as the ones written, and would bring those words back.
// ponytail: an answer changed, then put back to the original after a switch, does not get its words back; it never shows a quote that is not true.
function setLanguage(lang, focus) {
  if (!LANGS.includes(lang)) return;
  takeCard();
  state.lang = lang;
  sayLang();
  draw();
  document.getElementById(focus).focus(); // the control was drawn again with the page
}
const switchLanguage = (e) => setLanguage(e.target.value, 'lang');

function draw() {
  stopListening(); // a reading is of the page as it was: a new drawing (another language, an example put in) ends it
  const { lang, features } = state;
  const say = (key, vars) => t(key, lang, vars);
  const switchedOff = (key) => say(state.offline ? 'error.network' : key); // the words for a part that is not there: with no connection, that is the reason, not a switch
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

  // The bar under the heading (index.html has its place): one slim row in reach from every part of the page. Help is a button, a drawing and its word (Listen after it, when the browser has a voice: syncListen, at the end
  // of drawOutcome), and then the three steps, each a circle with its word under it (drawSteps). "Start again" is not in it: it is the first thing in the footer, at the end of the page, and in Help.
  const bar = document.getElementById('bar');
  bar.setAttribute('aria-label', say('bar.label'));
  fill(bar,
    h('button', { type: 'button', id: 'bar-help', onclick: help }, icon('nav.help'), say('bar.help')),
    h('ol', { id: 'steps', role: 'list', 'aria-label': say('steps.label') }));

  if (state.flow) fill(document.getElementById('main'), flowView.view(state.flow, { lang, moved: () => flowMoved(true), finished: endPictures, back: goBack }));
  else fill(document.getElementById('main'),
    !state.values && (state.typing ? typingScreen(lang, features, situation) : firstScreen(lang, features)),
    state.values && h('section', { 'aria-labelledby': 'card-h' },
      h('h2', { id: 'card-h', class: 'step', tabindex: -1 }, icon('step.details'), say('card.heading')),
      state.sample && h('p', { class: 'notice' }, say('sample.note')),
      state.notices.length > 0 && h('section', { id: 'notices', class: 'notice', 'aria-labelledby': 'notices-h' },
        h('h3', { id: 'notices-h' }, say('notices.heading')),
        h('ul', null, state.notices.map((n) => h('li', null, say(`notice.${n.kind}`))))),
      // Under a plan the card is folded to one line, "Your answers (change)", so the plan starts at the top; with no plan the line is gone and the card is open (drawOutcome keeps the two in step).
      h('details', { id: 'answers', open: !state.result },
        h('summary', { hidden: !state.result }, say('card.answers')),
        // The card's picture (static/art-docs.webp, no words in it): for the eye only, asked for when the open card is about to show, and gone if it does not come. Its address and size are the table's
        // (pictures.js, ART.docs), written out here so that the first visit does not fetch the questions' file for it.
        h('img', { class: 'art', src: '/static/art-docs.webp', width: 145, height: 128, alt: '', loading: 'lazy', decoding: 'async', onerror: (e) => e.target.remove() }),
        h('p', { class: 'hint' }, say('card.hint')),
        cardForm({ values: state.values, evidence: state.evidence, lang, onsubmit: submit, oninput: forget, onclear: startAgain })),
      h('p', { id: 'working', role: 'status', class: 'working' })),
    h('div', { id: 'outcome' }),
    Object.keys(extras).length > 0 && h('div', { id: 'extras' }, Object.values(extras)),
    h('section', { 'aria-labelledby': 'ask-h' },
      h('h2', { id: 'ask-h', tabindex: -1 }, say('ask.heading')),
      features.ask
        ? [h('label', { for: 'question' }, say('ask.label')),
          h('p', { id: 'question-hint', class: 'hint' }, say('ask.hint')),
          question,
          h('p', { id: 'question-ai', class: 'hint' }, say('ask.ai'), copilotPage && ` ${copilotPage.line('ai', lang)}`), // with the copilot on the page, what else goes with a question is said here too
          consentBox(lang, 'question', 'question-ai'),
          features.voice && h('voice-input', { id: 'ask-voice', lang, 'onvoice-transcript': heardInQuestion }),
          h('div', { class: 'actions' }, h('button', { type: 'button', id: 'ask-send', class: 'primary', onclick: ask }, say('ask.send'))),
          h('p', { id: 'asking', role: 'status', class: 'working' }),
          h('div', { id: 'answer-slot' }),
          h('div', { id: 'reply-slot' }),
          features.decode && letterBox(lang)]
        : h('p', null, switchedOff('error.ask_unavailable'))));
  drawOutcome();
  drawWorking();
  drawReading();
  drawAnswer();

  // "Start again" is the first thing in the footer, on every screen: a reader who has come to the end of the page finds it there, and Help has it too. The privacy page opens in a new tab so a card being filled in is not
  // lost; the address carries the language, which the tab's note does not.
  document.getElementById('foot').replaceChildren(
    h('div', { class: 'actions' }, h('button', { type: 'button', id: 'again', onclick: home }, icon('nav.home'), say('bar.home'))),
    h('p', null, say('app.notice.affiliation')),
    h('p', null, h('a', { href: `/privacy?lang=${lang}`, target: '_blank', rel: 'noopener noreferrer' }, say('app.privacy_link'))));
  mark();
}

// The first screen: the language in two big tiles, each in its own words (the pressed one is the page's), what the page is for in one line, the notice that this is a guide, and the two ways in: the
// questions (the big button) and, when a model reads words, the words. How the plan is made is folded under "How it works", with the example.
function firstScreen(lang, features) {
  const say = (key) => t(key, lang);
  return [
    h('div', { id: 'tiles', role: 'group', 'aria-label': say('lang.label') },
      LANGS.map((code) => h('button', { type: 'button', id: `lang-${code}`, lang: code, 'aria-pressed': String(code === lang), onclick: () => setLanguage(code, `lang-${code}`) }, LANG_NAMES[code]))),
    h('p', { class: 'lead' }, say('start.line')),
    h('p', { class: 'notice' }, say('app.notice.guide')),
    h('button', { type: 'button', id: 'pictures', class: 'primary', onclick: () => press('pictures') }, icon('nav.pictures'), say('flow.start')),
    features.intake && h('button', { type: 'button', id: 'words', onclick: () => press('words') }, say('start.words')),
    h('details', { id: 'more' },
      h('summary', { onclick: listSources }, say('start.more')),
      h('p', null, say('app.how')),
      h('button', { type: 'button', id: 'sample', onclick: () => press('sample') }, say('intake.sample')))];
}

// The box for the words, on a screen of its own: what not to type, the box, the notice that the words go to an AI service and the tick under it, the voice control when there is one, and the two
// buttons. Only reached from a button that is drawn when a model reads words.
function typingScreen(lang, features, situation) {
  const say = (key) => t(key, lang);
  return h('section', { 'aria-labelledby': 'intake-h' },
    h('h2', { id: 'intake-h', class: 'step', tabindex: -1 }, icon('step.describe'), say('intake.heading')),
    h('p', null, say('app.notice.privacy'), ' ', say('app.nosave')),
    h('label', { for: 'situation' }, say('intake.label')),
    h('p', { id: 'situation-hint', class: 'hint' }, say('intake.hint')),
    situation,
    h('p', { id: 'situation-ai', class: 'hint' }, say('intake.ai')),
    consentBox(lang, 'situation', 'situation-ai'),
    features.voice && h('voice-input', { lang, 'onvoice-transcript': heard }),
    h('div', { class: 'actions' },
      h('button', { type: 'button', id: 'read', class: 'primary', onclick: () => press('read') }, say('intake.read')),
      h('button', { type: 'button', id: 'typing-back', onclick: goBack }, say('flow.back'))),
    h('p', { id: 'reading', role: 'status', class: 'working' }));
}

// What the tab keeps (keep.js): the reader's answers and their ticks, so that a tab a phone loads again (after a trip to another app) comes back to where it was. One note, in one of three shapes with the same
// five parts: the questions as they stand ('q'), the card ('card'), the card with a plan ('plan': the plan is asked for again from the answers, it is not kept). The questions, the card and the ticks pass the
// cleaners of flow.js, card.js and keep.js on the way in and on the way out, so no word of the reader's (an amount box with a sentence in it) is in the note, and a note put there by hand comes back as no more
// than the card can hold. Never in it: the words typed to describe the case, the quotes read from them, a question, a letter, and the example (it is nobody's case).
function snapshot() {
  if (state.sample) return null;
  const ticked = [...state.ticked];
  if (state.flow) {
    const flow = flowView.revive(state.flow);
    return flow && Object.keys(flow.answered).length > 0 ? { at: 'q', flow, values: null, notices: [], ticked } : null; // nothing answered is nothing to come back to
  }
  if (!state.values) return null; // the first screen and the box for the words
  const form = document.getElementById('card'); // the card as it stands on the page; with none drawn, the card in state
  return { at: state.result || state.working ? 'plan' : 'card', flow: lastFlow && flowView.revive(lastFlow), notices: state.notices.map((n) => n.kind), ticked,
    values: cleanValues(form ? valuesFromFormData(new FormData(form)) : state.values) };
}

function keepNow() {
  let note = null;
  try { note = snapshot(); } catch { /* a note that cannot be made is no note: the page goes on without one */ }
  keep.save(note);
}

// The tab's note put back before the first drawing: the questions as they were, the card, or the card with its plan asked for again. Gives the draft of that plan, or null. A note that is not usable, or whose
// code for the questions cannot be had, leaves the first screen (and the first drawing takes the note away).
async function restore() {
  try {
    const note = keep.load();
    if (!note || !['q', 'card', 'plan'].includes(note.at)) return null;
    const values = note.at === 'q' ? null : cleanValues(note.values);
    if (note.at !== 'q' && !values) return null;
    if ((note.at === 'q' || note.flow) && !(await loadFlowView())) return null;
    const flow = note.flow ? flowView.revive(note.flow) : null;
    if (note.at === 'q' && !flow) return null;
    const notices = [...new Set(Array.isArray(note.notices) ? note.notices : [])].filter((kind) => typeof kind === 'string' && has(`notice.${kind}`)).map((kind) => ({ kind }));
    const built = note.at === 'plan' ? buildDraft(values) : null;
    keep.cleanTicks(note.ticked).forEach((key) => state.ticked.add(key));
    if (note.at === 'q') state.flow = flow;
    else Object.assign(state, { values, notices });
    lastFlow = note.at === 'q' ? null : flow;
    return built?.draft ?? null;
  } catch {
    return null;
  }
}

async function boot() {
  const [features, docInfo] = await Promise.all([get(fetch, '/api/features'), get(fetch, '/api/doc-info')]);
  if (features.ok) state.features = await loadExtras(features.data);
  if (state.features.copilot) copilotPage = await import('/static/extras/copilot/case-copilot.js').then((m) => m.forPage ?? null, () => null); // the file loadExtras has just fetched: no second request
  state.offline = !features.ok && features.slug === 'network';
  if (docInfo.ok) state.docInfo = docInfo.data;
  // The page watch (app/watch.py) takes a few seconds when the server has to ask for a fresh reading, so it is asked for once now, and not waited for: a plan is not held up by it.
  // ponytail: a plan drawn before the answer arrives has no line until it is drawn again (a new language, a new plan); no redraw on arrival, which would take the focus from the reader.
  if (state.features.freshness) get(fetch, '/api/freshness', 8000).then((res) => { state.fresh = res.ok ? res.data.banks ?? null : null; });
  extras = Object.fromEntries(['counter_sheet', 'gather'].filter((name) => state.features[name]).map((name) => [name, document.createElement(TAG[name])]));
  if (extras.gather) extras.gather.icon = icon; // the list draws each document with the page's own drawings
  const plan = await restore(); // what the tab kept, back in state; null, or the draft of the plan to be asked for again
  if (plan) askPlan(plan, true); // before the first drawing, so that the note it makes says there is a plan
  if (state.flow) flowMoved(); // the reader is put on their question, as when they come to one
  else {
    draw();
    if (state.values) document.getElementById('card-h').focus();
  }
  quiet = false;
  keepClearOfBar();
  synth()?.addEventListener?.('voiceschanged', syncListen); // after the first draw, which is what asks the browser for its voices
  document.getElementById('main').removeAttribute('aria-busy');
  // The note is said again when the reader leaves a tick or an answer on the card (every drawing says it for the rest), and last of all when the page goes out of sight: a trip to another app, a reload, a close.
  // That is the moment for an amount that was typed and not left, which is on the page and nowhere else. Set up only now, so that a page still being put back does not say it holds nothing.
  document.addEventListener('change', keepNow);
  document.addEventListener('visibilitychange', () => document.visibilityState === 'hidden' && keepNow());
  addEventListener('pagehide', keepNow);
}

boot();

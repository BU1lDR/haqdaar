// The Listen button's parts that need no page: what is read aloud, and which of the browser's own voices reads it (speechSynthesis; app.js does the rest).
// Nothing is asked of any service of ours for it. What is read is the page's own fixed texts, a question with its answers (flow-view.js), and, one account at a time, the route and
// the documents of a plan, by the names the page itself gives them. Never what a person wrote, an answer to a question, a source, a note or a condition: those are for the eyes.
import { t } from './strings.js';

// The fixed texts of each screen that is not a question, the Chat or a letter, in the order the screen shows them. The first: what the page is for, that it is a guide, the way in by
// questions and, when the page has that button, the way in by words. The box for words: its heading, the notices that nothing is kept and that the words go to an AI service, the box's
// label and hint, and the tick under it. The card: its heading and hint (not the hint under a plan: the card is folded to one line there, and the hint is not on the screen) and, when it is the made-up example, the note that says so.
// A change here is a change to what the page says aloud: the Hindi of each line has to be reviewed first (voiceFor holds Hindi back until strings.js says it has been).
export const keysFor = (screen, { words = false, sample = false, folded = false } = {}) => ({
  first: ['start.line', 'app.notice.guide', 'flow.start', ...(words ? ['start.words'] : [])],
  typing: ['intake.heading', 'app.notice.privacy', 'app.nosave', 'intake.label', 'intake.hint', 'intake.ai', 'consent.label'],
  card: ['card.heading', ...(folded ? [] : ['card.hint']), ...(sample ? ['sample.note'] : [])],
})[screen];

// One account of a plan as the lines to read: its title (the number it has on the page), then each way the claim could go with its documents under the page's own headings, one of several
// and the sets of which one is added included. The documents are our plain names for them, not the bank's own (those are English on a Hindi page). No source, note, condition, limit or date.
export function planLines(plan, n, lang) {
  const say = (key, vars) => t(key, lang, vars);
  const documents = (groups) => groups.flatMap((g) => [say(`need.${g.need}`), ...g.items.flatMap((it) => [...(it.anyOne ? [say('checklist.any_one')] : []), ...it.docs.map((d) => d.label.text)])]);
  const sets = (packages) => (packages.length === 0 ? [] : [say('branch.packages'), ...packages.flatMap((groups, k) => [say('branch.package', { n: k + 1 }), ...documents(groups)])]);
  return [say('plan.title', { n, bank: say(`opt.${plan.bank}`), kind: say(`kind.${plan.kind}`) }),
    ...plan.branches.flatMap((b) => [say(`route.${b.route}`), ...documents(b.needs), ...sets(b.packages)])];
}

// The language a voice speaks, as the browser writes it: "hi-IN", "hi_IN" (Android) or "hi".
const tag = (voice) => String(voice.lang ?? '').toLowerCase().replace('_', '-');

// The voice to read the page in, or null for none. It is one the browser lists for the language of the page. A voice on this device comes before an online one (some browsers send
// the words of an online voice to its maker's speech service, which the privacy page says), then a voice for India, then the browser's own order.
// `localOnly` takes an online voice out altogether: for what comes from the person's own case (a plan), whose words are not sent to anyone's speech service.
// Hindi is read only once its words have been reviewed (HINDI_REVIEWED in strings.js, handed in as `reviewed`).
export function voiceFor(lang, voices, reviewed, localOnly = false) {
  if (lang === 'hi' && !reviewed) return null;
  const rank = (voice) => (voice.localService ? 2 : 0) + (tag(voice).endsWith('-in') ? 1 : 0);
  return [...voices].filter((voice) => tag(voice).split('-')[0] === lang && (!localOnly || voice.localService)).sort((a, b) => rank(b) - rank(a))[0] ?? null;
}

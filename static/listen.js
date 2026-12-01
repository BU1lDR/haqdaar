// The Listen button's two parts that need no page: what is read aloud, and which of the browser's own voices reads it (speechSynthesis; app.js does the rest).
// Nothing is asked of any service of ours for it, and nothing a person wrote, no plan and no answer is ever read: only the page's own fixed texts.

// The fixed texts of the page, in the order the page shows them: what it is for, what it covers, how its lists are made, that it is not advice, the four steps (with the way to answer
// them in pictures), what to leave out.
// A change here is a change to what the page says aloud: the Hindi of each line has to be reviewed first (voiceFor holds Hindi back until strings.js says it has been).
export const LISTEN = ['app.purpose', 'app.scope', 'app.how', 'app.notice.guide', 'help.steps', 'intake.heading', 'flow.start', 'card.heading', 'result.heading', 'ask.heading', 'app.notice.privacy', 'app.nosave'];

// The language a voice speaks, as the browser writes it: "hi-IN", "hi_IN" (Android) or "hi".
const tag = (voice) => String(voice.lang ?? '').toLowerCase().replace('_', '-');

// The voice to read the page in, or null for none. It is one the browser lists for the language of the page. A voice on this device comes before an online one (some browsers send
// the words of an online voice to its maker's speech service, which the privacy page says), then a voice for India, then the browser's own order.
// Hindi is read only once its words have been reviewed (HINDI_REVIEWED in strings.js, handed in as `reviewed`).
export function voiceFor(lang, voices, reviewed) {
  if (lang === 'hi' && !reviewed) return null;
  const rank = (voice) => (voice.localService ? 2 : 0) + (tag(voice).endsWith('-in') ? 1 : 0);
  return [...voices].filter((voice) => tag(voice).split('-')[0] === lang).sort((a, b) => rank(b) - rank(a))[0] ?? null;
}

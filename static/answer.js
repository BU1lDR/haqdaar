// What the page puts where the answer to a question about the documents goes: the passages as the documents word them, each with where it comes
// from, or the plain statement that the documents do not say, or what went wrong. The passages are the server's, quoted from the documents, and are
// English: they are marked so. Every other word is the page's own (strings.js).
import { errorView } from './api.js';
import { MAX_TEXT } from './card.js';
import { h } from './dom.js';
import { t } from './strings.js';
import { fmtDate } from './view.js';

/** One passage as the documents word it, and under it where it comes from (a date only where there is one): `{citation, text}` as the server sends it.
 * The question box and the letter box both show a passage this way. The caption names the file and the passage it is for, so that the daily check
 * of the sources can put its stamp there (sources.js, as it does for a source line of a plan). */
export const passage = ({ citation: c, text }, lang) => h('figure', { class: 'passage' },
  h('blockquote', { lang: 'en' }, text),
  h('figcaption', { 'data-source': c.source, 'data-passage': c.passage_id }, t('ask.source', lang), ' ', h('span', { lang: 'en' }, `${c.source_title}, ${c.locator}`),
    c.as_of && ` (${t('dated.as_of', lang, { date: fmtDate(c.as_of, lang) })})`));

/** res: what api.js gave for /api/ask, either {ok: true, data: {passages}} or a refusal. The heading is what the reader is taken to.
 * id: the section's id (its heading's is `${id}-h`): the page has one answer, "answer"; the letter box has "letter-error" for a refusal.
 * max: the longest text the server takes where this refusal came from (a refusal for length says it): a question's, unless the letter box asks. */
export function renderAnswer(res, lang, id = 'answer', max = MAX_TEXT) {
  const say = (key, vars) => t(key, lang, vars);
  if (!res.ok) {
    const view = errorView(res);
    return h('section', { id, class: 'error', 'aria-labelledby': `${id}-h` },
      h('h3', { id: `${id}-h`, tabindex: -1 }, say(view.key)),
      view.reasonKey && h('p', null, say(view.reasonKey, { max })));
  }
  const { passages } = res.data;
  return h('section', { id, 'aria-labelledby': `${id}-h` },
    h('h3', { id: `${id}-h`, tabindex: -1 }, say(passages.length ? 'ask.found' : 'ask.none')),
    passages.length > 0 && lang === 'hi' && h('p', { class: 'notice' }, say('hindi.fallback')),
    passages.map((p) => passage(p, lang)));
}

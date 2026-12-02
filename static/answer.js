// What the page puts where the answer to a question about the documents goes: the passages as the documents word them, each with where it comes
// from, or the plain statement that the documents do not say, or what went wrong. The passages are the server's, quoted from the documents, and are
// English: they are marked so. Every other word is the page's own (strings.js).
import { errorView } from './api.js';
import { MAX_TEXT } from './card.js';
import { h } from './dom.js';
import { t } from './strings.js';
import { fmtDate } from './view.js';

/** res: what api.js gave for /api/ask, either {ok: true, data: {passages}} or a refusal. The heading is what the reader is taken to.
 * id: the section's id (its heading's is `${id}-h`): the page has one answer, "answer"; the chat has one for each question. */
export function renderAnswer(res, lang, id = 'answer') {
  const say = (key, vars) => t(key, lang, vars);
  if (!res.ok) {
    const view = errorView(res);
    return h('section', { id, class: 'error', 'aria-labelledby': `${id}-h` },
      h('h3', { id: `${id}-h`, tabindex: -1 }, say(view.key)),
      view.reasonKey && h('p', null, say(view.reasonKey, { max: MAX_TEXT })));
  }
  const { passages } = res.data;
  return h('section', { id, 'aria-labelledby': `${id}-h` },
    h('h3', { id: `${id}-h`, tabindex: -1 }, say(passages.length ? 'ask.found' : 'ask.none')),
    passages.length > 0 && lang === 'hi' && h('p', { class: 'notice' }, say('hindi.fallback')),
    passages.map(({ citation: c, text }) => h('figure', { class: 'passage' },
      h('blockquote', { lang: 'en' }, text),
      h('figcaption', null, say('ask.source'), ' ', h('span', { lang: 'en' }, `${c.source_title}, ${c.locator}`),
        c.as_of && ` (${say('dated.as_of', { date: fmtDate(c.as_of, lang) })})`))));
}

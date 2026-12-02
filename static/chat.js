// The separate Chat view as plain data: what is written, what was asked, what came back. The page (chat-view.js, app.js) draws it and sends the question.
// Nothing is kept past the page: the log lives in this object and nowhere else.

export const start = () => ({ open: false, log: [], draft: '', asking: false, error: null });

// What the server says to an empty question. A blank send is turned back here, because the server counts every request against the day's allowance, even a refused one.
const EMPTY = { ok: false, status: 422, slug: 'rejected', reason: 'empty' };

// The question to send (without the spaces round it), or null when there is nothing to send (nothing written, or an answer is still awaited).
// The words stay in the box until the answer is in, so a failure loses nothing.
export function sending(chat) {
  if (chat.asking) return null;
  const question = chat.draft.trim(); // trim() also strips the no-break space a phone's keyboard can type
  chat.error = question ? null : { ...EMPTY };
  chat.asking = question !== '';
  return question || null;
}

// An answer (also "the documents do not say") goes to the log and empties the box. A refusal or a failure is the error, and the box keeps its words.
export function answered(chat, question, res) {
  chat.asking = false;
  if (res.ok) {
    chat.log.push({ question, res });
    chat.draft = '';
    chat.error = null;
  } else chat.error = res;
}

// Words heard by the microphone join what is written, one space between.
export const heard = (draft, said) => (draft.trim() ? `${draft.trimEnd()} ${said}` : said);

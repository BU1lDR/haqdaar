// The separate Letter view as plain data: which bank, what is written, what came back. The page (letter-view.js, app.js) draws it and sends the letter.
// Nothing is kept past the page: it lives in this object and nowhere else.

export const MAX_LETTER = 4000; // the longest letter the server reads (decode/core.py MAX_LETTER); app/test_page_strings.py pins the two together

export const start = () => ({ open: false, bank: '', draft: '', reading: false, error: null, result: null });

// What the server says to a letter it cannot read. A blank send is turned back here, because the server counts every request against the day's allowance, even a refused one.
// A bank not chosen is the page's own refusal (the server would call it an invalid request, which says nothing a reader can use). The bank is asked for first: it is first on the page.
const turnedBack = (reason) => ({ ok: false, status: 422, slug: 'rejected', reason });

// What to send ({ letter, bank }, the letter without the spaces round it), or null when there is nothing to send (no bank, nothing written, or a reading is still awaited).
// The words stay in the box until the reading is in, so a failure loses nothing. Once a reading is sent the last one goes: it was for another letter.
export function sending(letter) {
  if (letter.reading) return null;
  const words = letter.draft.trim(); // trim() also strips the no-break space a phone's keyboard can type
  const reason = !letter.bank ? 'no_bank' : !words ? 'empty' : null;
  if (reason) {
    letter.error = turnedBack(reason);
    return null;
  }
  Object.assign(letter, { reading: true, error: null, result: null });
  return { letter: words, bank: letter.bank };
}

// A reading (also "the letter asks for nothing") is the result. A refusal or a failure is the error, and the box keeps its words.
export function answered(letter, res) {
  letter.reading = false;
  if (res.ok) Object.assign(letter, { result: res.data, error: null });
  else letter.error = res;
}

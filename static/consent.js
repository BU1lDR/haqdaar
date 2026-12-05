// The tick under each notice that says words go to a third-party AI service: the words to be read and a question (a letter read in the fold under the questions goes with the tick under the question).
// Nothing is sent until it is ticked. One tick is the page's, so a tick under one box is a tick under every other on the page. It lives in this module's memory only: it is not stored, not sent and not counted, and a page
// loaded again starts without it. The server does not check it (docs/READINESS.md, compliance row 6).
import { h } from './dom.js';
import { t } from './strings.js';

let given = false;

export const agreed = () => given;

// The box, and under it the line that says why a press was turned back (on the page empty from the start, which is what lets a screen reader announce it).
// `where` names the form; `notice` is the id of the notice the box is described by.
export function consentBox(lang, where, notice) {
  const id = `consent-${where}`;
  return h('div', { id, class: 'consent' },
    h('label', { class: 'opt', for: `${id}-box` },
      h('input', { type: 'checkbox', id: `${id}-box`, checked: given, 'aria-describedby': notice, onchange: tick }),
      t('consent.label', lang)),
    h('p', { id: `${id}-status`, role: 'status', class: 'working' }));
}

// Every box on the page shows the same tick, and a tick takes the message away.
function tick(e) {
  given = e.target.checked;
  for (const box of document.querySelectorAll('.consent input')) box.checked = given;
  for (const line of document.querySelectorAll('.consent [role="status"]')) line.textContent = '';
}

// A press that was turned back: the line says why and the reader is put on the box.
export function needed(where, lang) {
  document.getElementById(`consent-${where}-status`).textContent = t('consent.needed', lang);
  document.getElementById(`consent-${where}-box`).focus();
}

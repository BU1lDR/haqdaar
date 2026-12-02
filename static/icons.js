// The small drawings that stand beside words, so a reader who reads little can tell one document, one kind of line and one step from another at a glance.
// They are our own, plain strokes on a 24 by 24 box, kept here as data: nothing is fetched for them, and nothing is said twice, because a drawing is hidden
// from a screen reader and the words are always beside it. Colour and size are the style sheet's (.ico, .kind); web_tests/icons.test.mjs checks the data.

// One drawing is a list of path strings (SVG "d"), at most six; a path may hold several strokes. The drawings are named by what they stand for: a key of
// the contract (the fourteen documents), a kind of line as the page's words are keyed (need.*, group.*, status.*) or a step of the page (step.*).
export const DRAWINGS = {
  // A sheet that is none of the fourteen, which is also what a document the page does not know yet is drawn as.
  document: ['M6 3h8l4 4v14H6z', 'M14 3v4h4', 'M9 12h6M9 16h6'],

  // The documents, each a thing of its own to look at: a clipboard, a lamp lit for the dead, an identity card, a shield, two people, a sheet crossed out,
  // a family tree, a person speaking, a medal, a stamp, a letter, the scales of a court, a sheet with a heart, a receipt.
  claim_form: ['M6 5h12v16H6z', 'M9 3h6v4H9z', 'M9 12h6M9 16h6'],
  death_proof: ['M4 14h16c0 4-3.5 7-8 7s-8-3-8-7z', 'M12 3c2.5 2.5 3 5 0 8-3-3-2.5-5.5 0-8z'],
  ovd: ['M3 6h18v12H3z', 'M7.5 10a2 2 0 1 0 4 0a2 2 0 1 0-4 0z', 'M5.5 16c0-2 1.7-3 4-3s4 1 4 3', 'M15.5 10h3M15.5 14h3'],
  indemnity_bond: ['M12 3l7.5 3v5.5c0 4.5-3 7.5-7.5 9.5-4.5-2-7.5-5-7.5-9.5V6z', 'M8.5 12l2.5 2.5 4.5-5'],
  surety_bond: ['M6 8a3 3 0 1 0 6 0a3 3 0 1 0-6 0z', 'M3 20c0-3.5 2.5-6 6-6s6 2.5 6 6', 'M15.5 5.3a3 3 0 0 1 0 5.4', 'M17 14.3c2.5 0.6 4 2.6 4 5.7'],
  disclaimer: ['M6 3h8l4 4v14H6z', 'M14 3v4h4', 'M9.5 12l5 5M14.5 12l-5 5'],
  legal_heir_certificate: ['M9.5 5.5a2.5 2.5 0 1 0 5 0a2.5 2.5 0 1 0-5 0z', 'M3.5 18a2.5 2.5 0 1 0 5 0a2.5 2.5 0 1 0-5 0z', 'M15.5 18a2.5 2.5 0 1 0 5 0a2.5 2.5 0 1 0-5 0z', 'M12 8v4M6 15.5V12h12v3.5'],
  independent_declaration: ['M5 9a2.5 2.5 0 1 0 5 0a2.5 2.5 0 1 0-5 0z', 'M2.5 20c0-3 2-5.5 5-5.5s5 2.5 5 5.5', 'M13.5 3.5H21v6h-3.5l-2.5 2.5V9.5h-1.5z'],
  succession_certificate: ['M6.5 9a5.5 5.5 0 1 0 11 0a5.5 5.5 0 1 0-11 0z', 'M9.5 9a2.5 2.5 0 1 0 5 0a2.5 2.5 0 1 0-5 0z', 'M9 13.8L7.5 21l4.5-2.5 4.5 2.5-1.5-7.2'],
  probate: ['M9.5 3h5v6.5H18V14H6V9.5h3.5z', 'M4 18h16', 'M7 21h10'],
  letter_of_administration: ['M3 6h18v13H3z', 'M3 7l9 6.5L21 7'],
  court_order: ['M12 4v16M7.5 20h9M4.5 7h15', 'M4.5 7L2 13.5h5zM19.5 7L17 13.5h5z', 'M2 13.5a2.5 2.5 0 0 0 5 0M17 13.5a2.5 2.5 0 0 0 5 0'],
  will_copy: ['M6 3h8l4 4v14H6z', 'M14 3v4h4', 'M12 18c-2.6-1.7-3.5-2.9-3.5-4a1.9 1.9 0 0 1 3.5-1 1.9 1.9 0 0 1 3.5 1c0 1.1-0.9 2.3-3.5 4z'],
  acknowledgement_receipt: ['M6 3h12v18l-2-1.5L14 21l-2-1.5L10 21l-2-1.5L6 21z', 'M9 8h6M9 12h6', 'M9.5 16l1.5 1.5 3-3'],

  // How sure a document is: a mark to take note of, a path that splits, a plus for what comes on top.
  'need.required': ['M12 3a9 9 0 1 0 0 18a9 9 0 1 0 0-18z', 'M12 7.5v6', 'M12 16.5h0.01'],
  'need.if_applicable': ['M12 20v-8M12 12L6 6M12 12l6-6', 'M6 11V6h5M13 6h5v5'],
  'need.bank_may_ask': ['M12 3a9 9 0 1 0 0 18a9 9 0 1 0 0-18z', 'M12 8v8M8 12h8'],

  // What is said besides the documents: something to look into, something good to know, the bank's own rulebook.
  'group.check': ['M10.5 4a6.5 6.5 0 1 0 0 13a6.5 6.5 0 1 0 0-13z', 'M15.3 15.3L21 21'],
  'group.know': ['M8.5 14c-1.3-1-2-2.5-2-4.3a5.5 5.5 0 0 1 11 0c0 1.8-0.7 3.3-2 4.3-0.6 0.5-1 1.2-1 2H9.5c0-0.8-0.4-1.5-1-2z', 'M9.5 19h5'],
  'group.policy': ['M3 9l9-5.5L21 9z', 'M6 12v6M10 12v6M14 12v6M18 12v6', 'M3.5 21h17'],

  // Whether what a route depends on matches the answers given: a tick, or a question still open.
  'status.met': ['M4 12.5l5 5L20 6.5'],
  'status.unknown': ['M9 9a3 3 0 1 1 4.5 2.6c-1 0.6-1.5 1.2-1.5 2.4', 'M12 17.5h0.01'],

  // The four steps of the page, in the order a reader takes them: describe, check, the plan, ask.
  'step.describe': ['M16 4l4 4-9 9-7 3 3-7z', 'M13 7l4 4', 'M13.5 20.5h7'],
  'step.details': ['M4 6.5l1.8 1.8 3.2-3.6M12 7h8', 'M4 12.5l1.8 1.8 3.2-3.6M12 13h8', 'M4 18.5l1.8 1.8 3.2-3.6M12 19h8'],
  'step.plan': ['M3.7 19.5a1.8 1.8 0 1 0 3.6 0a1.8 1.8 0 1 0-3.6 0z', 'M7.3 19.5H13a3.5 3.5 0 0 0 3.5-3.5v-1', 'M16.5 15c0 0-5-4.2-5-8a5 5 0 0 1 10 0c0 3.8-5 8-5 8z', 'M16.5 5.2a1.8 1.8 0 1 0 0 3.6a1.8 1.8 0 1 0 0-3.6z'],
  'step.ask': ['M4 4h16v12h-8l-4 4v-4H4z', 'M10 8.5a2 2 0 1 1 3 1.7c-0.7 0.4-1 0.8-1 1.6', 'M12 14h0.01'],

  // The buttons of the bar at the top: a house (back to the start), the plain mark for help (a question mark in a ring), and the two faces of Listen:
  // a speaker with its sound, and a square for stop. The button that starts the picture questions is a picture too: a frame with a hill and a sun.
  // The Chat button is a speech bubble with three dots (the step of asking, above, is the one with a question mark).
  'nav.home': ['M3 11.5L12 4l9 7.5', 'M5.5 10v10.5h13V10', 'M10 20.5v-5.5h4v5.5'],
  'nav.help': ['M12 3a9 9 0 1 0 0 18a9 9 0 1 0 0-18z', 'M9.5 9.5a2.5 2.5 0 1 1 3.6 2.2c-0.8 0.5-1.1 1-1.1 1.8', 'M12 17h0.01'],
  'nav.listen': ['M4 9.5h3.5L12 5.5v13l-4.5-4H4z', 'M15.5 9.2a4 4 0 0 1 0 5.6', 'M18.2 6.5a8 8 0 0 1 0 11'],
  'nav.stop': ['M7 7h10v10H7z'],
  'nav.pictures': ['M3.5 5.5h17v13h-17z', 'M3.5 16l5-5 4 4 3-3 5 5', 'M14.5 9.5a1.5 1.5 0 1 0 3 0a1.5 1.5 0 1 0-3 0z'],
  'nav.chat': ['M4 4h16v12h-3v4l-4-4H4z', 'M8.5 10h0.01', 'M12 10h0.01', 'M15.5 10h0.01'],
  'nav.letter': ['M3.5 6h17v12h-17z', 'M3.5 7l8.5 6.5L20.5 7'], // an envelope
};

export const STEPS = ['step.describe', 'step.details', 'step.plan', 'step.ask'];

// What to draw for a name: the drawing of that name, or the plain sheet. Own properties only: a name from the contract is never looked up on the object itself.
export function drawingFor(name) {
  const known = Object.hasOwn(DRAWINGS, name);
  return known ? { name, paths: DRAWINGS[name] } : { name: 'document', paths: DRAWINGS.document };
}

const SVG = 'http://www.w3.org/2000/svg';

// The drawing as an element (h() makes HTML only, so this is built in the SVG namespace). Hidden from a screen reader, which reads the words beside it; it
// carries no title of its own. Its look (size, stroke, colour) is the style sheet's; width and height are only what a browser without the style sheet uses.
export function icon(name) {
  const { name: drawn, paths } = drawingFor(name);
  const svg = document.createElementNS(SVG, 'svg');
  for (const [key, value] of Object.entries({ class: 'ico', 'data-icon': drawn, viewBox: '0 0 24 24', width: 24, height: 24, 'aria-hidden': 'true', focusable: 'false' })) svg.setAttribute(key, value);
  for (const d of paths) {
    const path = document.createElementNS(SVG, 'path');
    path.setAttribute('d', d);
    svg.append(path);
  }
  return svg;
}

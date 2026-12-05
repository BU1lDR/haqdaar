// The pictures of the picture questions (static/flow-view.js): small drawings in a square of 48 by 48, each a few shapes in two tones, a tint
// with an outline ("solid") or an outline alone ("line"), painted in the order given. They are plain and drawn by hand, no photographs, no logos,
// no bank's own marks. A picture is for the eye and says nothing the words beside it do not say; it is hidden from a screen reader.
// Its look (size, tint, stroke) is the style sheet's (.pic, .pic-solid, .pic-line). The data is tested in web_tests/pictures.test.mjs.
const SVG = 'http://www.w3.org/2000/svg';

const circle = (x, y, r) => `M${x - r} ${y}a${r} ${r} 0 1 0 ${2 * r} 0a${r} ${r} 0 1 0 ${-2 * r} 0z`;
// A person: a round head (centre x, y; k = 1 is a head of radius 7) and shoulders under it. k is 0.5, 0.75 or 1, so that the numbers stay exact.
const bust = (x, y, k = 1, tone = 'solid') => [
  [tone, circle(x, y, 7 * k)],
  [tone, `M${x - 15 * k} ${y + 27 * k}c0 ${-9 * k} ${6 * k} ${-14 * k} ${15 * k} ${-14 * k}s${15 * k} ${5 * k} ${15 * k} ${14 * k}z`],
];
const PAPER = 'M11 5H31L38 12V43H11Z';

export const DRAWINGS = {
  bank: [['solid', 'M24 6L6 18H42Z'], ['solid', 'M7 37H41V43H7Z'], ['line', 'M12 22V37M20 22V37M28 22V37M36 22V37']],
  coins: [['solid', circle(19, 19, 13)], ['solid', circle(29, 29, 13)], ['line', circle(29, 29, 8)]],
  passbook: [['solid', 'M10 6H38V42H10Z'], ['line', 'M16 6V42M22 16H32M22 22H32M22 28H29']],
  padlock: [['solid', 'M11 22H37V42H11Z'], ['line', 'M16 22V15a8 8 0 0 1 16 0V22'], ['line', `${circle(24, 30, 2.5)}M24 32.5V36`]],
  calendar: [['solid', 'M7 10H41V42H7Z'], ['line', 'M7 19H41M16 6V13M32 6V13'], ['line', 'M14 26H18M22 26H26M30 26H34M14 33H18M22 33H26']],
  person: bust(24, 15),
  people: [...bust(15, 18, 0.75), ...bust(31, 17)],
  nominee: [...bust(15, 16, 0.75), ['solid', 'M27 16H45V36H27Z'], ['line', 'M31 23H41M31 29H38']],
  survivor: [...bust(13, 18, 0.75, 'line'), ...bust(32, 16)],
  heart: [...bust(15, 14, 0.75), ['solid', 'M34 42C26 36 24 32 24 28.5a5 5 0 0 1 10-1.5a5 5 0 0 1 10 1.5C44 32 42 36 34 42z']],
  rupee: [['solid', circle(24, 24, 19)], ['line', 'M16 14H32M16 20H32M18 14C28 14 28 26 18 26L31 38']],
  plus: [['solid', 'M9 7H39V41H9Z'], ['line', 'M24 18V30M18 24H30']],
  family: [...bust(17, 13), ...bust(35, 23, 0.75)],
  will: [['solid', PAPER], ['line', 'M31 5V12H38M17 21H32M17 27H32M17 33H26']],
  sealed: [['solid', PAPER], ['line', 'M31 5V12H38M17 19H32M17 25H32'], ['line', 'M25 38L22 45M31 38L34 45'], ['solid', circle(28, 34, 6)]],
  gavel: [['line', 'M19 17L37 35'], ['solid', 'M8 18L20 6L30 16L18 28Z'], ['solid', 'M27 39H45V44H27Z']],
  stop: [['solid', 'M16.5 6H31.5L42 16.5V31.5L31.5 42H16.5L6 31.5V16.5Z'], ['line', 'M15 24H33']],
  box: [['solid', 'M8 18H40V42H8Z'], ['solid', 'M5 11H43V18H5Z'], ['line', 'M20 26H28']],
  cheque: [['solid', 'M4 12H44V36H4Z'], ['line', 'M9 19H22M9 25H16'], ['line', 'M27 30c3-5 4 3 7-1s4 2 8-2']],
  key: [['line', 'M22 24H43M36 24V31M42 24V30'], ['solid', circle(14, 24, 8)], ['line', circle(14, 24, 2.5)]],
  safe: [['solid', 'M6 7H42V39H6Z'], ['line', 'M11 12H37V34H11Z'], ['line', circle(24, 23, 5)], ['line', 'M12 39V44M36 39V44']],
  loan: [['solid', circle(19, 19, 12)], ['line', circle(19, 19, 6.5)], ['line', 'M36 27V42M30 36L36 42L42 36']],
  dots: [['solid', circle(9, 24, 3.5)], ['solid', circle(24, 24, 3.5)], ['solid', circle(39, 24, 3.5)]],
  tick: [['solid', circle(24, 24, 19)], ['line', 'M14 25L21 32L34 17']],
  cross: [['solid', circle(24, 24, 19)], ['line', 'M16 16L32 32M32 16L16 32']],
  question: [['solid', circle(24, 24, 19)], ['line', 'M17.5 19a6.5 6.5 0 0 1 13 0c0 4-6.5 5-6.5 10M24 35.5V36']],
  down: [['solid', circle(24, 24, 19)], ['line', 'M24 14V34M16 27L24 35L32 27']],
  up: [['solid', circle(24, 24, 19)], ['line', 'M24 34V14M16 21L24 13L32 21']],
};

// Which drawing goes with which words: the question's own words (q.<key>, and the amount's and "another account"'s) and each answer (opt.<value>).
// The three banks share one building: the words tell them apart, and no bank's mark is copied.
export const PICTURE_OF = {
  'q.bank': 'bank', 'opt.sbi': 'bank', 'opt.hdfc': 'bank', 'opt.icici': 'bank',
  'q.kind': 'coins', 'opt.savings': 'passbook', 'opt.term_deposit': 'padlock', 'opt.recurring_deposit': 'calendar',
  'q.holders': 'people', 'opt.single': 'person', 'opt.joint': 'people',
  'q.nominee': 'nominee', 'q.survivorship': 'survivor', 'q.other_holder_alive': 'heart',
  'card.balance': 'rupee', 'flow.another': 'plus',
  'q.claimant_role': 'person', 'opt.nominee': 'nominee', 'opt.surviving_holder': 'survivor', 'opt.legal_heir': 'family',
  'q.will': 'will', 'q.will_probated': 'sealed', 'q.dispute': 'gavel', 'q.restraining_order': 'stop',
  'q.out_of_scope': 'box', 'opt.current_account': 'cheque', 'opt.locker': 'key', 'opt.safe_custody': 'safe', 'opt.loan': 'loan', 'opt.other': 'dots',
  'opt.yes': 'tick', 'opt.no': 'cross', 'opt.unknown': 'question', 'amount.less': 'down', 'amount.more': 'up',
};

// The picture for these words, as an element (h() makes HTML only, so this is built in the SVG namespace).
export function picture(key) {
  const name = PICTURE_OF[key];
  const svg = document.createElementNS(SVG, 'svg');
  for (const [attr, value] of Object.entries({ class: 'pic', 'data-picture': name, viewBox: '0 0 48 48', width: 48, height: 48, 'aria-hidden': 'true', focusable: 'false' })) svg.setAttribute(attr, value);
  for (const [tone, d] of DRAWINGS[name]) {
    const path = document.createElementNS(SVG, 'path');
    path.setAttribute('class', `pic-${tone}`);
    path.setAttribute('d', d);
    svg.append(path);
  }
  return svg;
}

// The pictures made for the page (static/art-*.webp): four objects, each rendered once, with no words in them and no mark of a bank or the state. The bank, the kind of account and who is claiming each
// show one above the question, in place of its small drawing; the fourth is the card's (app.js draws it, with this address and size written out there, so that a first visit does not fetch this file
// for it). w and h are the size a picture is shown at; its file holds twice the pixels, for a phone that doubles them. web_tests/pictures.test.mjs holds the table to the files.
export const ART = {
  building: { file: 'art-building.webp', w: 201, h: 128 },
  passbook: { file: 'art-passbook.webp', w: 227, h: 128 },
  family: { file: 'art-family.webp', w: 264, h: 128 },
  docs: { file: 'art-docs.webp', w: 145, h: 128 },
};
export const ART_OF = { 'q.bank': 'building', 'q.kind': 'passbook', 'q.claimant_role': 'family' };

// The picture made for the page that goes with these words, as an element: for the eye only (no alternative text, so a screen reader has the words); null for words that have none of their own.
// One that does not come is replaced by the words' small drawing, and the row goes back to being laid out for one.
export function art(key) {
  const made = ART[ART_OF[key]];
  if (!made) return null;
  const img = document.createElement('img');
  for (const [attr, value] of Object.entries({ class: 'art', src: `/static/${made.file}`, width: made.w, height: made.h, alt: '', decoding: 'async' })) img.setAttribute(attr, value);
  img.addEventListener('error', () => { img.parentElement?.classList.remove('has-art'); img.replaceWith(picture(key)); }, { once: true });
  return img;
}

// Asks for a picture before its screen is drawn, so that it is there when the reader gets to it: the next question's while this one is read. Each file once; nothing for a name with no picture.
const asked = new Set();
export function ahead(name) {
  const made = ART[name];
  if (!made || asked.has(made.file)) return;
  asked.add(made.file);
  new Image().src = `/static/${made.file}`;
}

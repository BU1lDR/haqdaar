// The privacy and terms page: what the site does with what a person types, from the page's own fixed strings, in the language its address asks for (?lang=).
// It asks the server for nothing, and keeps nothing in the browser (the service worker's copy of the page's own files is floor.js's and the worker's business).
import { fill, h } from './dom.js';
import { HINDI_REVIEWED, LANGS, LANG_NAMES, startLang, t } from './strings.js';
import './privacy-strings.js'; // this page's own sentences (privacy.*): importing the file adds them to the table t() reads

// The operator's first name and the contact address, as the page shows them (web_tests/browser/page.mjs says the same).
const OPERATOR = 'Aryan';
const CONTACT = 'aryan.verma.contacts@gmail.com';

// Each part is a heading (privacy.<part>.heading) and its paragraphs. app.notice.* are the main page's own words, said again where they matter.
const PARTS = [
  ['what', ['privacy.what.body', 'privacy.what.operator', 'privacy.what.age']],
  ['send', ['privacy.send.body', 'app.notice.privacy', 'privacy.send.screen', 'privacy.send.letter', 'privacy.send.theirs', 'privacy.send.voice', 'privacy.send.listen', 'privacy.send.watch', 'privacy.send.checks']],
  ['keeps', ['privacy.keeps.nothing', 'privacy.keeps.copy', 'privacy.keeps.logs', 'privacy.keeps.counts', 'privacy.keeps.host']],
  ['terms', ['privacy.terms.sources', 'privacy.terms.extracts', 'app.notice.guide', 'privacy.terms.access']],
];

let lang = startLang(location.search);

function pick(e) {
  if (!LANGS.includes(e.target.value)) return;
  lang = e.target.value;
  draw();
  document.getElementById('lang').focus(); // the control was drawn again with the page
}

function draw() {
  const say = (key) => t(key, lang, { operator: OPERATOR });
  document.documentElement.lang = lang;
  document.title = `${say('privacy.title')} - ${say('app.title')}`;

  document.getElementById('top').replaceChildren(
    h('a', { class: 'skip', href: '#main' }, say('nav.skip')),
    h('h1', null, say('privacy.title')),
    h('div', { class: 'lang' },
      h('label', { for: 'lang' }, say('lang.label')),
      h('select', { id: 'lang', onchange: pick }, LANGS.map((code) => h('option', { value: code, lang: code, selected: code === lang }, LANG_NAMES[code])))));

  fill(document.getElementById('main'),
    lang === 'hi' && !HINDI_REVIEWED && h('p', { class: 'notice' }, say('hindi.unreviewed')),
    PARTS.map(([part, keys]) => h('section', { 'aria-labelledby': `${part}-h` },
      h('h2', { id: `${part}-h` }, say(`privacy.${part}.heading`)),
      keys.map((key) => h('p', null, say(key))))),
    h('section', { 'aria-labelledby': 'contact-h' },
      h('h2', { id: 'contact-h' }, say('privacy.contact.heading')),
      h('p', null, say('privacy.contact'), ' ', h('a', { href: `mailto:${CONTACT}` }, CONTACT))));

  document.getElementById('foot').replaceChildren(
    h('p', null, h('a', { href: `/?lang=${lang}` }, say('privacy.home'))),
    h('p', null, say('app.notice.affiliation')));
}

draw();
document.getElementById('main').removeAttribute('aria-busy');

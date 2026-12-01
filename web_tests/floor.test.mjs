// static/floor.js is a classic script that says "needs a newer browser" when the page's own code cannot run. It is tried here against made-up browsers,
// since no old one is at hand: a browser that lacks one thing the floor is made of (README) is told, one that has them all is not.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';

const code = readFileSync(new URL('../static/floor.js', import.meta.url), 'utf8');

/** Runs the script in a made-up browser and says whether the message was left hidden, and what the page's root element was given. */
function run(change = {}) {
  const note = { hidden: true };
  const root = { className: 'plain' };
  const browser = {
    HTMLScriptElement: { prototype: { noModule: false } },
    Object: { hasOwn() {} },
    Element: { prototype: { replaceChildren() {} } },
    CSS: { supports: (q) => q === 'selector(:focus-visible)' },
    document: { documentElement: root, getElementById: (id) => (id === 'old-browser' ? note : null) },
    ...change,
  };
  vm.runInNewContext(code, browser);
  return { hidden: note.hidden, root: root.className };
}
const hidden = (change) => run(change).hidden;

test('a browser that has everything the page uses is not told anything', () => {
  assert.equal(hidden(), true);
});

test('a browser that lacks one of the things the page uses is told, whichever it lacks', () => {
  assert.equal(hidden({ HTMLScriptElement: { prototype: {} } }), false, 'no modules');
  assert.equal(hidden({ Object: {} }), false, 'no Object.hasOwn');
  assert.equal(hidden({ Element: { prototype: {} } }), false, 'no replaceChildren');
  assert.equal(hidden({ CSS: { supports: () => false } }), false, 'no :focus-visible');
  assert.equal(hidden({ CSS: undefined }), false, 'no CSS object');
  assert.equal(hidden({ CSS: {} }), false, 'no CSS.supports');
});

test('a browser too odd for the check itself is told too, and the script never throws', () => {
  assert.equal(hidden({ Element: undefined }), false);
  assert.equal(hidden({ CSS: { supports() { throw new Error('odd'); } } }), false);
});

test('a browser the page can run in is marked, which is what lets the loading ring show; one it cannot run in is not', () => {
  assert.equal(run().root, 'plain can-run');
  assert.equal(run({ Object: {} }).root, 'plain', 'a browser that is told to get a newer one is not shown a ring that never ends');
  assert.equal(run({ CSS: undefined }).root, 'plain');
  assert.equal(run({ CSS: { supports() { throw new Error('odd'); } } }).root, 'plain');
});

test('the script is the oldest JavaScript, so that it parses where the page itself does not', () => {
  assert.doesNotMatch(code, /=>|\b(let|const|class)\b|`|\?\.|\?\?|\.\.\./);
});

test('both pages carry the script, after the message it shows, and the message is hidden until then', () => {
  for (const page of ['index.html', 'privacy.html']) {
    const html = readFileSync(new URL(`../static/${page}`, import.meta.url), 'utf8');
    const note = html.indexOf('id="old-browser"');
    const script = html.indexOf('<script src="/static/floor.js"></script>');
    assert.ok(note > 0 && script > note, page);
    assert.match(html.slice(note - 10, note + 80), /hidden/, page);
  }
});

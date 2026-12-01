// What the page's own scripts must never do: put text into the page as markup, run text as code, or keep anything in the browser. dom.js builds the
// page from elements, a person's words only ever become text, and app.js keeps its state in memory. This reads every script under static/ (the
// extras' too, once they are merged) and fails if one of the ways round that is back.
// It is a plain scan, so a comment that names one of them stops it too: say it in other words.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const DIR = fileURLToPath(new URL('../static/', import.meta.url));
const WAYS = [
  /\b(innerHTML|outerHTML|insertAdjacentHTML|document\.write(ln)?)\b/, // text put into the page as markup
  /\b(eval|Function)\s*\(/, // text run as code, with or without `new`
  /\b(localStorage|sessionStorage|indexedDB|caches|document\.cookie)\b/, // anything kept in the browser (the copy of the page's own files is the worker's, app/sw.js, not a script's)
];
const breaches = (source) => WAYS.map((way) => source.match(way)?.[0]).filter(Boolean);

test('the scan flags each way round the rules, and nothing that only looks like one', () => {
  for (const bad of ['a.innerHTML = x', 'a.outerHTML = x', 'a.insertAdjacentHTML("beforeend", x)', 'document.write(x)', 'document.writeln(x)', 'eval(x)', 'new Function(x)',
    'Function(x)', 'localStorage.setItem(a, b)', 'sessionStorage.a', 'indexedDB.open(a)', 'caches.open(a)', 'document.cookie = x']) {
    assert.equal(breaches(bad).length, 1, bad);
  }
  for (const fine of ['retrieval(x)', 'renderFunction(x)', 'const retrieved = 1', 'a.textContent = x', 'function f() {}', 'document.getElementById("a")']) {
    assert.deepEqual(breaches(fine), [], fine);
  }
});

test('the page\'s scripts put no text in as markup, run none as code and keep nothing in the browser', () => {
  const files = readdirSync(DIR, { recursive: true }).filter((name) => name.endsWith('.js'));
  assert.ok(files.includes('app.js') && files.includes('dom.js'), 'the scan finds the page\'s scripts');
  const found = files.flatMap((name) => breaches(readFileSync(join(DIR, name), 'utf8')).map((way) => `${name}: ${way}`));
  assert.deepEqual(found, []);
});

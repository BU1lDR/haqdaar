// The pictures of the picture questions (static/pictures.js) as plain data: which picture goes with which words, and that every drawing is well formed.
// How they look is judged by eye on a contact sheet; the browser scenes (browser/page.mjs) check that the page shows one for the question and one in each answer.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import { ACCOUNT_FIELDS, CASE_FIELDS } from '../static/card.js';
import { ART, ART_OF, DRAWINGS, PICTURE_OF } from '../static/pictures.js';
import { has } from '../static/strings.js';

// Every text a picture question shows a picture with: the question's own words, and each answer ("Not sure" is an answer too).
const needed = () => {
  const keys = new Set(['card.balance', 'flow.another', 'opt.yes', 'opt.no', 'opt.unknown', 'amount.less', 'amount.more']);
  for (const f of [...ACCOUNT_FIELDS, ...CASE_FIELDS]) {
    keys.add(`q.${f.key}`);
    for (const o of f.options) keys.add(`opt.${o}`);
  }
  return [...keys];
};

test('every question and every answer the picture questions show has a picture, and no picture waits for words that are not shown', () => {
  assert.deepEqual(Object.keys(PICTURE_OF).sort(), needed().sort());
});

test('a picture goes with words that exist, and is one of the drawings; every drawing is used', () => {
  for (const [key, name] of Object.entries(PICTURE_OF)) {
    assert.ok(has(key), `${key} is not a line of the page`);
    assert.ok(DRAWINGS[name], `${key} has the picture "${name}", which is not drawn`);
  }
  assert.deepEqual([...new Set(Object.values(PICTURE_OF))].sort(), Object.keys(DRAWINGS).sort(), 'a drawing nothing uses');
});

test('a drawing is a few shapes, each solid or a line, in a square of 48 by 48', () => {
  for (const [name, shapes] of Object.entries(DRAWINGS)) {
    assert.ok(Array.isArray(shapes) && shapes.length >= 1 && shapes.length <= 8, `${name}: one to eight shapes`);
    for (const [tone, d] of shapes) {
      assert.ok(tone === 'solid' || tone === 'line', `${name}: "${tone}" is neither solid nor a line`);
      assert.match(d, /^M[MmLlHhVvCcSsQqTtAaZz0-9 .,-]*$/, `${name}: a path with only what a path is made of`);
      for (const n of d.match(/-?\d*\.?\d+/g)) assert.ok(Math.abs(Number(n)) <= 48, `${name}: ${n} is outside the square`);
    }
  }
});

test('no two drawings are the same', () => {
  const seen = new Map();
  for (const [name, shapes] of Object.entries(DRAWINGS)) {
    const same = seen.get(JSON.stringify(shapes));
    assert.equal(same, undefined, `${name} is drawn as ${same} is`);
    seen.set(JSON.stringify(shapes), name);
  }
});

// The rendered pictures (static/art-*.webp): four objects made for the page, with no words in them. The table says each file, and the size it is shown at; the files are the proof.
const bytes = (file) => readFileSync(new URL(`../static/${file}`, import.meta.url));
// The width and height a WebP file says it has: lossy ("VP8 "), lossless ("VP8L") or extended ("VP8X").
function webpSize(buf) {
  assert.equal(buf.toString('latin1', 0, 4), 'RIFF');
  assert.equal(buf.toString('latin1', 8, 12), 'WEBP');
  const kind = buf.toString('latin1', 12, 16);
  if (kind === 'VP8 ') return { width: buf.readUInt16LE(26) & 0x3fff, height: buf.readUInt16LE(28) & 0x3fff };
  if (kind === 'VP8L') { const b = buf.readUInt32LE(21); return { width: (b & 0x3fff) + 1, height: ((b >> 14) & 0x3fff) + 1 }; }
  assert.equal(kind, 'VP8X');
  return { width: buf.readUIntLE(24, 3) + 1, height: buf.readUIntLE(27, 3) + 1 };
}

test('there are four rendered pictures, each a file of its own name, shown at one height, in the shape of its file and sharp on a phone that doubles its pixels', () => {
  assert.deepEqual(Object.keys(ART).sort(), ['building', 'docs', 'family', 'passbook']);
  for (const [name, { file, w, h }] of Object.entries(ART)) {
    assert.equal(file, `art-${name}.webp`);
    const size = webpSize(bytes(file));
    assert.ok(Math.abs(w / h - size.width / size.height) < 0.01, `${name}: shown at ${w} by ${h}, but the file is ${size.width} by ${size.height}`);
    assert.ok(size.width >= 2 * w && size.height >= 2 * h, `${name}: the file (${size.width} by ${size.height}) is under twice the size it is shown at (${w} by ${h})`);
    assert.equal(h, 128, `${name}: the four are shown at the same height`);
  }
});

test('a rendered picture goes with words that exist and keep their drawing for a picture that does not come; the one left over is the card\'s', () => {
  for (const [key, name] of Object.entries(ART_OF)) {
    assert.ok(has(key), `${key} is not a line of the page`);
    assert.ok(ART[name], `${key} has the picture "${name}", which is not rendered`);
    assert.ok(PICTURE_OF[key], `${key} has no drawing to stand in for its rendered picture`);
  }
  assert.deepEqual(Object.keys(ART_OF).sort(), ['q.bank', 'q.claimant_role', 'q.kind'], 'the questions that have a rendered picture');
  assert.equal(new Set(Object.values(ART_OF)).size, Object.keys(ART_OF).length, 'no picture is on two questions');
  assert.deepEqual(Object.keys(ART).filter((name) => !Object.values(ART_OF).includes(name)), ['docs']);
});

test('the card draws the docs picture as the table has it (app.js holds its address and size as written, to keep the first visit to one file less)', () => {
  const app = readFileSync(new URL('../static/app.js', import.meta.url), 'utf8');
  const { file, w, h } = ART.docs;
  assert.ok(app.includes(`src: '/static/${file}', width: ${w}, height: ${h}`), `static/app.js does not draw /static/${file} at ${w} by ${h}`);
});

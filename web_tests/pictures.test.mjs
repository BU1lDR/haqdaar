// The pictures of the picture questions (static/pictures.js) as plain data: which picture goes with which words, and that every drawing is well formed.
// How they look is judged by eye on a contact sheet; the browser scenes (browser/page.mjs) check that the page shows one for the question and one in each answer.
import { test } from 'node:test';
import assert from 'node:assert/strict';

import { ACCOUNT_FIELDS, CASE_FIELDS } from '../static/card.js';
import { DRAWINGS, PICTURE_OF } from '../static/pictures.js';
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

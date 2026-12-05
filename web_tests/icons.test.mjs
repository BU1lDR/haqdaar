// The drawings that stand beside words (static/icons.js). No browser needed: they are plain data here; the browser tests put them on the page.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import { DRAWINGS, STEPS, drawingFor } from '../static/icons.js';
import { NEEDS, NOTE_GROUPS } from '../static/view.js';

const json = (path) => JSON.parse(readFileSync(new URL(`../${path}`, import.meta.url), 'utf8'));
const DOCS = Object.keys(json('contract/doc_info.json'));
const KINDS = [...NEEDS.map((n) => `need.${n}`), ...Object.keys(NOTE_GROUPS).map((g) => `group.${g}`), 'status.met', 'status.unknown'];

test('every kind of document the contract names has a drawing of its own', () => {
  assert.equal(DOCS.length, 14, 'the contract names fourteen kinds of document');
  for (const key of DOCS) assert.ok(key in DRAWINGS, `${key} has no drawing`);
});

test('every kind of line a plan is sorted into, and every step of the page, has a drawing', () => {
  for (const kind of KINDS) assert.ok(kind in DRAWINGS, `${kind} has no drawing`);
  assert.deepEqual(STEPS, ['step.describe', 'step.details', 'step.plan'], 'the three steps of the page, in order');
  for (const step of STEPS) assert.ok(step in DRAWINGS, `${step} has no drawing`);
  assert.ok(!('step.ask' in DRAWINGS), 'the question box is no step, so there is no drawing for it');
});

test('the buttons of the bar each have a drawing, and Listen has one for each of its two faces: a speaker and a stop; so have the button for the picture questions and the fold that opens the letter box; the Chat is gone and has none', () => {
  for (const name of ['nav.home', 'nav.help', 'nav.listen', 'nav.stop', 'nav.pictures', 'nav.letter']) assert.ok(name in DRAWINGS, `${name} has no drawing`);
  assert.ok(!('nav.chat' in DRAWINGS), 'the page has no Chat, so no drawing for it');
});

test('no two drawings are the same, so one can be told from another at a glance', () => {
  const seen = new Map();
  for (const [name, paths] of Object.entries(DRAWINGS)) {
    const shape = paths.join(' ');
    assert.ok(!seen.has(shape), `${name} is drawn exactly like ${seen.get(shape)}`);
    seen.set(shape, name);
  }
});

test('a drawing is plain strokes on a 24 by 24 box: path commands and numbers, nothing else', () => {
  for (const [name, paths] of Object.entries(DRAWINGS)) {
    assert.ok(Array.isArray(paths) && paths.length > 0 && paths.length <= 6, `${name} is one to six paths`);
    for (const d of paths) {
      assert.match(d, /^M[MmLlHhVvCcSsQqTtAaZz0-9 .,-]*$/, `${name}: "${d}" is not a path made of commands and numbers`);
      const numbers = d.match(/-?\d*\.?\d+/g).map(Number);
      assert.ok(numbers.every((n) => Math.abs(n) <= 25), `${name}: "${d}" has a number far outside the 24 by 24 box`);
    }
  }
});

test('a name the page does not know is drawn as a plain sheet, never left as a gap', () => {
  assert.deepEqual(drawingFor('a_new_kind_of_document'), { name: 'document', paths: DRAWINGS.document });
  assert.deepEqual(drawingFor('claim_form'), { name: 'claim_form', paths: DRAWINGS.claim_form });
  assert.deepEqual(drawingFor('toString'), { name: 'document', paths: DRAWINGS.document }, 'a name from the contract is never looked up on the object itself');
});

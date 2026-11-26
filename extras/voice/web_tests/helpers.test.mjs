// The timer tests of the control lean on this clock, so its edges are pinned here.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fakeClock } from './helpers.mjs';

test('a timer fires when its time is reached, not before', async () => {
  const clock = fakeClock();
  const fired = [];
  clock.setTimeout(() => fired.push(clock.now()), 100);
  await clock.advance(99);
  assert.deepEqual(fired, []);
  await clock.advance(1);
  assert.deepEqual(fired, [clock.now()]);
  assert.equal(clock.pending, 0);
});

test('timers fire in time order, and a timer set by a timer fires inside the same advance', async () => {
  const clock = fakeClock(0);
  const fired = [];
  clock.setTimeout(() => fired.push('b'), 200);
  clock.setTimeout(() => { fired.push('a'); clock.setTimeout(() => fired.push('a2'), 50); }, 100);
  await clock.advance(400);
  assert.deepEqual(fired, ['a', 'a2', 'b']);
  assert.equal(clock.now(), 400);
});

test('a cleared timer never fires', async () => {
  const clock = fakeClock();
  let fired = false;
  const id = clock.setTimeout(() => { fired = true; }, 10);
  clock.clearTimeout(id);
  assert.equal(clock.pending, 0);
  await clock.advance(1000);
  assert.equal(fired, false);
});

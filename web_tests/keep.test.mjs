// What the tab keeps until it is closed (static/keep.js): the answers and the ticks, as one note under one key, and nothing else. A stand-in for the browser's session storage is put in
// place of the real one, so each case says what the page does to it. The module is imported afresh each time, as it remembers one thing of its own (that "Start again" was pressed).
import { test } from 'node:test';
import assert from 'node:assert/strict';

let copies = 0;
const fresh = () => import(`../static/keep.js?copy=${copies++}`);

// A storage that works, unless told how it does not; `broken` names the calls that throw, as a blocked or a full one does.
function storage(broken = []) {
  const items = new Map();
  const call = (name, fn) => (...args) => { if (broken.includes(name)) throw new Error(`${name} refused`); return fn(...args); };
  const store = {
    items,
    getItem: call('getItem', (k) => (items.has(k) ? items.get(k) : null)),
    setItem: call('setItem', (k, v) => void items.set(k, String(v))),
    removeItem: call('removeItem', (k) => void items.delete(k)),
  };
  Object.defineProperty(globalThis, 'sessionStorage', { get: () => { if (broken.includes('storage')) throw new Error('storage blocked'); return store; }, configurable: true });
  return store;
}

const NOTE = { at: 'plan', flow: null, values: { will: 'no', accounts: [{ bank: 'sbi', low: '15,00,000' }] }, ticked: ['sbi-savings/death-certificate'] };

test('the note is kept under one key and read back as it was', async () => {
  const s = storage();
  const keep = await fresh();
  keep.save(NOTE);
  assert.deepEqual([...s.items.keys()], [keep.KEY], 'one key, and no other');
  assert.deepEqual(keep.load(), NOTE);
});

test('with nothing to keep the note is taken away, and so it is when it is too big, so that an older one is never read after a newer could not be kept', async () => {
  const s = storage();
  const keep = await fresh();
  for (const nothing of [null, undefined]) {
    keep.save(NOTE);
    keep.save(nothing);
    assert.equal(s.items.size, 0, String(nothing));
  }
  keep.save(NOTE);
  keep.save({ ...NOTE, ticked: ['x'.repeat(40_000)] });
  assert.equal(s.items.size, 0, 'too big');
  assert.equal(keep.load(), null);
});

test('what is not our note is dropped when it is read: not JSON, not a note of this version, not an object', async () => {
  const s = storage();
  const keep = await fresh();
  for (const stray of ['not json', '"text"', 'null', '3', '[]', '{}', '{"v":2,"d":{"at":"card"}}', '{"v":1}', '{"v":1,"d":3}', '{"v":1,"d":[1]}', '{"v":1,"d":"x"}', '{"v":1,"d":null}']) {
    s.items.set(keep.KEY, stray);
    assert.equal(keep.load(), null, stray);
    assert.equal(s.items.size, 0, `${stray} is not left behind`);
  }
  assert.equal(keep.load(), null, 'nothing kept is nothing');
});

test('"Start again" takes the note away, and nothing is written after it, however late the page asks', async () => {
  const s = storage();
  const keep = await fresh();
  keep.save(NOTE);
  keep.clear();
  assert.equal(s.items.size, 0);
  keep.save(NOTE); // the page is hidden on its way out, and says what it holds
  assert.equal(s.items.size, 0);
  assert.equal(keep.load(), null);
  const another = await fresh(); // a page loaded anew starts clean
  another.save(NOTE);
  assert.equal(s.items.size, 1);
});

test('a storage that refuses is harmless: blocked, full, unreadable or not removable', async () => {
  for (const broken of [['storage'], ['setItem'], ['getItem'], ['removeItem'], ['getItem', 'setItem', 'removeItem']]) {
    storage(broken);
    const keep = await fresh();
    assert.doesNotThrow(() => keep.save(NOTE), `save: ${broken}`);
    assert.doesNotThrow(() => keep.save(null), `save nothing: ${broken}`);
    assert.doesNotThrow(() => keep.clear(), `clear: ${broken}`);
    assert.doesNotThrow(() => keep.load(), `load: ${broken}`);
  }
  storage(['storage']);
  assert.equal((await fresh()).load(), null, 'blocked: nothing kept');
  storage(['getItem']);
  assert.equal((await fresh()).load(), null, 'unreadable: nothing kept');
});

test('a note that cannot be written takes the older one away', async () => {
  const s = storage();
  const keep = await fresh();
  keep.save(NOTE);
  const set = s.setItem;
  s.setItem = () => { throw new Error('full'); };
  keep.save({ ...NOTE, at: 'card' });
  s.setItem = set;
  assert.equal(keep.load(), null, 'an older note must not come back as if it were the latest');
});

test('no storage at all is harmless too', async () => {
  Object.defineProperty(globalThis, 'sessionStorage', { get: () => undefined, configurable: true });
  const keep = await fresh();
  assert.doesNotThrow(() => { keep.save(NOTE); keep.clear(); });
  assert.equal((await fresh()).load(), null);
});

test('ticks come back only as "account/document" keys, once each, three hundred at most', async () => {
  const { cleanTicks } = await fresh();
  const good = ['sbi-savings/death-certificate', 'hdfc-fd/kyc.id_proof', 'icici-savings_2/a'];
  assert.deepEqual(cleanTicks([...good, good[0]]), good, 'once each, in order');
  for (const bad of ['', 'x', '/x', 'x/', 'a/b/c', 'a b/c', '<b>/c', 'a/<b>', 'a\n/b', `${'a'.repeat(33)}/b`, `a/${'b'.repeat(65)}`, 7, null, undefined, ['a/b'], { a: 'b' }]) {
    assert.deepEqual(cleanTicks([bad]), [], String(JSON.stringify(bad)));
  }
  for (const notAList of [null, undefined, 'a/b', 3, {}, { length: 1, 0: 'a/b' }]) assert.deepEqual(cleanTicks(notAList), [], String(JSON.stringify(notAList)));
  assert.equal(cleanTicks(Array.from({ length: 500 }, (_, i) => `a/d${i}`)).length, 300);
});

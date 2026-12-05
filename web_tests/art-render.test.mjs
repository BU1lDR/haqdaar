// tools/art/render.mjs draws the page's four pictures (static/art-*.webp). Held here at 24 by 18 pixels, which takes a second: every picture in the page's table has a scene, the file it writes is a PNG of the
// size asked for with something drawn in it, and the same arguments give the same bytes. The pictures themselves are held to their files by pictures.test.mjs and by app/test_web.py.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { inflateSync } from 'node:zlib';
import { ART } from '../static/pictures.js';

const TOOL = fileURLToPath(new URL('../tools/art/render.mjs', import.meta.url));
const W = 24, H = 18;

function render(scene, out) {
  execFileSync(process.execPath, [TOOL, scene, String(W), String(H), out, '1'], { stdio: 'pipe', timeout: 30000 });
  return readFileSync(out);
}

// The distinct pixels of a PNG written by the tool: its one IDAT chunk, unpacked, a filter byte (0) and W * 4 bytes to a row.
function pixels(png) {
  assert.deepEqual([...png.subarray(0, 8)], [137, 80, 78, 71, 13, 10, 26, 10], 'a PNG signature');
  assert.equal(png.readUInt32BE(16), W);
  assert.equal(png.readUInt32BE(20), H);
  const idat = [];
  for (let at = 8; at < png.length;) {
    const length = png.readUInt32BE(at), type = png.toString('latin1', at + 4, at + 8);
    if (type === 'IDAT') idat.push(png.subarray(at + 8, at + 8 + length));
    at += 12 + length;
  }
  const raw = inflateSync(Buffer.concat(idat));
  assert.equal(raw.length, (W * 4 + 1) * H);
  const seen = new Set();
  for (let row = 0; row < H; row++) for (let col = 0; col < W; col++) seen.add(raw.readUInt32BE(row * (W * 4 + 1) + 1 + col * 4));
  return seen;
}

test('every picture the page has is a scene of the renderer: a PNG of the size asked for, with something drawn in it, and the same bytes every time', () => {
  const folder = mkdtempSync(join(tmpdir(), 'art-render-'));
  try {
    assert.deepEqual(Object.keys(ART).sort(), ['building', 'docs', 'family', 'passbook']);
    for (const scene of Object.keys(ART)) {
      const first = render(scene, join(folder, `${scene}-1.png`));
      assert.ok(pixels(first).size >= 5, `${scene}: more than a flat colour`);
      assert.ok(first.equals(render(scene, join(folder, `${scene}-2.png`))), `${scene}: the same arguments, the same file`);
    }
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
});

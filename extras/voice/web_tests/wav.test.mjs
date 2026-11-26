// Browser-side WAV encoding. The server accepts only the plain 44-byte layout, so the header is checked byte by byte.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { encodeWav, mixToMono, MAX_SECONDS, RATE } from '../../../static/extras/voice/wav.js';

const text = (bytes, from, to) => String.fromCharCode(...bytes.slice(from, to));
const view = (bytes) => new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
// The 16-bit values in a file. The count is checked first, so a wrong length fails in one short line instead of in a diff of a million numbers.
const pcm = (bytes, count) => {
  assert.equal(bytes.length, 44 + 2 * count, 'one 16-bit value per sample');
  return Array.from({ length: count }, (_, i) => view(bytes).getInt16(44 + 2 * i, true));
};

test('the limits match what the server accepts', () => {
  assert.equal(RATE, 16000);
  assert.equal(MAX_SECONDS, 60);
});

test('writes the canonical 44-byte header for mono 16-bit PCM at 16 kHz', () => {
  const wav = encodeWav(new Float32Array(3));
  const v = view(wav);
  assert.ok(wav instanceof Uint8Array);
  assert.equal(wav.length, 44 + 3 * 2);
  assert.equal(text(wav, 0, 4), 'RIFF');
  assert.equal(v.getUint32(4, true), wav.length - 8);
  assert.equal(text(wav, 8, 12), 'WAVE');
  assert.equal(text(wav, 12, 16), 'fmt ');
  assert.equal(v.getUint32(16, true), 16);
  assert.equal(v.getUint16(20, true), 1); // PCM
  assert.equal(v.getUint16(22, true), 1); // mono
  assert.equal(v.getUint32(24, true), 16000);
  assert.equal(v.getUint32(28, true), 32000); // bytes per second
  assert.equal(v.getUint16(32, true), 2); // bytes per frame
  assert.equal(v.getUint16(34, true), 16);
  assert.equal(text(wav, 36, 40), 'data');
  assert.equal(v.getUint32(40, true), 6);
});

test('the rate argument sets the rate and the byte rate', () => {
  const v = view(encodeWav(new Float32Array(2), 24000));
  assert.equal(v.getUint32(24, true), 24000);
  assert.equal(v.getUint32(28, true), 48000);
});

test('converts samples to little-endian 16-bit values', () => {
  const wav = encodeWav(Float32Array.from([0, 0.25, -0.25, 1, -1]));
  assert.deepEqual(pcm(wav, 5), [0, 8191, -8192, 32767, -32768]);
});

test('clamps values outside -1 to 1', () => {
  assert.deepEqual(pcm(encodeWav(Float32Array.from([2, -2, Infinity, -Infinity])), 4), [32767, -32768, 32767, -32768]);
});

test('turns NaN into silence', () => {
  assert.deepEqual(pcm(encodeWav(Float32Array.from([NaN, 1])), 2), [0, 32767]);
});

test('keeps at most 60 seconds, and the header still describes what is left', () => {
  const wav = encodeWav(new Float32Array(61 * 16000));
  const v = view(wav);
  assert.equal(wav.length, 44 + 60 * 16000 * 2);
  assert.equal(v.getUint32(40, true), 60 * 16000 * 2);
  assert.equal(v.getUint32(4, true), wav.length - 8);
});

test('exactly 60 seconds is kept whole, one sample more is cut', () => {
  assert.equal(encodeWav(new Float32Array(60 * 16000)).length, 44 + 60 * 16000 * 2);
  assert.equal(encodeWav(new Float32Array(60 * 16000 + 1)).length, 44 + 60 * 16000 * 2);
});

test('the 60-second cut counts at the given rate', () => {
  assert.equal(encodeWav(new Float32Array(61 * 24000), 24000).length, 44 + 60 * 24000 * 2);
});

test('empty input gives a header with no data (the session never sends that)', () => {
  const wav = encodeWav(new Float32Array(0));
  assert.equal(wav.length, 44);
  assert.equal(view(wav).getUint32(40, true), 0);
});

test('one channel is returned as it is', () => {
  const only = Float32Array.from([0.5, -0.5]);
  assert.equal(mixToMono([only]), only);
});

test('several channels are averaged', () => {
  assert.deepEqual(Array.from(mixToMono([Float32Array.from([1, 0.5]), Float32Array.from([0, -0.5])])), [0.5, 0]);
  assert.deepEqual(Array.from(mixToMono([Float32Array.from([3]), Float32Array.from([0]), Float32Array.from([0])])), [1]);
});

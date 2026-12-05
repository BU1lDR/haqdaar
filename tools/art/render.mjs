// The four pictures on the page (static/art-building.webp, art-docs.webp, art-family.webp, art-passbook.webp) were drawn by this file: a small distance-field ray marcher (soft shadows, ambient occlusion, a
// warm ground, navy and gold) in plain Node, with no library and no outside mesh, texture or picture. No words in them, no mark of a bank or the RBI, no emblem of the state. Nothing in it is random.
// usage: node tools/art/render.mjs <passbook|docs|family|building> <width> <height> <out.png> [aa]      the page's pictures are 800 600 with aa 2 (the number of samples to a side of a pixel)
// The page's files were then made once, outside this repo, from those four 800 by 600 renders: each cut to the box where its pixels differ from the ground by more than 6 of 255, plus 24 px on every side,
// scaled to 320 px high (Lanczos) and encoded with ffmpeg 9.0.2 and its libwebp at quality 70. web_tests/art-render.test.mjs holds this file to a valid PNG, the same bytes each time, for every picture in
// static/pictures.js; app/test_web.py and web_tests/pictures.test.mjs hold the .webp files to their size and to the sizes the page shows them at.
import { writeFileSync } from 'node:fs';
import zlib from 'node:zlib';

const [, , SCENE = 'passbook', WS = '640', HS = '480', OUT = 'out.png', AAS = '2'] = process.argv;
const W = +WS, H = +HS, AA = +AAS;

// --- colours: sRGB hex in, linear out -------------------------------------------------------------------------------------------
const lin = (hex) => [0, 2, 4].map((i) => Math.pow(parseInt(hex.slice(1 + i, 3 + i), 16) / 255, 2.2));
// id: [colour, specular strength, shininess]
const MATS = {
  0: [lin('#f1e6d3'), 0, 1], // the warm ground
  1: [lin('#0b2f5b'), 0.35, 40], // navy
  2: [lin('#f2b134'), 0.8, 50], // gold
  3: [lin('#fbf7ef'), 0.05, 8], // paper
  5: [lin('#e0a67c'), 0.1, 10], // skin, wheatish
  6: [lin('#c08a5e'), 0.1, 10], // skin, mid
  7: [lin('#8f5d3e'), 0.1, 10], // skin, brown
  8: [lin('#2a211f'), 0.15, 12], // dark hair
  9: [lin('#e4838a'), 0.1, 10], // rose
  10: [lin('#7ea6da'), 0.1, 10], // soft blue
  11: [lin('#f4ead8'), 0.05, 8], // ivory
  12: [lin('#e9dfd0'), 0.05, 8], // stone
  13: [lin('#2b2f3a'), 0.4, 30], // charcoal
  15: [lin('#c9c9cf'), 0.1, 10], // grey hair
};
const BG = lin('#f6eee0');

// --- distance field pieces (scalars only: this runs millions of times) -------------------------------------------------------------
let best = 0, mat = 0;
const add = (d, id) => { if (d < best) { best = d; mat = id; } };
const L3 = (a, b, c) => Math.sqrt(a * a + b * b + c * c);
const sphere = (x, y, z, r) => L3(x, y, z) - r;
const rbox = (x, y, z, bx, by, bz, r) => {
  const qx = Math.abs(x) - bx + r, qy = Math.abs(y) - by + r, qz = Math.abs(z) - bz + r;
  return L3(Math.max(qx, 0), Math.max(qy, 0), Math.max(qz, 0)) + Math.min(Math.max(qx, qy, qz), 0) - r;
};
const capsule = (x, y, z, ax, ay, az, bx, by, bz, r) => {
  const px = x - ax, py = y - ay, pz = z - az, dx = bx - ax, dy = by - ay, dz = bz - az;
  const h = Math.min(1, Math.max(0, (px * dx + py * dy + pz * dz) / (dx * dx + dy * dy + dz * dz)));
  return L3(px - dx * h, py - dy * h, pz - dz * h) - r;
};
const cyl = (x, y, z, rad, hh, r) => { // a rounded cylinder along y
  const a = Math.hypot(x, z) - rad + r, b = Math.abs(y) - hh + r;
  return Math.min(Math.max(a, b), 0) + Math.hypot(Math.max(a, 0), Math.max(b, 0)) - r;
};
const torus = (x, y, z, R, r) => Math.hypot(Math.hypot(x, z) - R, y) - r; // lies flat; pass (x, z, y) for one that stands
const smin = (a, b, k) => { const h = Math.max(k - Math.abs(a - b), 0) / k; return Math.min(a, b) - h * h * k * 0.25; };

// --- the scenes -----------------------------------------------------------------------------------------------------------------
function passbook(X, y, Z) {
  const a = -0.5, c = Math.cos(a), s = Math.sin(a), x = c * X - s * Z, z = s * X + c * Z;
  add(rbox(x, y - 0.03, z, 0.62, 0.03, 0.86, 0.025), 1); // the back cover
  add(rbox(x - 0.02, y - 0.105, z, 0.57, 0.046, 0.81, 0.012), 3); // the pages
  add(rbox(x, y - 0.18, z, 0.62, 0.03, 0.86, 0.025), 1); // the front cover
  add(capsule(x, y, z, -0.59, 0.105, -0.84, -0.59, 0.105, 0.84, 0.1), 1); // the spine
  add(torus(x, y - 0.212, z + 0.2, 0.26, 0.018), 2); // a plain gold ring on the cover
  add(cyl(x, y - 0.212, z + 0.2, 0.11, 0.012, 0.01), 2);
  add(rbox(x, y - 0.212, z - 0.5, 0.5, 0.008, 0.04, 0.006), 2); // two gold stripes
  add(rbox(x, y - 0.212, z - 0.62, 0.5, 0.008, 0.012, 0.004), 2);
  add(rbox(x - 0.25, y - 0.1, z - 0.97, 0.035, 0.004, 0.17, 0.003), 9); // a ribbon between the pages
  add(capsule(X, y, Z, 1.35, 0.05, -0.6, 1.0, 0.05, 0.7, 0.05), 13); // a pen
  add(capsule(X, y, Z, 1.31, 0.1, -0.4, 1.22, 0.1, 0.0, 0.014), 2);
  add(sphere(X - 1.0, y - 0.05, Z - 0.72, 0.045), 2);
}

function docs(X, y, Z) {
  let lx = 0, lz = 0;
  for (const [px, py, pz, a] of [[-0.1, 0.014, 0.0, 0.34], [0.02, 0.04, 0.05, 0.1], [0.14, 0.066, 0.0, -0.2]]) {
    const c = Math.cos(a), s = Math.sin(a), dx = X - px, dz = Z - pz;
    lx = c * dx - s * dz; lz = s * dx + c * dz;
    add(rbox(lx, y - py, lz, 0.55, 0.012, 0.74, 0.008), 3);
  }
  [0.4, 0.33, 0.4, 0.27, 0.4, 0.2].forEach((w, k) => add(rbox(lx + 0.12 - w, y - 0.08, lz + 0.52 - k * 0.2, w, 0.004, 0.018, 0.003), 1)); // the lines of a page
  add(torus(lx - 0.33, y - 0.08, lz + 0.52, 0.1, 0.013), 2); // a plain gold ring on the page
  const cx = -1.0, cy = 0.5, cz = -0.35; // a badge that stands: a gold disc with a ring and a tick
  add(cyl(X - cx, Z - cz, y - cy, 0.46, 0.07, 0.03), 2);
  add(torus(X - cx, Z - cz - 0.07, y - cy, 0.38, 0.016), 3);
  add(capsule(X, y, Z, cx - 0.2, cy - 0.02, cz + 0.075, cx - 0.06, cy - 0.17, cz + 0.075, 0.05), 3);
  add(capsule(X, y, Z, cx - 0.06, cy - 0.17, cz + 0.075, cx + 0.24, cy + 0.17, cz + 0.075, 0.05), 3);
  add(capsule(X, y, Z, 1.3, 0.045, 0.4, 1.05, 0.045, -0.7, 0.045), 13); // a pen
  add(capsule(X, y, Z, 1.27, 0.09, 0.2, 1.2, 0.09, -0.15, 0.013), 2);
}

// A person: a bean of a body, a head, arms, hair. (px, pz): where they stand; s: their size; the rest: colours and hair.
function person(X, y, Z, px, pz, s, body, skin, hair, style) {
  const x = X - px, z = Z - pz;
  add(smin(capsule(x, y, z, 0, 0.21 * s, 0, 0, 0.6 * s, 0, 0.21 * s), sphere(x, y - 0.7 * s, z, 0.24 * s), 0.12 * s), body); // torso and shoulders
  add(capsule(x, y, z, 0, 0.78 * s, 0, 0, 0.92 * s, 0, 0.065 * s), skin); // neck
  add(sphere(x, y - 1.04 * s, z, 0.175 * s), skin); // head
  for (const d of [-1, 1]) {
    add(capsule(x, y, z, d * 0.23 * s, 0.7 * s, 0, d * 0.27 * s, 0.34 * s, 0.03 * s, 0.065 * s), body); // an arm
    add(sphere(x - d * 0.27 * s, y - 0.31 * s, z - 0.035 * s, 0.06 * s), skin); // a hand
  }
  for (const d of [-1, 1]) add(sphere(x - d * 0.058 * s, y - 1.06 * s, z - 0.166 * s, 0.017 * s), 8); // eyes
  if (style === 'cap') add(sphere(x, y - 1.085 * s, z + 0.04 * s, 0.18 * s), hair);
  if (style === 'long') {
    add(sphere(x, y - 1.085 * s, z + 0.04 * s, 0.18 * s), hair);
    add(capsule(x, y, z, 0, 1.0 * s, -0.1 * s, 0, 0.62 * s, -0.13 * s, 0.11 * s), hair);
  }
  if (style === 'grey') {
    add(sphere(x, y - 1.085 * s, z + 0.05 * s, 0.17 * s), hair);
    add(capsule(x, y, z, -0.36 * s, 0.0, 0.03 * s, -0.36 * s, 0.56 * s, 0.03 * s, 0.025 * s), 13); // a stick, on the outer side
  }
}
function family(X, y, Z) {
  person(X, y, Z, -1.35, 0, 1.0, 10, 6, 15, 'grey');
  person(X, y, Z, -0.45, 0.0, 1.08, 1, 6, 8, 'long');
  person(X, y, Z, 0.45, 0.0, 1.12, 9, 7, 8, 'cap');
  person(X, y, Z, 1.25, 0.0, 0.62, 2, 5, 8, 'cap');
  add(capsule(X, y, Z, -1.08, 0.31, 0.037, -0.74, 0.335, 0.037, 0.045), 6); // hands that meet
  add(capsule(X, y, Z, -0.16, 0.335, 0.037, 0.15, 0.347, 0.037, 0.045), 7);
  add(capsule(X, y, Z, 0.752, 0.347, 0.037, 1.083, 0.192, 0.037, 0.04), 5);
}

function building(X, y, Z) {
  const x = X, z = Z;
  add(rbox(x, y - 0.04, z - 0.5, 1.75, 0.04, 1.05, 0.012), 12); // three low steps
  add(rbox(x, y - 0.1, z - 0.5, 1.6, 0.025, 0.9, 0.01), 12);
  add(rbox(x, y - 0.16, z - 0.45, 1.45, 0.025, 0.75, 0.01), 12);
  add(rbox(x, y - 0.66, z, 1.25, 0.47, 0.15, 0.01), 1); // the back wall, navy
  add(rbox(x, y - 0.46, z - 0.16, 0.17, 0.27, 0.02, 0.008), 2); // a gold door on its face
  for (let i = 0; i < 6; i++) {
    const cx = -1.1 + i * 0.44;
    add(cyl(x - cx, y - 0.66, z - 0.7, 0.08, 0.44, 0.012), 12); // a column
    add(rbox(x - cx, y - 0.2, z - 0.7, 0.12, 0.02, 0.12, 0.008), 12);
    add(rbox(x - cx, y - 1.12, z - 0.7, 0.12, 0.025, 0.12, 0.008), 12);
  }
  add(rbox(x, y - 1.2, z - 0.6, 1.3, 0.06, 0.58, 0.01), 12); // the beam
  add(rbox(x, y - 1.2, z - 1.185, 1.3, 0.022, 0.012, 0.004), 2); // a thin gold band along its front
  const y0 = 1.26, w = 1.3, hh = 0.34, nn = 1 / Math.sqrt(1 + (hh / w) * (hh / w)); // the gable
  add(Math.max(Math.max(y0 - y, (Math.abs(x) * (hh / w) + (y - y0) - hh) * nn), Math.abs(z - 0.6) - 0.58), 12);
  const w2 = 1.05, h2 = 0.24, n2 = 1 / Math.sqrt(1 + (h2 / w2) * (h2 / w2)), yb = y0 + 0.035; // its inner field, navy, just proud of the front
  add(Math.max(Math.max(yb - y, (Math.abs(x) * (h2 / w2) + (y - yb) - h2) * n2), Math.abs(z - 1.18) - 0.02), 1);
}

const SCENES = {
  passbook: { f: passbook, ro: [1.9, 2.3, 3.0], ta: [0.15, 0.08, 0.0], fov: 0.38 },
  docs: { f: docs, ro: [1.5, 3.1, 3.1], ta: [-0.1, 0.25, 0.0], fov: 0.4 },
  family: { f: family, ro: [0.3, 2.16, 4.25], ta: [0.0, 0.62, 0.0], fov: 0.35 },
  building: { f: building, ro: [1.5, 3.0, 5.9], ta: [0.0, 0.75, 0.5], fov: 0.285 },
};
const S = SCENES[SCENE];

function map(x, y, z) { best = 1e9; mat = 0; add(y, 0); S.f(x, y, z); return best; }

// --- the marcher ---------------------------------------------------------------------------------------------------------------
const norm3 = (v) => { const l = Math.hypot(...v); return v.map((a) => a / l); };
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const fwd = norm3(sub(S.ta, S.ro)), right = norm3(cross(fwd, [0, 1, 0])), up = cross(right, fwd);
const KEY = norm3([-0.5, 0.82, 0.55]), FILL = norm3([0.7, 0.3, 0.4]);

function normal(x, y, z) {
  const e = 0.0007;
  const a = map(x + e, y - e, z - e), b = map(x - e, y - e, z + e), c = map(x - e, y + e, z - e), d = map(x + e, y + e, z + e);
  return norm3([e * 0 + (a - b - c + d), (-a - b + c + d), (-a + b - c + d)]);
}
function shadow(x, y, z) {
  let res = 1, t = 0.03;
  for (let i = 0; i < 48; i++) {
    const h = map(x + KEY[0] * t, y + KEY[1] * t, z + KEY[2] * t);
    res = Math.min(res, 9 * h / t);
    if (res < 0.002) return 0;
    t += Math.min(Math.max(h, 0.02), 0.35);
    if (t > 7) break;
  }
  return res * res * (3 - 2 * Math.max(res, 0));
}
function occlusion(x, y, z, n) {
  let occ = 0, k = 1;
  for (let i = 1; i <= 5; i++) {
    const h = 0.012 + 0.16 * i / 5, d = map(x + n[0] * h, y + n[1] * h, z + n[2] * h);
    occ += (h - d) * k; k *= 0.82;
  }
  return Math.min(Math.max(1 - 2.6 * occ, 0), 1);
}

function trace(u, v, edge) {
  const rd = norm3([fwd[0] + right[0] * u * S.fov + up[0] * v * S.fov, fwd[1] + right[1] * u * S.fov + up[1] * v * S.fov, fwd[2] + right[2] * u * S.fov + up[2] * v * S.fov]);
  let t = 0.2, hit = false;
  for (let i = 0; i < 160 && t < 24; i++) {
    const d = map(S.ro[0] + rd[0] * t, S.ro[1] + rd[1] * t, S.ro[2] + rd[2] * t);
    if (d < 0.0006 * t) { hit = true; break; }
    t += d * 0.9;
  }
  const fog = 1 - Math.exp(-0.022 * Math.max(t - 5, 0) * 1.6);
  if (!hit) return BG;
  const x = S.ro[0] + rd[0] * t, y = S.ro[1] + rd[1] * t, z = S.ro[2] + rd[2] * t;
  map(x, y, z);
  const hitMat = mat; // the marcher's own calls below overwrite the global
  const [alb, spec, shine] = MATS[hitMat];
  const n = normal(x, y, z), ao = occlusion(x, y, z, n), sh = shadow(x + n[0] * 0.004, y + n[1] * 0.004, z + n[2] * 0.004);
  const diff = Math.max(n[0] * KEY[0] + n[1] * KEY[1] + n[2] * KEY[2], 0), fill = Math.max(n[0] * FILL[0] + n[1] * FILL[1] + n[2] * FILL[2], 0);
  const sky = 0.5 + 0.5 * n[1];
  const hx = KEY[0] - rd[0], hy = KEY[1] - rd[1], hz = KEY[2] - rd[2], hl = Math.hypot(hx, hy, hz);
  const sp = spec * Math.pow(Math.max((n[0] * hx + n[1] * hy + n[2] * hz) / hl, 0), shine) * sh;
  const soft = (c) => (c < 0.8 ? c : 0.8 + 0.2 * Math.tanh((c - 0.8) / 0.2)); // a soft shoulder, so a white page does not clip hard
  const col = [0, 1, 2].map((k) => {
    if (hitMat === 0) { const q = sh * (0.55 + 0.45 * ao), tint = [0.56, 0.6, 0.7][k]; return BG[k] * (tint * (1 - q) + q); } // ground: the page colour, darker only in shadow
    const warm = [1.0, 0.93, 0.82][k], cool = [0.8, 0.88, 1.0][k];
    const light = alb[k] * (0.95 * diff * sh * warm + 0.18 * fill * cool * ao + (0.3 + 0.14 * sky) * ao * [1.0, 0.97, 0.95][k]) + sp * 0.9;
    return soft(light) * (1 - fog) + BG[k] * fog;
  });
  if (hitMat === 0) { const f = Math.min(1, Math.max(0, (edge - 0.5) / 0.46)), k = f * f * (3 - 2 * f); return col.map((c, i) => c * (1 - k) + BG[i] * k); }
  return col;
}

const px = Buffer.alloc(W * H * 4);
const aspect = W / H;
for (let j = 0; j < H; j++) {
  for (let i = 0; i < W; i++) {
    let r = 0, g = 0, b = 0;
    for (let sy = 0; sy < AA; sy++) for (let sx = 0; sx < AA; sx++) {
      const u = ((i + (sx + 0.5) / AA) / W * 2 - 1) * aspect, v = -((j + (sy + 0.5) / AA) / H * 2 - 1);
      const e = Math.pow(Math.pow(Math.abs(u / aspect), 4) + Math.pow(Math.abs(v), 4), 0.25), c = trace(u, v, e); r += c[0]; g += c[1]; b += c[2];
    }
    const enc = (q) => Math.round(255 * Math.min(1, Math.max(0, Math.pow(Math.max(q / (AA * AA), 0), 1 / 2.2))));
    const o = (j * W + i) * 4;
    px[o] = enc(r); px[o + 1] = enc(g); px[o + 2] = enc(b); px[o + 3] = 255;
  }
}

// --- a PNG, by hand (zlib is in Node) ---------------------------------------------------------------------------------------------
const crcTable = (() => { const t = []; for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
const crc = (buf) => { let c = 0xffffffff; for (const b of buf) c = crcTable[(c ^ b) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
const chunk = (type, data) => { const len = Buffer.alloc(4); len.writeUInt32BE(data.length); const td = Buffer.concat([Buffer.from(type), data]); const cr = Buffer.alloc(4); cr.writeUInt32BE(crc(td)); return Buffer.concat([len, td, cr]); };
const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(W, 0); ihdr.writeUInt32BE(H, 4); ihdr[8] = 8; ihdr[9] = 6;
const raw = Buffer.alloc((W * 4 + 1) * H);
for (let j = 0; j < H; j++) { raw[j * (W * 4 + 1)] = 0; px.copy(raw, j * (W * 4 + 1) + 1, j * W * 4, (j + 1) * W * 4); }
writeFileSync(OUT, Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(raw, { level: 9 })), chunk('IEND', Buffer.alloc(0))]));
console.log(`${SCENE} ${W}x${H} aa${AA} -> ${OUT}`);

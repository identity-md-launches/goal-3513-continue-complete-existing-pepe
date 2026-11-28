#!/usr/bin/env node
// PEPE RUN background pack check. Run from the repository root:
//   node media/backgrounds/check.mjs
// Node standard library only; Python 3 (standard library) is needed for the offline regeneration step.
// Exits non-zero on any failure; nothing is skipped silently.
import { readFileSync, readdirSync, statSync, mkdtempSync, rmSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { inflateSync } from 'node:zlib';
import { spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { worldIndexForDistance, selectWorld, transitionInto, layerSourceX } from './worlds.mjs';

const DIR = dirname(fileURLToPath(import.meta.url));
const sha256 = (b) => createHash('sha256').update(b).digest('hex');

// Reused delivery: launch-3506-deliver-one-production-parallax-world @ a3f782e, artifacts/backgrounds.png.
export const PRIOR = {
  pngSha256: '84d044cf05e95e67aa3d8aaa4734e77a049350f2e382a245bd4ebd16854ac18d',
  // sha256 of the decoded 960x384 RGBA8 pixels of that PNG (row-major, no filter bytes)
  pixelsSha256: '7536802b01499809b0da50a1729492183d92c31fb511541a8647509f631bab21',
};

// ---------- PNG decoding (all five filter types, 8-bit RGBA, non-interlaced) ----------
const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; }
  return t;
})();
function crc32(buf) { let c = 0xffffffff; for (const b of buf) c = CRC_TABLE[(c ^ b) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; }

export function decodePng(buf) {
  const SIG = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  if (!buf.subarray(0, 8).equals(SIG)) throw new Error('bad PNG signature');
  let off = 8, ihdr = null; const idat = []; let ended = false;
  while (off < buf.length) {
    const len = buf.readUInt32BE(off); const type = buf.subarray(off + 4, off + 8).toString('latin1');
    const data = buf.subarray(off + 8, off + 8 + len); const crc = buf.readUInt32BE(off + 8 + len);
    if (crc32(buf.subarray(off + 4, off + 8 + len)) !== crc) throw new Error(`bad CRC in ${type}`);
    if (type === 'IHDR') ihdr = { width: data.readUInt32BE(0), height: data.readUInt32BE(4), depth: data[8], color: data[9], interlace: data[12] };
    else if (type === 'IDAT') idat.push(data);
    else if (type === 'IEND') { ended = true; off += 12 + len; break; }
    off += 12 + len;
  }
  if (!ihdr || !ended) throw new Error('missing IHDR/IEND');
  if (off !== buf.length) throw new Error('trailing bytes after IEND');
  if (ihdr.depth !== 8 || ihdr.color !== 6 || ihdr.interlace !== 0) throw new Error('expected 8-bit RGBA non-interlaced');
  const raw = inflateSync(Buffer.concat(idat)); const { width: w, height: h } = ihdr; const stride = w * 4;
  if (raw.length !== h * (stride + 1)) throw new Error('bad IDAT length');
  const out = Buffer.alloc(h * stride);
  for (let y = 0; y < h; y++) {
    const f = raw[y * (stride + 1)]; const src = raw.subarray(y * (stride + 1) + 1, (y + 1) * (stride + 1));
    for (let i = 0; i < stride; i++) {
      const a = i >= 4 ? out[y * stride + i - 4] : 0, b = y ? out[(y - 1) * stride + i] : 0, c = y && i >= 4 ? out[(y - 1) * stride + i - 4] : 0;
      let v;
      if (f === 0) v = src[i]; else if (f === 1) v = src[i] + a; else if (f === 2) v = src[i] + b; else if (f === 3) v = src[i] + ((a + b) >> 1);
      else if (f === 4) { const p = a + b - c, pa = Math.abs(p - a), pb = Math.abs(p - b), pc = Math.abs(p - c); v = src[i] + (pa <= pb && pa <= pc ? a : pb <= pc ? b : c); }
      else throw new Error(`bad filter ${f}`);
      out[y * stride + i] = v & 255;
    }
  }
  return { width: w, height: h, data: out };
}

// ---------- helpers ----------
const failures = []; let passes = 0;
function ok(cond, msg) { if (cond) passes++; else failures.push(msg); return cond; }
function lum([r, g, b]) { const L = (v) => { v /= 255; return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }; return 0.2126 * L(r) + 0.7152 * L(g) + 0.0722 * L(b); }

function main() {
  const files = readdirSync(DIR).filter((f) => !f.startsWith('.') && statSync(join(DIR, f)).isFile());
  const read = (f) => readFileSync(join(DIR, f));
  for (const f of ['backgrounds.png', 'backgrounds.json', 'backgrounds.source.svg', 'build-atlas.py', 'worlds.mjs', 'check.mjs', 'README.md', 'provenance.json']) ok(files.includes(f), `missing ${f}`);
  if (failures.length) return finish();

  // size budget and omitted renders
  const total = files.reduce((n, f) => n + statSync(join(DIR, f)).size, 0);
  ok(total < 700 * 1024, `pack is ${total} bytes, budget 700 KiB`);
  for (const f of files) ok(!/concept|preview|reference/i.test(f) || f === 'README.md', `concept/preview/duplicate render must be omitted: ${f}`);
  console.log(`pack size ${total} bytes (${(total / 1024).toFixed(1)} KiB) across ${files.length} files`);

  const pngBuf = read('backgrounds.png');
  const img = decodePng(pngBuf); passes++;
  const meta = JSON.parse(read('backgrounds.json'));
  const W = img.width, H = img.height;
  const px = (x, y) => { const k = (y * W + x) * 4; return [img.data[k], img.data[k + 1], img.data[k + 2], img.data[k + 3]]; };
  const same = (a, b) => a[0] === b[0] && a[1] === b[1] && a[2] === b[2] && a[3] === b[3];

  // metadata invariants (original-path keys kept)
  ok(meta.image === 'backgrounds.png' && meta.atlas === 'backgrounds.png', 'image path');
  ok(meta.width === W && meta.height === H, `json size ${meta.width}x${meta.height} != png ${W}x${H}`);
  ok(H === 384 && W % 320 === 0 && W >= 960, 'atlas keeps 3 rows of 128 and >=3 columns of 320 (engine reads rows = height/128)');
  ok(meta.cellWidth === 320 && meta.cellHeight === 128, 'cell size 320x128');
  ok(meta.horizonY === 104 && meta.groundY === 104, 'horizonY 104');
  ok(JSON.stringify(meta.layerOrder) === '["far","mid","near"]', 'layerOrder far,mid,near');
  ok(meta.scrollRatios && meta.scrollRatios.far === 0.12 && meta.scrollRatios.mid === 0.38 && meta.scrollRatios.near === 0.72 && Object.keys(meta.scrollRatios).length === 3, 'scroll ratios 0.12/0.38/0.72');
  const expectWorlds = [['lily-marsh', 0], ['neon-rooftops', 400], ['ruined-observatory', 1000]];
  ok(meta.worlds.length === 3 && expectWorlds.every(([id, d], i) => meta.worlds[i].id === id && meta.worlds[i].startDistanceMeters === d && meta.worlds[i].suggestedStartMeters === d), 'worlds Lily Marsh 0 m / Neon Rooftops 400 m / Ruined Observatory 1000 m');
  ok(meta.worldSelection?.finalWorld === 'ruined-observatory' && meta.worldSelection?.finalWorldRetained === true, 'final world retained');
  ok(meta.groundStrip?.height === 128 - meta.horizonY && meta.groundStrip?.parallax === 1, 'ground strip spans horizon to cell bottom at ratio 1.0');
  ok(meta.transition?.physicsChanges === false, 'transitions are visual-only');

  // rectangles: inside atlas, aligned, non-overlapping; everything else is transparent black
  const rects = [];
  meta.worlds.forEach((w, row) => {
    ['far', 'mid', 'near'].forEach((l, col) => {
      const r = w.cells[l];
      ok(r.x === col * 320 && r.y === row * 128 && r.width === 320 && r.height === 128, `${w.id}.${l} rect`);
      const layer = w.layers.find((q) => q.id === l);
      ok(layer && JSON.stringify(layer.rect) === JSON.stringify(r) && layer.parallax === meta.scrollRatios[l], `${w.id}.${l} layers[] entry`);
      rects.push({ name: `${w.id}.${l}`, kind: l, ...r });
    });
    const g = w.ground;
    ok(g.width === 320 && g.height === 24 && g.x % 320 === 0 && g.x >= 960 && g.y === row * 128 + meta.horizonY, `${w.id}.ground rect sits on its row's horizon`);
    rects.push({ name: `${w.id}.ground`, kind: 'ground', ...g });
  });
  ok(meta.transitions.length === 2, 'two transitions');
  meta.transitions.forEach((t, i) => {
    ok(t.from === expectWorlds[i][0] && t.to === expectWorlds[i + 1][0] && t.atDistanceMeters === expectWorlds[i + 1][1], `transition ${i} endpoints/threshold`);
    ok(t.ground.width === 320 && t.ground.height === 24, `transition ${t.id} size`);
    rects.push({ name: `${t.id}`, kind: 'transition', t, ...t.ground });
  });
  const owner = new Int16Array(W * H).fill(-1);
  rects.forEach((r, i) => {
    ok(Number.isInteger(r.x) && Number.isInteger(r.y) && r.x >= 0 && r.y >= 0 && r.x + r.width <= W && r.y + r.height <= H, `${r.name} inside atlas`);
    for (let y = r.y; y < r.y + r.height; y++) for (let x = r.x; x < r.x + r.width; x++) {
      if (owner[y * W + x] !== -1) { ok(false, `${r.name} overlaps ${rects[owner[y * W + x]].name} at ${x},${y}`); return; }
      owner[y * W + x] = i;
    }
  });
  let stray = 0;
  for (let i = 0; i < W * H; i++) if (owner[i] === -1 && (img.data[i * 4] | img.data[i * 4 + 1] | img.data[i * 4 + 2] | img.data[i * 4 + 3])) stray++;
  ok(stray === 0, `${stray} non-transparent pixels outside declared rectangles`);

  // alpha, seams, horizon, play-corridor luminance
  const groundOf = Object.fromEntries(meta.worlds.map((w) => [w.id, w.ground]));
  for (const r of rects) {
    let bad = 0, dirty = 0, bright = 0;
    for (let y = r.y; y < r.y + r.height; y++) for (let x = r.x; x < r.x + r.width; x++) {
      const p = px(x, y);
      if (p[3] !== 0 && p[3] !== 255) bad++;
      if (p[3] === 0 && (p[0] | p[1] | p[2])) dirty++;
      if ((r.kind === 'far' || r.kind === 'ground' || r.kind === 'transition') && p[3] !== 255) bad++;
      const localY = r.kind === 'ground' || r.kind === 'transition' ? meta.horizonY + (y - r.y) : y - r.y;
      if (p[3] && localY >= 64 && lum(p) > 0.052 + 1e-9) bright++;
    }
    ok(bad === 0, `${r.name}: ${bad} pixels with wrong alpha`);
    ok(dirty === 0, `${r.name}: ${dirty} transparent pixels with RGB bleed`);
    ok(bright === 0, `${r.name}: ${bright} pixels above luminance cap 0.052 in play corridor`);
    let seam = 0;
    if (r.kind === 'transition') {
      const a = groundOf[r.t.from], b = groundOf[r.t.to];
      for (let y = 0; y < r.height; y++) {
        if (!same(px(r.x, r.y + y), px(a.x, a.y + y))) seam++;
        if (!same(px(r.x + 319, r.y + y), px(b.x, b.y + y))) seam++;
      }
      ok(seam === 0, `${r.name}: ${seam} seam mismatches against ${r.t.from} col 0 / ${r.t.to} col 0`);
    } else {
      for (let y = r.y; y < r.y + r.height; y++) if (!same(px(r.x, y), px(r.x + 319, y))) seam++;
      ok(seam === 0, `${r.name}: ${seam} rows where column 319 != column 0`);
    }
    if (r.kind === 'near' || r.kind === 'mid') {
      let opaqueGround = 0, clear = 0;
      for (let y = r.y + meta.horizonY; y < r.y + 128; y++) for (let x = r.x; x < r.x + 320; x++) { const a = px(x, y)[3]; if (a === 255) opaqueGround++; else clear++; }
      if (r.kind === 'near') ok(clear === 0, `${r.name}: ground band y104-127 not fully opaque (${clear})`);
      else ok(opaqueGround === 0, `${r.name}: mid scenery below horizon (${opaqueGround})`);
    }
  }

  // reused region identical to the prior delivery
  const h = createHash('sha256');
  for (let y = 0; y < 384; y++) h.update(img.data.subarray(y * W * 4, (y * W + 960) * 4));
  ok(h.digest('hex') === PRIOR.pixelsSha256, 'atlas x<960 differs from reused delivery a3f782e pixels');

  // threshold selection
  const cases = [[0, 0], [-5, 0], [NaN, 0], [399.999, 0], [400, 1], [999.99, 1], [1000, 2], [5000, 2], [1e9, 2], [Infinity, 2]];
  for (const [m, want] of cases) ok(worldIndexForDistance(m) === want, `worldIndexForDistance(${m}) should be ${want}`);
  ok(selectWorld(meta, 1500).id === 'ruined-observatory' && selectWorld(meta, 420).id === 'neon-rooftops' && selectWorld(meta, 10).id === 'lily-marsh', 'selectWorld from metadata');
  ok(transitionInto(meta, 'lily-marsh') === null && transitionInto(meta, 'ruined-observatory')?.from === 'neon-rooftops', 'transitionInto');
  ok(layerSourceX(1000, 0.72) === 80 && layerSourceX(-1, 0.12) === 319 && layerSourceX(0, 0.38) === 0, 'layerSourceX integer wrap');

  // editable SVG source reconstructs the atlas exactly
  const svg = read('backgrounds.source.svg').toString();
  const canvas = Buffer.alloc(W * H * 4);
  const gre = /<g id="([^"]+)" transform="translate\((\d+) (\d+)\)">([\s\S]*?)<\/g>/g; let gm, groups = 0;
  while ((gm = gre.exec(svg))) {
    groups++; const gx = +gm[2], gy = +gm[3];
    for (const pm of gm[4].matchAll(/<path fill="#([0-9a-f]{6})" d="([^"]+)"\/>/g)) {
      const rgb = Buffer.from(pm[1], 'hex');
      for (const sm of pm[2].matchAll(/M(\d+) (\d+)h(\d+)v1h-\3z/g)) {
        const y = gy + +sm[2];
        for (let x = gx + +sm[1], e = x + +sm[3]; x < e; x++) { const k = (y * W + x) * 4; canvas[k] = rgb[0]; canvas[k + 1] = rgb[1]; canvas[k + 2] = rgb[2]; canvas[k + 3] = 255; }
      }
    }
  }
  ok(groups === rects.length, `SVG has ${groups} groups, expected ${rects.length}`);
  ok(canvas.equals(img.data), 'SVG source does not reconstruct backgrounds.png exactly');

  // provenance hashes
  const prov = JSON.parse(read('provenance.json'));
  ok(prov.reusedFrom?.commit === 'a3f782e55ce88e390dbecf70fda55f819b0e6121' && prov.reusedFrom?.atlasSha256 === PRIOR.pngSha256, 'provenance names reused commit and atlas hash');
  for (const f of prov.files || []) ok(f.sha256 === sha256(read(f.path)) && f.bytes === statSync(join(DIR, f.path)).size, `provenance hash/size for ${f.path}`);
  ok((prov.files || []).some((f) => f.path === 'backgrounds.png'), 'provenance lists atlas');

  // offline regeneration
  const tmp = mkdtempSync(join(tmpdir(), 'pepe-bg-'));
  try {
    const r = spawnSync('python3', ['-I', join(DIR, 'build-atlas.py'), tmp], { encoding: 'utf8', timeout: 300000, env: { PATH: process.env.PATH, LANG: 'C.UTF-8' } });
    if (ok(r.status === 0, `regeneration failed: ${r.error || ''} ${r.stderr || ''}`.trim())) {
      const regen = decodePng(readFileSync(join(tmp, 'backgrounds.png')));
      ok(regen.width === W && regen.height === H && regen.data.equals(img.data), 'regenerated atlas pixels differ');
      const byteSame = readFileSync(join(tmp, 'backgrounds.png')).equals(pngBuf);
      console.log(`regenerated PNG bytes ${byteSame ? 'identical' : 'differ (zlib build) but pixels identical'}`);
      ok(readFileSync(join(tmp, 'backgrounds.json')).equals(read('backgrounds.json')), 'regenerated backgrounds.json differs');
      ok(readFileSync(join(tmp, 'backgrounds.source.svg')).equals(read('backgrounds.source.svg')), 'regenerated SVG differs');
    }
  } finally { rmSync(tmp, { recursive: true, force: true }); }

  console.log(`atlas ${W}x${H} sha256 ${sha256(pngBuf)}; ${rects.length} rectangles`);
  finish();
}

function finish() {
  for (const f of failures) console.log(`FAIL ${f}`);
  console.log(`${passes} checks passed, ${failures.length} failed`);
  process.exit(failures.length ? 1 : 0);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try { main(); } catch (e) { console.log(`FAIL ${e.stack || e}`); process.exit(1); }
}

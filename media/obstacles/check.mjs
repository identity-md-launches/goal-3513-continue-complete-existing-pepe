#!/usr/bin/env node
// PEPE RUN obstacle pack check. Run from the repository root:  node media/obstacles/check.mjs
// Node standard library only. Decodes every PNG itself (independent of the generator's encoder), checks
// every frame of every kind and world against the landed engine geometry (game/engine.mjs), the legacy v1
// sheet against the imported art, regeneration, preview, provenance and size budget. Exits 1 on any failure.
import { readFileSync, readdirSync, statSync, mkdtempSync, rmSync, existsSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { inflateSync } from 'node:zlib';
import { spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const DIR = dirname(fileURLToPath(import.meta.url));
const ROOT = join(DIR, '..', '..');
const sha256 = (b) => createHash('sha256').update(b).digest('hex');
const LEGACY_PNG_SHA256 = '8855ff088822342de9e29a48f93ca9772f59f34386b16a976f6b61e09ade777b'; // imported trunk 6b08ee0
const BUDGET = 400 * 1024;

let failures = 0, passes = 0;
function ok(cond, msg) { if (cond) passes++; else { failures++; console.error('FAIL ' + msg); } return !!cond; }
function section(t) { console.log('-- ' + t); }

// ---------- PNG decoding: all five filters, RGBA8, non-interlaced, CRC verified ----------
const CRC = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
const crc32 = (b) => { let c = 0xffffffff; for (const x of b) c = CRC[(c ^ x) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
export function decodePng(buf) {
  if (!buf.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))) throw new Error('bad PNG signature');
  let off = 8, ihdr = null, ended = false; const idat = [];
  while (off < buf.length) {
    const len = buf.readUInt32BE(off), type = buf.subarray(off + 4, off + 8).toString('latin1'), data = buf.subarray(off + 8, off + 8 + len);
    if (crc32(buf.subarray(off + 4, off + 8 + len)) !== buf.readUInt32BE(off + 8 + len)) throw new Error('bad CRC in ' + type);
    if (type === 'IHDR') ihdr = { w: data.readUInt32BE(0), h: data.readUInt32BE(4), depth: data[8], color: data[9], interlace: data[12] };
    else if (type === 'IDAT') idat.push(data);
    off += 12 + len;
    if (type === 'IEND') { ended = true; break; }
  }
  if (!ihdr || !ended || off !== buf.length) throw new Error('missing IHDR/IEND or trailing bytes');
  if (ihdr.depth !== 8 || ihdr.color !== 6 || ihdr.interlace !== 0) throw new Error('expected RGBA8 non-interlaced');
  const { w, h } = ihdr, stride = w * 4, raw = inflateSync(Buffer.concat(idat));
  if (raw.length !== h * (stride + 1)) throw new Error('bad IDAT length');
  const out = Buffer.alloc(h * stride);
  for (let y = 0; y < h; y++) {
    const f = raw[y * (stride + 1)], line = raw.subarray(y * (stride + 1) + 1, (y + 1) * (stride + 1));
    for (let i = 0; i < stride; i++) {
      const a = i >= 4 ? out[y * stride + i - 4] : 0, b = y > 0 ? out[(y - 1) * stride + i] : 0, c = y > 0 && i >= 4 ? out[(y - 1) * stride + i - 4] : 0;
      let p;
      if (f === 0) p = 0; else if (f === 1) p = a; else if (f === 2) p = b; else if (f === 3) p = (a + b) >> 1;
      else if (f === 4) { const q = a + b - c, pa = Math.abs(q - a), pb = Math.abs(q - b), pc = Math.abs(q - c); p = pa <= pb && pa <= pc ? a : pb <= pc ? b : c; }
      else throw new Error('bad filter ' + f);
      out[y * stride + i] = (line[i] + p) & 255;
    }
  }
  return { w, h, rgba: out };
}
const crop = (img, r) => { const o = Buffer.alloc(r.w * r.h * 4); for (let y = 0; y < r.h; y++) img.rgba.copy(o, y * r.w * 4, ((r.y + y) * img.w + r.x) * 4, ((r.y + y) * img.w + r.x + r.w) * 4); return o; };

// ---------- per-frame validation against engine geometry (exported for the self-test below) ----------
export function frameProblems(px, w, h, kind) {
  const p = [];
  const A = (x, y) => px[(y * w + x) * 4 + 3];
  let x0 = w, y0 = h, x1 = -1, y1 = -1, opaque = 0;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const a = A(x, y);
    if (a !== 0 && a !== 255) { p.push(`semi-transparent alpha ${a} at ${x},${y}`); return p; }
    if (a) { opaque++; x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y); }
  }
  if (x0 !== 0 || y0 !== 0 || x1 !== w - 1 || y1 !== h - 1) p.push(`visual bounds ${x0},${y0}-${x1},${y1} != collision rect 0,0-${w - 1},${h - 1}`);
  const cov = opaque / (w * h), minCov = kind.overhead ? 0.99 : 0.8;
  if (cov < minCov) p.push(`coverage ${cov.toFixed(3)} < ${minCov}`);
  for (let x = 0; x < w; x++) if (!A(x, h - 1)) { p.push(`bottom row gap at x=${x} (${kind.overhead ? 'safe-gap boundary' : 'ground contact'})`); break; }
  for (let x = 0; x < w; x++) { // every column one contiguous opaque run that reaches the bottom: no see-through holes
    let y = 0; while (y < h && !A(x, y)) y++;
    if (y > (kind.overhead ? 2 : Math.ceil(h / 3))) { p.push(`column ${x} starts at ${y}`); break; }
    let hole = false; for (; y < h; y++) if (!A(x, y)) hole = true;
    if (hole) { p.push(`hole in column ${x}`); break; }
  }
  if (kind.overhead) for (let y = h - kind.lipRows; y < h; y++) for (let x = 0; x < w; x++) if (!A(x, y)) { p.push(`lip row ${y} not solid`); y = h; break; }
  // silhouette edge must be the light outline so the boundary reads against any background
  for (let y = 0; y < h && p.length < 8; y++) for (let x = 0; x < w; x++) {
    if (!A(x, y)) continue;
    const edge = [[1, 0], [-1, 0], [0, 1], [0, -1]].some(([dx, dy]) => { const xx = x + dx, yy = y + dy; return xx < 0 || yy < 0 || xx >= w || yy >= h || !A(xx, yy); });
    if (!edge) continue;
    const o = (y * w + x) * 4, luma = 0.299 * px[o] + 0.587 * px[o + 1] + 0.114 * px[o + 2];
    if (luma < 200) { p.push(`dark edge pixel at ${x},${y}`); break; }
  }
  return p;
}
const maskOf = (px) => { const m = Buffer.alloc(px.length / 4); for (let i = 0; i < m.length; i++) m[i] = px[i * 4 + 3]; return m; };

async function main() {
  const engine = await import(pathToFileURL(join(ROOT, 'game', 'engine.mjs')).href);
  const gen = await import(pathToFileURL(join(DIR, 'generate.mjs')).href);
  const { buildLegacy } = await import(pathToFileURL(join(DIR, 'legacy-v1.mjs')).href);
  const meta = JSON.parse(readFileSync(join(DIR, 'obstacles.json'), 'utf8'));

  section('files and budget');
  const required = ['obstacles.png', 'obstacles-atlas.png', 'obstacles-preview.png', 'obstacles.json', 'generate.mjs', 'legacy-v1.mjs', 'build_obstacles.py', 'check.mjs', 'PROVENANCE.md', 'provenance.json', 'README.md'];
  for (const f of required) ok(existsSync(join(DIR, f)), 'missing ' + f);
  let total = 0; const walk = (d) => { for (const n of readdirSync(d)) { const p = join(d, n); const s = statSync(p); if (s.isDirectory()) walk(p); else total += s.size; } }; walk(DIR);
  ok(total < BUDGET, `pack is ${total} bytes, budget ${BUDGET}`);
  console.log(`pack size ${total} bytes (< ${BUDGET})`);

  section('engine geometry (game/engine.mjs is authoritative; physics untouched)');
  ok(engine.RULES_VERSION === gen.RULES_VERSION && meta.engine.rulesVersion === engine.RULES_VERSION, `rules version ${engine.RULES_VERSION}`);
  ok(JSON.stringify(engine.KIND_CODES) === JSON.stringify(meta.engine.kindCodes) && JSON.stringify(Object.keys(meta.kinds)) === JSON.stringify([...engine.KIND_CODES]), 'kind codes equal engine KIND_CODES');
  ok(meta.engine.player.widthPx === engine.PLAYER_WIDTH_PX && meta.engine.player.standHeightPx === engine.PLAYER_STAND_HEIGHT_PX && meta.engine.player.duckHeightPx === engine.PLAYER_DUCK_HEIGHT_PX, 'player box equals engine');
  const expected = { ground_small: [24, 30, 0], ground_tall: [22, 46, 0], ground_wide: [56, 28, 0], overhead: [64, 120, 30] }; // brief: 24x30, 22x46, 56x28, 64x120 bottom 30
  for (const id of engine.KIND_CODES) {
    const g = engine.OBSTACLE_KINDS[id], k = meta.kinds[id], gk = gen.KINDS.find((x) => x.id === id);
    ok(k && gk, 'kind present ' + id); if (!k || !gk) continue;
    for (const f of ['widthPx', 'heightPx', 'bottomPx', 'overhead']) ok(k[f] === g[f] && gk[f] === g[f], `${id}.${f} ${k[f]} == engine ${g[f]}`);
    ok(JSON.stringify([g.widthPx, g.heightPx, g.bottomPx]) === JSON.stringify(expected[id]), `${id} engine geometry is the briefed ${expected[id]}`);
    ok(k.sourceSize.w === g.widthPx && k.sourceSize.h === g.heightPx, `${id} sourceSize`);
    ok(JSON.stringify(k.solidBounds) === JSON.stringify({ x: 0, y: 0, w: g.widthPx, h: g.heightPx }), `${id} solidBounds = full collision rect`);
    ok(k.anchor.name === 'bottom-left' && k.anchor.x === 0 && k.anchor.y === g.heightPx && k.anchor.worldYPx === g.bottomPx, `${id} anchor maps frame (0,h) to (xPx, bottomPx)`);
    ok(k.action === (g.overhead ? 'duck' : 'jump'), `${id} action`);
  }

  section('overhead safe gap (engine collision function)');
  const oh = engine.OBSTACLE_KINDS.overhead, sg = meta.kinds.overhead.safeGap;
  const ob = { xMm: -10, widthPx: oh.widthPx, bottomPx: oh.bottomPx, heightPx: oh.heightPx };
  ok(engine.overlapsPlayer(ob, 0, true) === false, 'ducking runner on the ground passes under the overhead');
  ok(engine.overlapsPlayer(ob, 0, false) === true, 'standing runner on the ground hits the overhead');
  ok(sg.heightPx === oh.bottomPx && sg.artBottomWorldPx === oh.bottomPx && sg.artBottomRowInFrame === oh.heightPx - 1 && sg.clearsDucking === true && sg.blocksStanding === true, 'safeGap metadata matches engine');
  // the bottom art row drawn by the render contract lands exactly on bottomPx
  const GROUND_Y = 168, top = GROUND_Y - oh.bottomPx - oh.heightPx, bottomRowScreen = top + oh.heightPx - 1;
  ok(GROUND_Y - bottomRowScreen - 1 === oh.bottomPx, 'bottom art row sits on the underside of the collision rect');
  for (const id of ['ground_small', 'ground_tall', 'ground_wide']) {
    const g = engine.OBSTACLE_KINDS[id];
    ok(engine.overlapsPlayer({ xMm: -10, ...g }, 0, true) && engine.overlapsPlayer({ xMm: -10, ...g }, 0, false), `${id} cannot be ducked`);
  }

  section('worlds (media/backgrounds/backgrounds.json)');
  const bg = JSON.parse(readFileSync(join(ROOT, 'media', 'backgrounds', 'backgrounds.json'), 'utf8'));
  const bgW = bg.worlds.map((w) => `${w.id}@${w.startDistanceMeters}`).join(','), myW = meta.worldSelection.worlds.map((w) => `${w.id}@${w.startDistanceMeters}`).join(',');
  ok(bgW === myW, `world list ${myW} == backgrounds ${bgW}`);

  section('legacy v1 sheet (imported art preserved)');
  const legacyBuf = readFileSync(join(DIR, 'obstacles.png')), legacy = decodePng(legacyBuf), port = buildLegacy();
  ok(sha256(legacyBuf) === LEGACY_PNG_SHA256, 'obstacles.png bytes unchanged from the imported trunk');
  ok(legacy.w === 256 && legacy.h === 128 && legacy.rgba.equals(port.rgba), 'legacy-v1.mjs reproduces every pixel of obstacles.png');
  ok(meta.image === 'obstacles.png' && meta.cell.w === 64 && meta.columns === 4 && meta.rows === 2 && JSON.stringify(meta.obstacles) === JSON.stringify(port.obstacles), 'v1 metadata keys kept for the current renderer');

  section('engine atlas: every frame, every kind, every world');
  const atlas = decodePng(readFileSync(join(DIR, 'obstacles-atlas.png')));
  ok(atlas.w === meta.atlas.width && atlas.h === meta.atlas.height, `atlas ${atlas.w}x${atlas.h}`);
  const covered = new Uint8Array(atlas.w * atlas.h);
  let frames = 0;
  for (const id of engine.KIND_CODES) {
    const k = meta.kinds[id], g = engine.OBSTACLE_KINDS[id];
    ok(k.frameCount === 4 && k.frameDurationsMs.length === k.frameCount && k.frameDurationsMs.every((d) => Number.isInteger(d) && d >= 50 && d <= 500) && k.loopMs === k.frameDurationsMs.reduce((a, b) => a + b, 0), `${id} frame timing`);
    ok(JSON.stringify(Object.keys(k.variants)) === JSON.stringify(bg.worlds.map((w) => w.id)), `${id} has one variant per world`);
    const kindMask = [], worldSig = [];
    for (const [wid, v] of Object.entries(k.variants)) {
      ok(v.frames.length === k.frameCount, `${id}/${wid} frame count`);
      const pxs = [];
      v.frames.forEach((f, i) => {
        const r = f.sourceRect; frames++;
        ok(f.index === i && f.durationMs === k.frameDurationsMs[i], `${id}/${wid}#${i} index/duration`);
        if (!ok(r.w === g.widthPx && r.h === g.heightPx && r.x >= 1 && r.y >= 1 && r.x + r.w < atlas.w && r.y + r.h < atlas.h, `${id}/${wid}#${i} rect ${JSON.stringify(r)} is engine size and inside atlas with gutter`)) return;
        for (let y = r.y - 1; y <= r.y + r.h; y++) for (let x = r.x - 1; x <= r.x + r.w; x++) { // rect plus 1 px gutter ring is exclusive
          const inside = x >= r.x && x < r.x + r.w && y >= r.y && y < r.y + r.h;
          if (inside) { if (!ok(covered[y * atlas.w + x] === 0, `${id}/${wid}#${i} overlaps another frame or its gutter`)) return; covered[y * atlas.w + x] = 1; }
          else if (covered[y * atlas.w + x] === 1) { ok(false, `${id}/${wid}#${i} gutter shared with another frame`); return; }
        }
        const px = crop(atlas, r);
        const probs = frameProblems(px, r.w, r.h, { overhead: g.overhead, lipRows: 6 });
        ok(probs.length === 0, `${id}/${wid}#${i}: ${probs.join('; ')}`);
        pxs.push(px);
      });
      if (pxs.length !== k.frameCount) continue;
      const m0 = maskOf(pxs[0]);
      ok(pxs.every((p) => maskOf(p).equals(m0)), `${id}/${wid} silhouette identical in every frame (animation is interior only)`);
      for (let a = 0; a < pxs.length; a++) for (let b = a + 1; b < pxs.length; b++) ok(!pxs[a].equals(pxs[b]), `${id}/${wid} frames ${a} and ${b} differ (animated)`);
      kindMask.push(m0); worldSig.push(sha256(pxs[0]));
    }
    ok(kindMask.every((m) => m.equals(kindMask[0])), `${id} silhouette identical across worlds`);
    ok(new Set(worldSig).size === worldSig.length, `${id} world variants are visually distinct`);
  }
  ok(frames === 4 * 4 * bg.worlds.length, `${frames} frames checked`);
  let stray = 0;
  for (let i = 0; i < covered.length; i++) if (!covered[i] && atlas.rgba[i * 4 + 3] !== 0) stray++;
  ok(stray === 0, `${stray} opaque pixels outside frame rects`);
  // frames in one world row share a bottom line, so per-world art aligns to the ground the same way
  for (const w of bg.worlds) { const bottoms = new Set(engine.KIND_CODES.flatMap((id) => meta.kinds[id].variants[w.id].frames.map((f) => f.sourceRect.y + f.sourceRect.h))); ok(bottoms.size === 1, `${w.id} frames bottom-aligned`); }

  section('validator self-test (mutated frames must be rejected)');
  const r0 = meta.kinds.overhead.variants['lily-marsh'].frames[0].sourceRect, base = crop(atlas, r0);
  const mut = (fn) => { const p = Buffer.from(base); fn(p); return frameProblems(p, r0.w, r0.h, { overhead: true, lipRows: 6 }).length > 0; };
  ok(mut((p) => { p[((r0.h - 1) * r0.w + 10) * 4 + 3] = 0; }), 'hole in safe-gap boundary row rejected');
  ok(mut((p) => { for (let x = 0; x < r0.w; x++) p[((r0.h - 1) * r0.w + x) * 4 + 3] = 0; }), 'art raised 1 px above bottomPx rejected');
  ok(mut((p) => { p[(60 * r0.w + 30) * 4 + 3] = 128; }), 'semi-transparent pixel rejected');
  ok(mut((p) => { p[(60 * r0.w + 30) * 4 + 3] = 0; }), 'see-through hole rejected');

  section('regeneration (generator output == committed files)');
  const tmp = mkdtempSync(join(tmpdir(), 'obstacles-regen-'));
  try {
    const run = spawnSync(process.execPath, [join(DIR, 'generate.mjs'), '--out', tmp], { encoding: 'utf8' });
    ok(run.status === 0, 'generate.mjs exited ' + run.status + ' ' + (run.stderr || ''));
    if (run.status === 0) {
      ok(readFileSync(join(tmp, 'obstacles.json')).equals(readFileSync(join(DIR, 'obstacles.json'))), 'obstacles.json regenerates byte for byte');
      for (const f of ['obstacles-atlas.png', 'obstacles-preview.png']) {
        const a = decodePng(readFileSync(join(tmp, f))), b = decodePng(readFileSync(join(DIR, f)));
        ok(a.w === b.w && a.h === b.h && a.rgba.equals(b.rgba), `${f} regenerates pixel for pixel`);
        if (!readFileSync(join(tmp, f)).equals(readFileSync(join(DIR, f)))) console.log(`note: ${f} compressed bytes differ (zlib build), pixels compared instead`);
      }
    }
  } finally { rmSync(tmp, { recursive: true, force: true }); }

  section('preview');
  const prev = decodePng(readFileSync(join(DIR, 'obstacles-preview.png'))), P = meta.preview;
  ok(prev.w === P.width && prev.h === P.height, `preview ${prev.w}x${prev.h}`);
  bg.worlds.forEach((w, wi) => {
    for (const id of engine.KIND_CODES) {
      const g = engine.OBSTACLE_KINDS[id], r = meta.kinds[id].variants[w.id].frames[0].sourceRect, fr = crop(atlas, r);
      const ox = P.sceneXs[id] * P.scale, oy = wi * 192 * P.scale + (P.groundY - g.bottomPx - g.heightPx) * P.scale;
      let bad = 0;
      for (let y = 0; y < g.heightPx * P.scale; y++) for (let x = 0; x < g.widthPx * P.scale; x++) {
        const s = (Math.floor(y / P.scale) * g.widthPx + Math.floor(x / P.scale)) * 4; if (!fr[s + 3]) continue;
        const d = ((oy + y) * prev.w + ox + x) * 4; if (prev.rgba.compare(fr, s, s + 4, d, d + 4) !== 0) bad++;
      }
      ok(bad === 0, `preview shows ${w.id}/${id} at its simulation rect (${bad} mismatches)`);
    }
  });

  section('provenance');
  const pv = JSON.parse(readFileSync(join(DIR, 'provenance.json'), 'utf8'));
  ok(pv.previousChild && pv.previousChild.id === '3eff63b4-ac65-42a0-af2c-1e96d2124a99' && pv.previousChild.state === 'blocked' && pv.previousChild.deliveredCommit === null && /create_image/.test(pv.previousChild.error), 'previous child recorded as blocked with no delivered commit');
  ok(pv.externalImageServices === false && typeof pv.rights === 'string' && pv.rights.length > 20, 'rights stated, no external image service');
  ok(pv.pixelsSha256 && pv.pixelsSha256['obstacles-atlas.png'] === sha256(atlas.rgba) && pv.pixelsSha256['obstacles.png'] === sha256(legacy.rgba) && pv.pixelsSha256['obstacles-preview.png'] === sha256(prev.rgba), 'provenance pixel hashes match delivered images');

  console.log(`\n${passes} passed, ${failures} failed`);
  if (failures) { console.error('obstacles check FAILED'); process.exit(1); }
  console.log('obstacles check OK');
}
main().catch((e) => { console.error('FAIL ' + (e && e.stack || e)); process.exit(1); });

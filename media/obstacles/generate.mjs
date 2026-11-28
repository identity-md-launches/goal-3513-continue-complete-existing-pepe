#!/usr/bin/env node
// PEPE RUN obstacle pack generator (editable source, Node standard library only, deterministic).
//   node media/obstacles/generate.mjs            -> rewrites obstacles-atlas.png, obstacles-preview.png, obstacles.json
//   node media/obstacles/generate.mjs --out DIR  -> writes the same three files into DIR
// check.mjs calls buildAll() in-process: no child process, no temporary directory.
// The legacy 256x128 sheet obstacles.png is NOT rewritten: it is the imported v1 art, reproduced pixel for
// pixel by legacy-v1.mjs and verified by check.mjs.
//
// Every frame is drawn at the exact engine size of its kind (game/engine.mjs OBSTACLE_KINDS), so drawing it
// 1:1 over the simulation rect makes the visible art the collision box: opaque pixels touch all four
// edges, the silhouette is identical in every frame and only interior colours animate.
import { writeFileSync, mkdirSync } from 'node:fs';
import { deflateSync } from 'node:zlib';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildLegacy } from './legacy-v1.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));

// Engine geometry, copied from game/engine.mjs (rules peperun-physics/2). check.mjs fails if they diverge;
// this pack never changes physics, it follows it.
export const RULES_VERSION = 'peperun-physics/2';
export const KINDS = [
  { id: 'ground_small', widthPx: 24, bottomPx: 0, heightPx: 30, overhead: false, action: 'jump', teeth: 3, crownH: 8, tips: [2, 0, 2] },
  { id: 'ground_tall', widthPx: 22, bottomPx: 0, heightPx: 46, overhead: false, action: 'jump', teeth: 2, crownH: 7, tips: [0, 1] },
  { id: 'ground_wide', widthPx: 56, bottomPx: 0, heightPx: 28, overhead: false, action: 'jump', teeth: 5, crownH: 6, tips: [2, 1, 0, 1, 2] },
  { id: 'overhead', widthPx: 64, bottomPx: 30, heightPx: 120, overhead: true, action: 'duck', lipH: 6 },
];
export const PLAYER = { widthPx: 32, standHeightPx: 44, duckHeightPx: 24 };
export const FRAMES = 4;
export const FRAME_MS = [120, 120, 120, 120];
export const GUTTER = 2;
// World ids and start distances must equal media/backgrounds/backgrounds.json worlds[] (checked).
export const WORLDS = [
  {
    id: 'lily-marsh', startDistanceMeters: 0, theme: 'bramble thorn crates and violet sluice gate (v1 palette)',
    ground: { body: [190, 24, 78], grain: [150, 14, 62], hi: [255, 90, 140], bandA: [60, 20, 70], bandB: [255, 214, 64] },
    over: { a: [92, 40, 235], b: [44, 18, 120], bar: [130, 90, 255], rail: [30, 12, 84], lip: [255, 244, 170], on: [255, 60, 60], off: [120, 40, 40] },
  },
  {
    id: 'neon-rooftops', startDistanceMeters: 400, theme: 'electric vent stacks and hazard-striped billboard gantry',
    ground: { body: [0, 150, 190], grain: [0, 105, 140], hi: [140, 255, 255], bandA: [30, 10, 60], bandB: [255, 60, 200] },
    over: { a: [255, 120, 0], b: [40, 20, 10], bar: [255, 190, 60], rail: [70, 30, 10], lip: [190, 255, 250], on: [255, 40, 200], off: [90, 20, 80] },
  },
  {
    id: 'ruined-observatory', startDistanceMeters: 1000, theme: 'cracked rune stones and hanging brass lintel',
    ground: { body: [128, 108, 88], grain: [96, 80, 64], hi: [255, 220, 120], bandA: [40, 32, 28], bandB: [230, 180, 60] },
    over: { a: [70, 90, 110], b: [30, 40, 52], bar: [200, 160, 70], rail: [20, 26, 34], lip: [255, 236, 190], on: [120, 200, 255], off: [40, 70, 100] },
  },
];
const OUT_LIGHT = [244, 241, 255], OUT_DARK = [20, 8, 38];
const mod = (a, b) => ((a % b) + b) % b;

// ---------- silhouettes (frame independent) ----------
export function silhouette(kind) {
  const { widthPx: w, heightPx: h } = kind;
  const m = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    let on;
    if (kind.overhead) on = !(x + y < 2 || (w - 1 - x) + y < 2); // 1-2 px chamfer on the top corners only
    else if (y >= kind.crownH) on = true; // full-width body down to the ground line
    else {
      // crown of triangular teeth; tooth i spans [i*w/n, (i+1)*w/n), tip at row tips[i]
      const tw = w / kind.teeth, i = Math.min(kind.teeth - 1, Math.floor(x / tw));
      const cx = Math.floor(i * tw + tw / 2), tip = kind.tips[i];
      on = y >= tip && Math.abs(x - cx) <= (tw / 2) * (y - tip) / (kind.crownH - tip) + 0.5;
    }
    m[y * w + x] = on ? 1 : 0;
  }
  return m;
}

function ringDistance(m, w, h, x, y) {
  const inm = (xx, yy) => xx >= 0 && xx < w && yy >= 0 && yy < h && m[yy * w + xx] === 1;
  for (let d = 1; d <= 2; d++) for (let dx = -d; dx <= d; dx++) for (let dy = -d; dy <= d; dy++) {
    if (Math.abs(dx) + Math.abs(dy) <= d && !inm(x + dx, y + dy)) return d;
  }
  return 0;
}

// ---------- interior colour (the only animated part) ----------
function groundColour(kind, P, x, y, fr) {
  const { widthPx: w, heightPx: h } = kind;
  const band = kind.id === 'ground_tall' ? 6 : 8;
  if (y >= h - band) return mod((x + y + fr * 2) >> 2, 2) === 0 ? P.bandA : P.bandB; // scrolling chevrons, period 8, step 2
  let c = P.body;
  if (mod(x + y, 7) === 0 || mod(x, 12) === 11) c = P.grain;
  if (kind.id === 'ground_tall' && mod(y, 10) === 4 && mod(Math.floor(y / 10) - fr, FRAMES) === 0) c = P.hi; // rune bands pulse upward
  const tw = w / kind.teeth;
  for (let i = 0; i < kind.teeth; i++) {
    const cx = Math.floor(i * tw + tw / 2);
    if (Math.abs(x - cx) <= (kind.id === 'ground_wide' ? 1 : 0) && y >= kind.tips[i] + 3 && y < h - band - 1 && mod(y + fr * 3, 12) < 4) c = P.hi; // glow climbs each tooth
  }
  return c;
}
function overheadColour(kind, P, x, y, fr) {
  const { widthPx: w, heightPx: h } = kind;
  const lipTop = h - kind.lipH;
  if (y >= lipTop) { // bright underside lip marks the safe-gap boundary; stable except blinking lamps
    if (y === h - 4 && mod(x, 8) === 4) return mod(Math.floor(x / 8) + fr, FRAMES) === 0 ? P.on : P.off;
    return P.lip;
  }
  if (y === lipTop - 1) return OUT_DARK;
  if (x <= 6 || x >= w - 7) return mod(y, 8) === 3 ? P.bar : P.rail; // side rails with rivets
  if (mod(y, 24) <= 2) return P.bar; // cross bars
  return mod(Math.floor((x - y + fr * 3) / 6), 2) === 0 ? P.a : P.b; // diagonal hazard stripes, period 12, step 3
}

export function renderFrame(kind, world, fr) {
  const { widthPx: w, heightPx: h } = kind;
  const m = silhouette(kind);
  const px = Buffer.alloc(w * h * 4);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    if (!m[y * w + x]) continue;
    const d = ringDistance(m, w, h, x, y);
    const c = d === 1 ? OUT_LIGHT : d === 2 ? OUT_DARK
      : kind.overhead ? overheadColour(kind, world.over, x, y, fr) : groundColour(kind, world.ground, x, y, fr);
    const o = (y * w + x) * 4; px[o] = c[0]; px[o + 1] = c[1]; px[o + 2] = c[2]; px[o + 3] = 255;
  }
  return px;
}

// ---------- layout ----------
export function layout() {
  const rowH = Math.max(...KINDS.map((k) => k.heightPx));
  const width = GUTTER + KINDS.reduce((s, k) => s + FRAMES * (k.widthPx + GUTTER), 0);
  const height = GUTTER + WORLDS.length * (rowH + GUTTER);
  const rects = {};
  WORLDS.forEach((wd, wi) => {
    let x = GUTTER; const y0 = GUTTER + wi * (rowH + GUTTER);
    for (const k of KINDS) for (let f = 0; f < FRAMES; f++) {
      // ground kinds sit on the row's bottom edge, overhead fills the row: all bottoms share one line
      (rects[`${wd.id}/${k.id}`] ||= []).push({ x, y: y0 + rowH - k.heightPx, w: k.widthPx, h: k.heightPx });
      x += k.widthPx + GUTTER;
    }
  });
  return { width, height, rowH, rects };
}

// ---------- PNG encoding ----------
// Own CRC-32 (zlib.crc32 only exists in recent Node releases).
const CRC_TABLE = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
function crc32(b) { let c = 0xffffffff; for (const x of b) c = CRC_TABLE[(c ^ x) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; }
export function encodePng(rgba, w, h) {
  const raw = Buffer.alloc(h * (w * 4 + 1));
  for (let y = 0; y < h; y++) rgba.copy(raw, y * (w * 4 + 1) + 1, y * w * 4, (y + 1) * w * 4);
  const chunk = (t, d) => {
    const len = Buffer.alloc(4); len.writeUInt32BE(d.length);
    const td = Buffer.concat([Buffer.from(t, 'latin1'), d]); const c = Buffer.alloc(4); c.writeUInt32BE(crc32(td) >>> 0);
    return Buffer.concat([len, td, c]);
  };
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr[8] = 8; ihdr[9] = 6;
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', deflateSync(raw, { level: 9 })), chunk('IEND', Buffer.alloc(0))]);
}
function blit(dst, dw, src, sw, sh, dx, dy, scale = 1) {
  for (let y = 0; y < sh * scale; y++) for (let x = 0; x < sw * scale; x++) {
    const s = (Math.floor(y / scale) * sw + Math.floor(x / scale)) * 4;
    if (src[s + 3] === 0) continue;
    const o = ((dy + y) * dw + dx + x) * 4; src.copy(dst, o, s, s + 4);
  }
}

export function buildAtlas() {
  const L = layout();
  const rgba = Buffer.alloc(L.width * L.height * 4);
  for (const wd of WORLDS) for (const k of KINDS) L.rects[`${wd.id}/${k.id}`].forEach((r, f) => blit(rgba, L.width, renderFrame(k, wd, f), r.w, r.h, r.x, r.y));
  return { ...L, rgba };
}

// Preview: one 320x192 scene per world (renderer view height 192, ground line y=168, as web/js/render.mjs),
// every kind at its simulation rect, a standing (green) and a ducking (gold) player outline, scaled x2.
export const PREVIEW = { viewW: 320, viewH: 192, groundY: 168, scale: 2, xs: { ground_small: 24, ground_tall: 84, ground_wide: 140, overhead: 236 } };
export function buildPreview(frameIndex = 0) {
  const { viewW, viewH, groundY, scale, xs } = PREVIEW;
  const W = viewW * scale, H = viewH * scale * WORLDS.length;
  const rgba = Buffer.alloc(W * H * 4);
  const fill = (x, y, w, h, c) => { for (let yy = y; yy < y + h; yy++) for (let xx = x; xx < x + w; xx++) { const o = (yy * W + xx) * 4; rgba[o] = c[0]; rgba[o + 1] = c[1]; rgba[o + 2] = c[2]; rgba[o + 3] = 255; } };
  const box = (x, y, w, h, c) => { fill(x, y, w, scale, c); fill(x, y + h - scale, w, scale, c); fill(x, y, scale, h, c); fill(x + w - scale, y, scale, h, c); };
  WORLDS.forEach((wd, wi) => {
    const oy = wi * viewH * scale;
    fill(0, oy, W, viewH * scale, [5, 8, 5]);
    fill(0, oy + groundY * scale, W, 2 * scale, [57, 255, 20]);
    for (const k of KINDS) {
      const top = groundY - k.bottomPx - k.heightPx;
      blit(rgba, W, renderFrame(k, wd, frameIndex), k.widthPx, k.heightPx, xs[k.id] * scale, oy + top * scale, scale);
    }
    const ox = xs.overhead + 16;
    box(ox * scale, oy + (groundY - PLAYER.duckHeightPx) * scale, PLAYER.widthPx * scale, PLAYER.duckHeightPx * scale, [255, 210, 63]);
    box(4 * scale, oy + (groundY - PLAYER.standHeightPx) * scale, 16 * scale, PLAYER.standHeightPx * scale, [57, 255, 20]);
  });
  return { rgba, width: W, height: H };
}

// ---------- metadata ----------
export function buildMetadata() {
  const L = layout();
  const legacy = buildLegacy();
  const kinds = {};
  for (const k of KINDS) {
    const e = {
      widthPx: k.widthPx, heightPx: k.heightPx, bottomPx: k.bottomPx, overhead: k.overhead, action: k.action,
      sourceSize: { w: k.widthPx, h: k.heightPx },
      solidBounds: { x: 0, y: 0, w: k.widthPx, h: k.heightPx },
      anchor: { name: 'bottom-left', x: 0, y: k.heightPx, worldXPx: 'xPx (obstacle leading edge)', worldYPx: k.bottomPx, note: 'frame pixel (0,h) sits on the simulation rect corner (xPx, bottomPx); draw 1:1, never stretch or offset' },
      frameCount: FRAMES, frameDurationsMs: FRAME_MS, loopMs: FRAME_MS.reduce((a, b) => a + b, 0), loop: true,
      frameClock: 'frame = floor(elapsedMs / 120) % 4 (cosmetic only; never affects simulation)',
      stableSilhouette: true,
      variants: Object.fromEntries(WORLDS.map((wd) => [wd.id, { frames: L.rects[`${wd.id}/${k.id}`].map((r, i) => ({ index: i, durationMs: FRAME_MS[i], sourceRect: r })) }])),
    };
    if (k.overhead) e.safeGap = {
      fromGroundPx: 0, toGroundPx: k.bottomPx, heightPx: k.bottomPx,
      artBottomRowInFrame: k.heightPx - 1, artBottomWorldPx: k.bottomPx,
      underLipRows: k.lipH,
      duckHeightPx: PLAYER.duckHeightPx, standHeightPx: PLAYER.standHeightPx,
      clearsDucking: PLAYER.duckHeightPx <= k.bottomPx, blocksStanding: PLAYER.standHeightPx > k.bottomPx,
      note: 'the bottom opaque row is the exact underside of the collision rect; nothing is drawn in the 30 px gap',
    };
    kinds[k.id] = e;
  }
  return {
    schemaVersion: 2,
    // ---- v1 keys, unchanged meaning, still read by the current web/js/render.mjs ----
    image: 'obstacles.png', size: { w: legacy.width, h: legacy.height }, cell: { w: 64, h: 64 }, columns: 4, rows: 2,
    coordinateOrigin: 'cell top-left, y down, pixels',
    collisionNote: 'v1 sheet: solidBounds are the stable silhouette bounding box; superseded by atlas/kinds below, which match the engine rects exactly',
    obstacles: legacy.obstacles,
    // ---- v2 engine-exact atlas ----
    engine: { rulesVersion: RULES_VERSION, source: 'game/engine.mjs OBSTACLE_KINDS', kindCodes: KINDS.map((k) => k.id), player: PLAYER, physicsChanged: false },
    atlas: {
      image: 'obstacles-atlas.png', width: L.width, height: L.height, format: 'PNG RGBA8, binary alpha (0 or 255)', gutterPx: GUTTER,
      coordinateOrigin: 'atlas top-left, y down, pixels', sampling: 'nearest neighbour, imageSmoothingEnabled=false',
      layout: 'one row per world (rows bottom-aligned); per row the kinds in kindCodes order, 4 frames each, separated by transparent gutters',
    },
    render: {
      destRect: 'x = RUNNER_FRONT_X + xPx, y = GROUND_Y - bottomPx - heightPx, w = widthPx, h = heightPx (logical px)',
      draw: 'ctx.drawImage(atlas, r.x, r.y, r.w, r.h, x, y, r.w, r.h) with r = kinds[kind].variants[world].frames[frame].sourceRect',
      visualEqualsCollision: true,
      fallback: 'if the atlas or a kind is missing, fill the dest rect (renderer fallback) - never guess another kind',
    },
    worldSelection: { source: 'media/backgrounds/backgrounds.json worlds[].startDistanceMeters (greatest start <= distance m, media/backgrounds/worlds.mjs)', worlds: WORLDS.map((w) => ({ id: w.id, startDistanceMeters: w.startDistanceMeters, theme: w.theme })) },
    kinds,
    preview: { image: 'obstacles-preview.png', width: PREVIEW.viewW * PREVIEW.scale, height: PREVIEW.viewH * PREVIEW.scale * WORLDS.length, scale: PREVIEW.scale, frame: 0, sceneXs: PREVIEW.xs, groundY: PREVIEW.groundY },
  };
}

export function buildAll() {
  const atlas = buildAtlas();
  const prev = buildPreview(0);
  return {
    'obstacles-atlas.png': encodePng(atlas.rgba, atlas.width, atlas.height),
    'obstacles-preview.png': encodePng(prev.rgba, prev.width, prev.height),
    'obstacles.json': Buffer.from(JSON.stringify(buildMetadata(), null, 2) + '\n'),
  };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const i = process.argv.indexOf('--out');
  const out = i >= 0 ? resolve(process.argv[i + 1]) : HERE;
  mkdirSync(out, { recursive: true });
  for (const [name, buf] of Object.entries(buildAll())) { writeFileSync(join(out, name), buf); console.log(`${name} ${buf.length} bytes`); }
}

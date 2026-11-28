// Deterministic, generic gameplay effects.  These are overlays, never player bodies.
import { CELL, hex2rgb } from './rig.mjs';

export const EFFECT_COLUMNS = [
  { col: 0, name: 'hit-1' }, { col: 1, name: 'hit-2' },
  { col: 2, name: 'death-1' }, { col: 3, name: 'death-2' },
  { col: 4, name: 'revive-1' }, { col: 5, name: 'revive-2' },
];
export const EFFECT_W = CELL * EFFECT_COLUMNS.length;
export const EFFECT_H = CELL;
export const EFFECT_ANIMATIONS = {
  hit: { columns: [0, 1], frameMs: [70, 90], loop: false, overlay: true, note: 'Play at the collision point; it does not alter player collision.' },
  death: { columns: [2, 3], frameMs: [160, 420], loop: false, overlay: true, note: 'Play once when a verified run ends; it does not alter score or collision.' },
  revive: { columns: [4, 5], frameMs: [110, 260], loop: false, overlay: true, note: 'Play only for the single weekly Royal extra life; it grants no skin ownership.' },
};

function rgba(hex) { return [...hex2rgb(hex), 255]; }
function put(data, x, y, hex) {
  if (x < 1 || y < 1 || x >= CELL - 1 || y >= CELL - 1) return;
  data.set(rgba(hex), (y * CELL + x) * 4);
}
function rect(data, x0, y0, x1, y1, color) {
  for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) put(data, x, y, color);
}
function diamond(data, cx, cy, radius, color) {
  for (let y = -radius; y <= radius; y++)
    for (let x = -radius; x <= radius; x++) if (Math.abs(x) + Math.abs(y) <= radius) put(data, cx + x, cy + y, color);
}
function ray(data, cx, cy, dx, dy, length, color) {
  for (let i = 2; i <= length; i++) put(data, cx + dx * i, cy + dy * i, color);
}

function hit(frame) {
  const d = new Uint8Array(CELL * CELL * 4), cx = 32, cy = 32;
  const gold = '#f3d45f', hot = '#f06b35', ink = '#0b120c';
  diamond(d, cx, cy, frame ? 4 : 7, gold);
  diamond(d, cx, cy, frame ? 2 : 4, hot);
  for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [-1, -1], [1, -1], [-1, 1]]) ray(d, cx, cy, dx, dy, frame ? 12 : 17, ink);
  if (!frame) for (const [x, y] of [[18, 19], [46, 18], [17, 45], [47, 44]]) diamond(d, x, y, 2, hot);
  return d;
}
function death(frame) {
  const d = new Uint8Array(CELL * CELL * 4), ink = '#0b120c', ghost = '#b9d5bc', shade = '#52745a';
  if (!frame) {
    diamond(d, 31, 28, 11, ghost); rect(d, 21, 28, 41, 39, ghost);
    rect(d, 25, 33, 27, 38, shade); rect(d, 35, 33, 37, 38, shade);
    rect(d, 25, 29, 27, 31, ink); rect(d, 35, 29, 37, 31, ink);
    for (const [x, y] of [[20, 20], [43, 23], [17, 38], [47, 41], [27, 17]]) diamond(d, x, y, 2, shade);
  } else {
    for (const [x, y, r] of [[19, 18, 3], [32, 13, 2], [44, 20, 3], [15, 35, 2], [30, 32, 4], [48, 36, 2], [23, 48, 3], [40, 50, 2]]) diamond(d, x, y, r, (x + y) % 2 ? ghost : shade);
    ray(d, 31, 31, 0, -1, 13, ink);
  }
  return d;
}
function revive(frame) {
  const d = new Uint8Array(CELL * CELL * 4), gold = '#f3d45f', green = '#9be83a', ink = '#0b120c';
  if (!frame) {
    diamond(d, 32, 29, 10, gold); diamond(d, 32, 29, 5, green);
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) ray(d, 32, 29, dx, dy, 17, ink);
  } else {
    diamond(d, 32, 29, 5, green); rect(d, 29, 27, 35, 31, gold);
    for (const [x, y] of [[18, 22], [46, 22], [20, 43], [44, 43], [32, 14]]) diamond(d, x, y, 2, gold);
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) ray(d, 32, 29, dx, dy, 13, ink);
  }
  return d;
}

export function renderEffects() {
  return [hit(0), hit(1), death(0), death(1), revive(0), revive(1)];
}

export function composeEffects(cells = renderEffects()) {
  const out = new Uint8Array(EFFECT_W * EFFECT_H * 4);
  cells.forEach((cell, col) => {
    for (let y = 0; y < CELL; y++) for (let x = 0; x < CELL; x++) {
      const from = (y * CELL + x) * 4, to = (y * EFFECT_W + col * CELL + x) * 4;
      out.set(cell.subarray(from, from + 4), to);
    }
  });
  return out;
}

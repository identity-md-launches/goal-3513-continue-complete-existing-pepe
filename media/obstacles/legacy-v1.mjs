// Exact Node port of the imported v1 generator build_obstacles.py (kept unchanged beside this file).
// Renders the legacy 256x128 sheet (64x64 cells, row 0 ground hazard, row 1 overhead gate) that the
// current web/js/render.mjs still samples. generate.mjs writes it; check.mjs proves the bytes match the
// committed obstacles.png that the Python script produced, so the original artwork is preserved exactly.
export const C = 4, R = 2, S = 64;
export const W = C * S, H = R * S;
export const DUR = [120, 120, 120, 120];
const OUT_LIGHT = [244, 241, 255, 255], OUT_DARK = [20, 8, 38, 255];
const pyDiv = (a, b) => Math.floor(a / b);
const pyMod = (a, b) => ((a % b) + b) % b;

function tri(cx, apex, base, hw) {
  return (x, y) => (y < apex || y > base) ? false : Math.abs(x - cx) <= hw * (y - apex) / (base - apex) + 0.5;
}
const TRIS = [tri(16, 32, 50, 9.5), tri(32, 25, 50, 10), tri(48, 32, 50, 9.5)];
function groundMask(x, y) {
  if (y >= 50 && y <= 61 && x >= 6 && x <= 57) {
    if ((x === 6 || x === 57) && (y === 50 || y === 61)) return false;
    return true;
  }
  return TRIS.some((t) => t(x, y));
}
function gateMask(x, y) {
  if (y >= 9 && y <= 27 && x >= 3 && x <= 60) {
    if ((x - 3) + (y - 9) < 3 || (60 - x) + (y - 9) < 3) return false;
    return true;
  }
  return false;
}

export function renderLegacyCell(row, fr) {
  const mask = row === 0 ? groundMask : gateMask;
  const m = []; for (let y = 0; y < S; y++) { m.push([]); for (let x = 0; x < S; x++) m[y].push(mask(x, y)); }
  const inm = (x, y) => x >= 0 && x < S && y >= 0 && y < S && m[y][x];
  const edge = (x, y, d) => {
    for (let dx = -d; dx <= d; dx++) for (let dy = -d; dy <= d; dy++) if (Math.abs(dx) + Math.abs(dy) <= d && !inm(x + dx, y + dy)) return true;
    return false;
  };
  const cell = Array.from({ length: S }, () => new Array(S).fill(null));
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
    if (!m[y][x]) continue;
    if (edge(x, y, 1)) { cell[y][x] = OUT_LIGHT; continue; }
    if (edge(x, y, 2)) { cell[y][x] = OUT_DARK; continue; }
    let c;
    if (row === 0) {
      const body = [190, 24, 78, 255], hi = [255, 90, 140, 255];
      if (y >= 50) {
        const on = pyMod(pyDiv(x + y - fr * 4, 4), 2) === 0;
        c = on ? [60, 20, 70, 255] : [255, 214, 64, 255];
      } else {
        c = body;
        if (pyMod(x + y, 7) === 0 || [14, 15].includes(pyMod(x, 16))) c = [150, 14, 62, 255];
        for (const [cx, ty] of [[16, 32], [32, 25], [48, 32]]) {
          if (Math.abs(x - cx) <= 1 && ty + 5 <= y && y <= 46 && pyMod(y - ty + fr * 3, 12) < 4) c = hi;
        }
      }
    } else if (y <= 23) {
      const on = pyMod(pyDiv(x - y + fr * 4, 6), 2) === 0;
      c = on ? [92, 40, 235, 255] : [44, 18, 120, 255];
      if (y === 12 || y === 13) c = [130, 90, 255, 255];
    } else {
      c = [255, 244, 170, 255];
      if (y === 25 && pyMod(x, 8) === 4) c = pyMod(pyDiv(x, 8) + fr, 4) === 0 ? [255, 60, 60, 255] : [120, 40, 40, 255];
    }
    cell[y][x] = c;
  }
  return cell;
}

function bounds(cell) {
  let x0 = S, y0 = S, x1 = -1, y1 = -1;
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) if (cell[y][x]) { x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y); }
  return [x0, y0, x1, y1];
}

/** Returns { rgba: Buffer(W*H*4), width, height, obstacles: legacy metadata entries }. */
export function buildLegacy() {
  const rgba = Buffer.alloc(W * H * 4);
  const b = {};
  for (let r = 0; r < R; r++) for (let f = 0; f < C; f++) {
    const cell = renderLegacyCell(r, f);
    for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
      const p = cell[y][x]; if (!p) continue;
      const o = ((r * S + y) * W + f * S + x) * 4; rgba[o] = p[0]; rgba[o + 1] = p[1]; rgba[o + 2] = p[2]; rgba[o + 3] = p[3];
    }
    if (f === 0) b[r] = bounds(cell);
  }
  const kinds = { 0: ['ground_hazard', 'jump'], 1: ['overhead_gate', 'duck'] };
  const ent = (r) => {
    const [n, act] = kinds[r]; const [x0, y0, x1, y1] = b[r];
    const e = {
      id: n, row: r, action: act, frameCount: C, frameDurationsMs: DUR,
      frames: Array.from({ length: C }, (_, f) => ({ index: f, cell: { x: f * S, y: r * S, w: S, h: S } })),
      solidBounds: { x: x0, y: y0, w: x1 - x0 + 1, h: y1 - y0 + 1 }, stableSilhouette: true,
    };
    if (r === 0) e.anchor = { name: 'bottom-center', x: (x0 + x1 + 1) / 2, y: y1 + 1, note: 'align to simulation rect bottom-center (ground contact)' };
    else {
      e.anchor = { name: 'top-center', x: (x0 + x1 + 1) / 2, y: y0, note: 'align to simulation rect top-center' };
      e.safeGapBelow = { fromY: y1 + 1, toY: 61, h: 61 - y1, note: 'cell pixels below solid art are empty; simulation clearance is set by the rect, art must not be lowered' };
    }
    return e;
  };
  return { rgba, width: W, height: H, obstacles: [ent(0), ent(1)] };
}

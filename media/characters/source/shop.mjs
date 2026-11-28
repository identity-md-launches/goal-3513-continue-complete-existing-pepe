// Shop-only, generated thumbnails.  They are display treatments and carry no ownership authority.
import { hex2rgb } from './rig.mjs';

export const SHOP_CELL = 32;
export const SHOP_COLUMNS = [{ col: 0, name: 'owned' }, { col: 1, name: 'locked' }];

function put(out, width, x, y, rgb, a = 255) {
  if (x < 0 || y < 0 || x >= width || y >= out.length / (width * 4)) return;
  out.set([rgb[0], rgb[1], rgb[2], a], (y * width + x) * 4);
}
function sourcePixel(cell, x, y, locked) {
  const c = cell.color[(y * 2) * 64 + x * 2];
  if (c === null) return null;
  const [r, g, b] = hex2rgb(c);
  if (!locked) return [r, g, b];
  const l = Math.round((r * 3 + g * 5 + b * 2) / 16);
  return [Math.round(l * 0.42), Math.round(l * 0.5), Math.round(l * 0.42)];
}
function markOwned(out, width, x0, y0) {
  const lime = [155, 232, 58], ink = [11, 18, 12];
  for (const [x, y] of [[25, 3], [26, 4], [27, 5], [28, 4], [29, 3], [26, 5], [27, 6], [28, 5]]) put(out, width, x0 + x, y0 + y, lime);
  for (const [x, y] of [[26, 3], [27, 4], [28, 3]]) put(out, width, x0 + x, y0 + y, ink);
}
function markLocked(out, width, x0, y0) {
  const ink = [11, 18, 12], metal = [190, 198, 183], shade = [75, 88, 76];
  for (let y = 16; y <= 24; y++) for (let x = 12; x <= 20; x++) put(out, width, x0 + x, y0 + y, y === 16 || x === 12 ? shade : metal);
  for (let x = 14; x <= 18; x++) { put(out, width, x0 + x, y0 + 14, metal); put(out, width, x0 + x, y0 + 13, x === 14 || x === 18 ? metal : ink); }
  put(out, width, x0 + 16, y0 + 19, ink); put(out, width, x0 + 16, y0 + 20, ink);
}

export function composeShop(cells) {
  const width = SHOP_COLUMNS.length * SHOP_CELL, height = cells.length * SHOP_CELL;
  const out = new Uint8Array(width * height * 4);
  cells.forEach((row, skin) => {
    for (const treatment of SHOP_COLUMNS) {
      const x0 = treatment.col * SHOP_CELL, y0 = skin * SHOP_CELL, locked = treatment.name === 'locked';
      for (let y = 1; y < SHOP_CELL - 1; y++) for (let x = 1; x < SHOP_CELL - 1; x++) {
        const rgb = sourcePixel(row[0], x, y, locked);
        if (rgb) put(out, width, x0 + x, y0 + y, rgb);
      }
      if (locked) markLocked(out, width, x0, y0); else markOwned(out, width, x0, y0);
    }
  });
  return { width, height, rgba: out };
}

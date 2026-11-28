// Node standard-library port of the pinned delivery's tools/render_logo.py.
import assert from 'node:assert/strict';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { deflateSync } from 'node:zlib';

export const directory = new URL('./', import.meta.url);
const grid = 128;
const background = [5, 9, 7];
const gold = [254, 207, 25];
const root = '<svg xmlns="http://www.w3.org/2000/svg" width="512" height="512" viewBox="0 0 128 128" shape-rendering="crispEdges" role="img" aria-labelledby="title desc">';
const rectangle = /^\s*<rect (?:id="background" )?x="(\d+)" y="(\d+)" width="(\d+)" height="(\d+)" fill="#([0-9a-f]{6})"\/>$/;

function readMaster(svg) {
  // Accept only the source's passive pixel-grid vocabulary, including fixed attributes.
  const lines = svg.trimEnd().split('\n');
  assert.equal(lines.shift(), '<?xml version="1.0" encoding="UTF-8"?>');
  assert.equal(lines.shift(), root);
  assert.match(lines.shift(), /^  <title id="title">[\w .,!-]+<\/title>$/);
  assert.match(lines.shift(), /^  <desc id="desc">[\w .,!-]+<\/desc>$/);
  assert.equal(lines.pop(), '</svg>');
  assert.equal(lines[0], '  <rect id="background" x="0" y="0" width="128" height="128" fill="#050907"/>');
  const pixels = Array.from({ length: grid }, () => Array(grid).fill(background));
  const groups = new Set();
  let inGroup = false;
  for (const [index, line] of lines.entries()) {
    const group = /^  <g id="(speed-trails|frog-runner|wordmark|tagline)">$/.exec(line);
    if (group) {
      assert(!inGroup && !groups.has(group[1]), 'Invalid SVG group');
      groups.add(group[1]);
      inGroup = true;
      continue;
    }
    if (line === '  </g>') {
      assert(inGroup, 'Unexpected SVG group close');
      inGroup = false;
      continue;
    }
    const match = rectangle.exec(line);
    assert(match && (inGroup || index === 0), 'Unsupported SVG element or attributes');
    assert(index === 0 || !line.includes(' id='), 'Unexpected SVG rectangle ID');
    const [x, y, width, height] = match.slice(1, 5).map(Number);
    assert(width > 0 && height > 0 && x + width <= grid && y + height <= grid,
      'SVG rectangle outside pixel grid');
    const color = Buffer.from(match[5], 'hex');
    for (let row = y; row < y + height; row++) pixels[row].fill(color, x, x + width);
  }
  assert(!inGroup && groups.size === 4, 'Incomplete SVG groups');
  return pixels;
}

export function crc32(bytes) {
  let crc = 0xffffffff;
  for (const byte of bytes) {
    crc ^= byte;
    for (let bit = 0; bit < 8; bit++) crc = (crc >>> 1) ^ ((crc & 1) ? 0xedb88320 : 0);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function chunk(type, data) {
  const bytes = Buffer.alloc(data.length + 12);
  bytes.writeUInt32BE(data.length);
  bytes.write(type, 4, 'ascii');
  data.copy(bytes, 8);
  bytes.writeUInt32BE(crc32(bytes.subarray(4, -4)), bytes.length - 4);
  return bytes;
}

function png(width, height, channels, pixelAt) {
  const stride = width * channels + 1;
  const raw = Buffer.alloc(height * stride);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) raw.set(pixelAt(x, y), y * stride + 1 + x * channels);
  }
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width);
  header.writeUInt32BE(height, 4);
  header[8] = 8;
  header[9] = channels === 3 ? 2 : 6;
  return Buffer.concat([
    Buffer.from('89504e470d0a1a0a', 'hex'),
    chunk('IHDR', header),
    chunk('IDAT', deflateSync(raw, { level: 9 })),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

function ico(images) {
  const header = Buffer.alloc(6 + images.length * 16);
  header.writeUInt16LE(1, 2);
  header.writeUInt16LE(images.length, 4);
  let offset = header.length;
  for (const [index, [size, image]] of images.entries()) {
    const entry = 6 + index * 16;
    header[entry] = size;
    header[entry + 1] = size;
    header.writeUInt16LE(1, entry + 4);
    header.writeUInt16LE(32, entry + 6);
    header.writeUInt32LE(image.length, entry + 8);
    header.writeUInt32LE(offset, entry + 12);
    offset += image.length;
  }
  return Buffer.concat([header, ...images.map(([, image]) => image)]);
}

export function renderAssets(svg) {
  const pixels = readMaster(svg);
  const crop = (x, y, size) => pixels[Math.floor((y + 0.5) * 96 / size)]
    [24 + Math.floor((x + 0.5) * 96 / size)];
  const circular = (size) => png(size, size, 4, (x, y) => {
    // Use the upstream 32 px circle proportions at both favicon sizes.
    const distance = (((x + 0.5) * 32 / size) - 16) ** 2 + (((y + 0.5) * 32 / size) - 16) ** 2;
    if (distance > 15.6 ** 2) return [0, 0, 0, 0];
    if (distance >= 14.3 ** 2) return [...gold, 255];
    return [...crop(x, y, size), 255];
  });
  const small = circular(16);
  const preview = circular(32);
  const tile = (size) => png(size, size, 3, (x, y) => crop(x, y, size));
  return {
    'logo.png': png(512, 512, 3, (x, y) => pixels[y >> 2][x >> 2]),
    'check-32.png': preview,
    'favicon-16.png': small,
    'favicon-32.png': preview,
    'favicon.ico': ico([[16, small], [32, preview]]),
    'apple-touch-icon.png': tile(180),
    'icon-192.png': tile(192),
    'icon-512.png': tile(512),
    'social-card.png': png(1200, 630, 3, (x, y) => {
      // Center the full wordmark and slogan at an integer scale on the master background.
      if (x < 344 || x >= 856 || y < 59 || y >= 571) return background;
      return pixels[(y - 59) >> 2][(x - 344) >> 2];
    }),
  };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const target = process.argv[2];
  assert(target, 'Usage: node media/logo/generate.mjs <output-directory>');
  mkdirSync(target, { recursive: true });
  const output = renderAssets(readFileSync(new URL('logo.svg', directory), 'utf8'));
  for (const [name, bytes] of Object.entries(output)) writeFileSync(join(target, name), bytes, { flag: 'wx' });
}

import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { lstatSync, readFileSync, readdirSync } from 'node:fs';
import { inflateSync } from 'node:zlib';
import { crc32, directory, renderAssets } from './generate.mjs';

const specifications = {
  'logo.png': [512, 512, 3],
  'check-32.png': [32, 32, 4],
  'favicon-16.png': [16, 16, 4],
  'favicon-32.png': [32, 32, 4],
  'apple-touch-icon.png': [180, 180, 3],
  'icon-192.png': [192, 192, 3],
  'icon-512.png': [512, 512, 3],
  'social-card.png': [1200, 630, 3],
};
const assets = [...Object.keys(specifications), 'favicon.ico', 'logo.svg', 'site.webmanifest', 'upstream-manifest.json'];
const files = [...assets, 'sha256.json', 'PROVENANCE.md', 'check.mjs', 'generate.mjs'];
assert.deepEqual(readdirSync(directory).sort(), files.sort(), 'Unexpected or missing logo pack paths');
let total = 0;
for (const name of files) {
  const stat = lstatSync(new URL(name, directory));
  assert(stat.isFile(), `Expected ordinary file: ${name}`);
  total += stat.size;
}
assert(total < 512 * 1024, 'Logo pack exceeds its byte budget');

const read = (name) => readFileSync(new URL(name, directory));
const json = (name) => JSON.parse(read(name));
const digest = (bytes) => createHash('sha256').update(bytes).digest('hex');
const hashes = json('sha256.json');
assert.deepEqual(Object.keys(hashes).sort(), assets.sort(), 'Hash inventory does not cover the pack');
for (const name of assets) assert.equal(digest(read(name)), hashes[name], `SHA-256 mismatch: ${name}`);

assert.equal(hashes['upstream-manifest.json'], '3433f61b1d2c312acd0f0b57b6256a00e6a7e64fef1596cfeabef88dab0df6b1');
const upstream = json('upstream-manifest.json');
for (const [name, key] of [
  ['logo.svg', 'editableMaster'], ['logo.png', 'production'], ['check-32.png', 'cropPreview'],
]) assert.equal(hashes[name], upstream[key].sha256, `Upstream artwork changed: ${name}`);

const manifest = json('site.webmanifest');
assert.deepEqual(manifest, {
  name: 'PEPE RUN',
  short_name: 'PEPE RUN',
  icons: [192, 512].map((size) => ({
    src: `icon-${size}.png`, sizes: `${size}x${size}`, type: 'image/png', purpose: 'any',
  })),
}, 'Unexpected manifest fields or icon paths');

function decodePng(bytes, [width, height, channels], name) {
  assert.equal(bytes.subarray(0, 8).toString('hex'), '89504e470d0a1a0a', `${name}: PNG signature`);
  const chunks = [];
  for (let offset = 8; offset < bytes.length;) {
    assert(offset + 12 <= bytes.length, `${name}: truncated chunk`);
    const length = bytes.readUInt32BE(offset);
    const end = offset + 12 + length;
    assert(end <= bytes.length, `${name}: truncated chunk body`);
    assert.equal(crc32(bytes.subarray(offset + 4, end - 4)), bytes.readUInt32BE(end - 4), `${name}: CRC`);
    chunks.push([bytes.toString('ascii', offset + 4, offset + 8), bytes.subarray(offset + 8, end - 4)]);
    offset = end;
  }
  assert.deepEqual(chunks.map(([type]) => type), ['IHDR', 'IDAT', 'IEND'], `${name}: PNG layout`);
  const [header, data, end] = chunks.map(([, body]) => body);
  assert.equal(end.length, 0);
  assert.equal(header.length, 13);
  assert.equal(header.readUInt32BE(0), width, `${name}: width`);
  assert.equal(header.readUInt32BE(4), height, `${name}: height`);
  assert.deepEqual([...header.subarray(8)], [8, channels === 3 ? 2 : 6, 0, 0, 0], `${name}: PNG mode`);
  const stride = width * channels + 1;
  const raw = inflateSync(data, { maxOutputLength: stride * height });
  assert.equal(raw.length, stride * height, `${name}: decoded size`);
  for (let y = 0; y < height; y++) {
    assert.equal(raw[y * stride], 0, `${name}: expected unfiltered scanlines`);
    if (channels === 3) continue;
    for (let x = 0; x < width; x++) {
      const distance = (((x + 0.5) * 32 / width) - 16) ** 2 + (((y + 0.5) * 32 / height) - 16) ** 2;
      assert.equal(raw[y * stride + 4 + x * 4], distance > 15.6 ** 2 ? 0 : 255, `${name}: circular alpha`);
    }
  }
  return raw;
}

const generated = renderAssets(read('logo.svg').toString('utf8'));
for (const [name, spec] of Object.entries(specifications)) {
  const actual = decodePng(read(name), spec, name);
  const expected = decodePng(generated[name], spec, `regenerated ${name}`);
  assert(actual.equals(expected), `${name}: regenerated pixels differ`);
}
function checkIco(bytes, pngs) {
  assert.deepEqual([...bytes.subarray(0, 6)], [0, 0, 1, 0, 2, 0], 'ICO header');
  let offset = 38;
  for (const [index, size] of [16, 32].entries()) {
    const entry = 6 + index * 16;
    const png = pngs[index];
    assert.deepEqual([...bytes.subarray(entry, entry + 8)], [size, size, 0, 0, 1, 0, 32, 0], 'ICO entry');
    assert.equal(bytes.readUInt32LE(entry + 8), png.length, 'ICO frame length');
    assert.equal(bytes.readUInt32LE(entry + 12), offset, 'ICO frame offset');
    assert(bytes.subarray(offset, offset + png.length).equals(png), 'ICO embedded PNG differs');
    offset += png.length;
  }
  assert.equal(bytes.length, offset, 'ICO trailing bytes');
}
checkIco(read('favicon.ico'), [read('favicon-16.png'), read('favicon-32.png')]);
checkIco(generated['favicon.ico'], [generated['favicon-16.png'], generated['favicon-32.png']]);

console.log(`PEPE RUN logo pack OK (${total} bytes). Upstream SHA-256, SVG safety, paths, PNG sizes and alpha, ICO and offline pixel regeneration verified.`);

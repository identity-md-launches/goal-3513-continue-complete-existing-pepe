import assert from 'node:assert/strict';
import { readFileSync, readdirSync, lstatSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { generateTrack, manifest, tracks } from './build.mjs';
import { OggVorbisDecoder } from './vendor/ogg-vorbis-decoder/index.mjs';

const directory = fileURLToPath(new URL('.', import.meta.url));
const packLimit = 2.5 * 1024 * 1024;
function fileBytes(dir) {
  let bytes = 0;
  for (const entry of readdirSync(dir)) {
    const path = join(dir, entry);
    const stat = lstatSync(path);
    assert(stat.isDirectory() || stat.isFile(), 'Require ordinary files and directories: ' + path);
    bytes += stat.isDirectory() ? fileBytes(path) : stat.size;
  }
  return bytes;
}

const db = (amplitude) => 20 * Math.log10(amplitude);
const rounded = (n) => Number(n.toFixed(5));

function measure(pcm, reference) {
  let peak = 0;
  let clipped = 0;
  let energy = 0;
  let signalEnergy = 0;
  let errorEnergy = 0;
  const edges = [];
  for (const [index, ch] of pcm.entries()) {
    const length = ch.length;
    const steps = [];
    let tailPeak = 0;
    const window = 1024;
    for (let i = 0; i < length; i++) {
      const sample = ch[i];
      assert(Number.isFinite(sample), 'Non-finite decoded sample');
      const amplitude = Math.abs(sample);
      peak = Math.max(peak, amplitude);
      if (amplitude >= 1) clipped++;
      energy += sample ** 2;
      signalEnergy += reference[index][i] ** 2;
      errorEnergy += (sample - reference[index][i]) ** 2;
      if (i < window || i >= length - window) {
        if (i >= length - window) tailPeak = Math.max(tailPeak, amplitude);
        if (i > 0 && i !== length - window) steps.push(Math.abs(sample - ch[i - 1]));
      }
    }
    steps.sort((a, b) => a - b);
    edges.push({
      join: Math.abs(ch[0] - ch[length - 1]),
      nearbyP99: steps[Math.floor((steps.length - 1) * 0.99)],
      start: Math.abs(ch[0]),
      tailPeak,
    });
  }
  return { peak, clipped, rms: Math.sqrt(energy / (pcm.length * pcm[0].length)),
    snrDb: 10 * Math.log10(signalEnergy / errorEnergy), edges };
}

const bytes = fileBytes(directory);
assert(bytes <= packLimit, `Music pack is ${bytes} bytes, limit ${packLimit}`);
const entries = [];
assert.deepEqual(tracks.map(({ id }) => id).sort(),
  ['game-over', 'jackpot', 'menu', 'neon-rooftops', 'ruined-observatory', 'run']);
assert.deepEqual(tracks.filter(({ world }) => world).map(({ world }) => world),
  ['lily-marsh', 'neon-rooftops', 'ruined-observatory']);
assert.deepEqual(readdirSync(directory).filter((name) => name.endsWith('.ogg')).sort(),
  tracks.map(({ id }) => id + '.ogg').sort());

for (const [index, track] of tracks.entries()) {
  const { metadata, ogg, master } = await generateTrack(track, index);
  const shipped = readFileSync(join(directory, metadata.path));
  const decoder = new OggVorbisDecoder();
  await decoder.ready;
  let decoded;
  try {
    decoded = await decoder.decodeFile(shipped);
  } finally {
    decoder.free();
  }
  const label = metadata.path;
  assert.deepEqual(decoded.errors, [], label + ' decoder errors');
  assert.equal(decoded.sampleRate, metadata.sampleRate, label + ' sample rate');
  assert.equal(decoded.channelData.length, metadata.channels, label + ' channel count');
  assert.equal(decoded.samplesDecoded, metadata.durationSamples, label + ' sample count');
  for (const ch of decoded.channelData) assert.equal(ch.length, metadata.durationSamples, label + ' channel length');
  const { peak, clipped, rms, snrDb, edges } = measure(decoded.channelData, [master.left, master.right]);
  console.log(JSON.stringify({
    file: label, samples: decoded.samplesDecoded, seconds: rounded(metadata.durationSeconds),
    peakDbfs: rounded(db(peak)), rmsDbfs: rounded(db(rms)), clipped, snrDb: rounded(snrDb),
    ...(metadata.loop
      ? { joinSteps: edges.map(({ join }) => rounded(join)),
          nearbyP99: edges.map(({ nearbyP99 }) => rounded(nearbyP99)) }
      : { start: edges.map(({ start }) => rounded(start)),
          tailPeaks: edges.map(({ tailPeak }) => rounded(tailPeak)) }),
  }));
  assert(shipped.equals(ogg), label + ' differs from regenerated Vorbis');
  assert.equal(clipped, 0, label + ' clipped samples');
  assert(peak <= 10 ** (-3 / 20), label + ' peak exceeds -3 dBFS');
  assert(db(rms) > -32, label + ' RMS below -32 dBFS');
  assert(snrDb >= 18, label + ' decoded SNR below 18 dB against the rendered master');
  for (const edge of edges) {
    if (metadata.loop) {
      assert(edge.join <= 0.035 && edge.join <= edge.nearbyP99,
        label + ' seam exceeds 0.035 full scale or the local 99th-percentile sample step');
    } else {
      assert(edge.start <= 0.004 && edge.tailPeak <= 0.004,
        label + ' one-shot start sample or tail exceeds 0.004 full scale');
    }
  }
  entries.push(metadata);
}
assert.equal(entries[0].durationSamples, 1_693_440, 'Original run loop period');
assert.equal(readFileSync(join(directory, 'manifest.json'), 'utf8'), manifest(entries), 'Stale manifest');
console.log(`Music pack OK. ${entries.length} Vorbis exports regenerated and decoded, ${bytes}/${packLimit} bytes.`);

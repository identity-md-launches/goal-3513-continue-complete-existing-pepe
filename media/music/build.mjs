import { createHash } from 'node:crypto';
import { writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { BPM, BARS, LOOP_SAMPLES, SR, events, render, oggVorbis } from './run-score.mjs';

const sourceScore = events();
const slice = (firstBar, bars) => sourceScore
  .filter(({ s }) => s >= firstBar * 16 && s < (firstBar + bars) * 16)
  .map((event) => ({ ...event, s: event.s - firstBar * 16 }));
const pitched = (event) => event.m !== undefined;
const mix = (score, shift, levels) => score.map((event) => ({
  ...event,
  ...(pitched(event) && { m: event.m + shift }),
  v: event.v * (levels[event.inst] ?? 1),
})).filter(({ v }) => v > 0);

// Quote the opening hook, with a new voice and cadence for each one-shot.
const hook = sourceScore.filter(({ inst, s }) => inst === 'lead' && s < 8);
const tone = (s, m, len, inst = 'lead', v = 0.3) => ({ s, m, len, inst, v });
const gameOver = [
  ...hook.slice(0, 3).map((event, i) => ({ ...event, m: event.m - 12, s: i * 2, inst: 'double' })),
  tone(6, 68, 4, 'double'), tone(0, 40, 5, 'bass', 0.24), tone(6, 40, 4, 'bass', 0.24),
];
const jackpot = [
  ...hook.map((event) => ({ ...event, m: event.m + 3 })),
  tone(8, 84, 5), tone(8, 76, 5, 'double', 0.18),
  tone(8, 79, 5, 'double', 0.18), tone(8, 48, 5, 'bass'),
  { s: 8, inst: 'crash', v: 0.1 },
];

export const tracks = [
  { id: 'run', role: 'gameplay', world: 'lily-marsh', bpm: BPM, bars: BARS, quality: 2, peakDbfs: -6, score: sourceScore },
  { id: 'neon-rooftops', role: 'gameplay', world: 'neon-rooftops', bpm: 165, bars: 8, quality: 2, peakDbfs: -6,
    score: mix(slice(0, 8), 2, { arp: 1.45, echo: 1.4, ohat: 1.5, bass: 0.9 }) },
  { id: 'ruined-observatory', role: 'gameplay', world: 'ruined-observatory', bpm: 138, bars: 8, quality: 2, peakDbfs: -6,
    score: mix(slice(8, 8), -5, { echo: 1.65, stab: 1.3, hat: 0.45, kick: 0.82 }) },
  { id: 'menu', role: 'menu', bpm: 110, bars: 4, quality: 2, peakDbfs: -9,
    score: mix(slice(0, 4), -12, { kick: 0, snare: 0, hat: 0, ohat: 0, crash: 0, arp: 0.4, bass: 0.55 }) },
  { id: 'game-over', role: 'game-over', bpm: 120, steps: 13, quality: 2, peakDbfs: -9, score: gameOver },
  { id: 'jackpot', role: 'jackpot', bpm: 160, steps: 23, quality: 2, peakDbfs: -7, score: jackpot },
];

export async function generateTrack(track, index) {
  const { id, role, world, bpm, bars, steps, quality, peakDbfs, score } = track;
  const step = SR * 60 / bpm / 4;
  const samples = id === 'run' ? LOOP_SAMPLES : Math.round((steps ?? bars * 16) * step);
  const master = render({ score, samples, step, loop: Boolean(bars), peakDbfs });
  // Smooth the world edits where their new arrangement cuts the circular master.
  if (id !== 'run' && world) {
    const edgeSamples = Math.round(SR * 0.0015);
    for (const channel of [master.left, master.right]) {
      for (let i = 0; i < edgeSamples; i++) {
        const gain = 0.5 - 0.5 * Math.cos(Math.PI * i / edgeSamples);
        channel[i] *= gain;
        channel[samples - 1 - i] *= gain;
      }
    }
  }
  const ogg = await oggVorbis(master.left, master.right, quality, 0x50455045 + index);
  const metadata = {
    id, role, ...(world && { world }), path: id + '.ogg', bpm, sampleRate: SR, channels: 2,
    durationSamples: samples, durationSeconds: samples / SR,
    loop: bars ? { startSample: 0, endSampleExclusive: samples, bars } : null,
    targetMasterPeakDbfs: peakDbfs, vorbisQuality: quality,
    bytes: ogg.length, sha256: createHash('sha256').update(ogg).digest('hex'),
  };
  return { metadata, ogg, master };
}

export function manifest(entries) {
  return JSON.stringify({
    version: 1, format: 'audio/ogg; codecs=vorbis',
    fallbackGameplayTrack: 'run', tracks: entries,
  }, null, 2) + '\n';
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const entries = [];
  for (const [index, track] of tracks.entries()) {
    const { metadata, ogg } = await generateTrack(track, index);
    writeFileSync(new URL(metadata.path, import.meta.url), ogg);
    entries.push(metadata);
    console.log(metadata.path, metadata.durationSeconds, 'seconds,', metadata.bytes, 'bytes');
  }
  writeFileSync(new URL('manifest.json', import.meta.url), manifest(entries));
}

/*
 * PEPE RUN cue sheet synthesizer (ES module, Node 18+, no dependencies, offline):
 *   node media/sfx/synthesize.mjs
 * Writes cues.wav (22.05 kHz mono PCM16 sprite) and cues.json ({"name":[startMs,endMs]}).
 * The seven original cues keep their original voicing (ported from the prior synthesize.js);
 * app cues were added. Seeded noise makes output byte-for-byte deterministic.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const dir = path.dirname(fileURLToPath(import.meta.url));
export const RATE = 22050;
const cues = {
  menu: [0, 220], jump: [300, 570], duck: [650, 860], landing: [940, 1160],
  milestone: [1240, 1700], revive: [1780, 2180], death: [2260, 2800],
  start: [2900, 3300], best: [3400, 4000], pause: [4100, 4300], resume: [4400, 4600],
  countdown: [4700, 4860], click: [4960, 5020], purchase: [5120, 5500],
  royal: [5600, 6200], jackpot: [6300, 7300],
};
const totalMs = 7400;
const samples = new Float32Array(Math.ceil(totalMs * RATE / 1000));
let noiseState = 0x12345678;
const rand = () => { noiseState = (1664525 * noiseState + 1013904223) >>> 0; return (noiseState / 0x100000000) * 2 - 1; };
const hz = (t, f) => Math.sin(2 * Math.PI * f * t);
const env = (t, len, a = 0.008, r = 0.08) => (t < 0 || t >= len ? 0 : Math.min(1, t / a, (len - t) / r));
function add(startMs, lengthMs, fn, gain = 1) {
  const s = Math.round(startMs * RATE / 1000), n = Math.round(lengthMs * RATE / 1000);
  for (let i = 0; i < n && s + i < samples.length; i++) samples[s + i] += fn(i / RATE, lengthMs / 1000) * gain;
}
function tone(start, length, f0, f1, gain = 0.2, a = 0.008, r = 0.08) {
  // phase-accumulated sweep (no aliasing chirp artefacts)
  let ph = 0;
  add(start, length, (t, d) => {
    const f = f0 + (f1 - f0) * Math.min(1, t / d); ph += 2 * Math.PI * f / RATE;
    return (0.72 * Math.sin(ph) + 0.2 * Math.sin(ph * 2.01) + 0.08 * Math.sin(ph * 3.97)) * env(t, d, a, r);
  }, gain);
}
function noise(start, length, gain, a = 0.004, r = 0.05, color = 0) {
  let last = 0;
  add(start, length, (t, d) => { last = last * color + rand() * (1 - color); return last * env(t, d, a, r); }, gain);
}
// --- original seven ---
tone(18, 82, 660, 820, 0.22, 0.006, 0.035); tone(98, 92, 880, 1180, 0.19, 0.006, 0.045);           // menu
noise(300, 30, 0.13, 0.002, 0.018, 0.15); tone(310, 245, 270, 780, 0.25, 0.008, 0.09);             // jump
noise(650, 180, 0.14, 0.012, 0.06, 0.78); tone(654, 150, 360, 115, 0.11, 0.01, 0.06);              // duck
noise(940, 42, 0.2, 0.002, 0.028, 0.25); tone(942, 150, 145, 68, 0.24, 0.004, 0.09);               // landing
tone(1240, 130, 523, 620, 0.2, 0.008, 0.04); tone(1368, 140, 659, 784, 0.2, 0.008, 0.045); tone(1506, 170, 784, 1047, 0.23, 0.008, 0.09); // milestone
tone(1780, 115, 330, 494, 0.2, 0.008, 0.035); tone(1888, 125, 494, 659, 0.2, 0.008, 0.04); tone(2000, 165, 659, 988, 0.22, 0.008, 0.09); // revive
noise(2260, 45, 0.19, 0.002, 0.028, 0.2); tone(2270, 190, 440, 260, 0.24, 0.006, 0.045);
tone(2455, 210, 330, 165, 0.24, 0.006, 0.07); noise(2660, 112, 0.1, 0.004, 0.1, 0.55);              // death
// --- app cues ---
noise(2900, 60, 0.12, 0.002, 0.04, 0.3); tone(2910, 120, 392, 392, 0.2, 0.006, 0.03); tone(3040, 240, 784, 784, 0.24, 0.006, 0.12); // start "ready-GO"
[523, 659, 784, 1047].forEach((f, i) => tone(3400 + i * 90, 140, f, f, 0.18, 0.006, 0.05)); tone(3770, 220, 1047, 1319, 0.2, 0.01, 0.15); // best: record arpeggio
tone(4100, 90, 660, 660, 0.2, 0.004, 0.03); tone(4190, 100, 440, 440, 0.2, 0.004, 0.05);           // pause: falling pair
tone(4400, 90, 440, 440, 0.2, 0.004, 0.03); tone(4490, 100, 660, 660, 0.2, 0.004, 0.05);           // resume: rising pair
tone(4700, 150, 880, 880, 0.22, 0.003, 0.08);                                                       // countdown tick
noise(4960, 12, 0.18, 0.001, 0.008, 0.1); tone(4962, 50, 1500, 1200, 0.14, 0.002, 0.03);           // UI click
tone(5120, 90, 988, 988, 0.18, 0.004, 0.04); tone(5210, 280, 1319, 1319, 0.2, 0.004, 0.2); noise(5120, 40, 0.06, 0.001, 0.03, 0.1); // purchase/unlock coin
[392, 494, 587, 784].forEach((f, i) => tone(5600 + i * 70, 300, f, f * 1.003, 0.12, 0.01, 0.2)); tone(5880, 300, 1175, 1568, 0.12, 0.02, 0.2); // royal: regal chord bloom
[523, 659, 784, 1047, 784, 1047].forEach((f, i) => tone(6300 + i * 80, 160, f, f, 0.15, 0.005, 0.06));
[523, 659, 784].forEach((f) => tone(6800, 480, f, f, 0.12, 0.01, 0.3)); noise(6800, 400, 0.05, 0.005, 0.3, 0.0); // jackpot/settlement fanfare

let peak = 0; for (const x of samples) peak = Math.max(peak, Math.abs(x));
const scale = peak > 0.82 ? 0.82 / peak : 1;
const pcm = Buffer.alloc(44 + samples.length * 2);
pcm.write('RIFF', 0); pcm.writeUInt32LE(36 + samples.length * 2, 4); pcm.write('WAVE', 8); pcm.write('fmt ', 12);
pcm.writeUInt32LE(16, 16); pcm.writeUInt16LE(1, 20); pcm.writeUInt16LE(1, 22); pcm.writeUInt32LE(RATE, 24);
pcm.writeUInt32LE(RATE * 2, 28); pcm.writeUInt16LE(2, 32); pcm.writeUInt16LE(16, 34); pcm.write('data', 36); pcm.writeUInt32LE(samples.length * 2, 40);
for (let i = 0; i < samples.length; i++) pcm.writeInt16LE(Math.round(Math.max(-1, Math.min(1, samples[i] * scale)) * 32767), 44 + i * 2);
fs.writeFileSync(path.join(dir, 'cues.wav'), pcm);
fs.writeFileSync(path.join(dir, 'cues.json'), JSON.stringify(cues, null, 2) + '\n');
console.log(`wrote cues.wav: ${samples.length} samples, ${pcm.length} bytes, peak ${(peak * scale).toFixed(4)}`);

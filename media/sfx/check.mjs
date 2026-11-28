/* node media/sfx/check.mjs — validates the SFX sprite pack (ESM; exits non-zero on failure). */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const dir = path.dirname(fileURLToPath(import.meta.url));
const errs = [];
const fail = (m) => errs.push(m);
const wav = fs.readFileSync(path.join(dir, 'cues.wav'));
const map = JSON.parse(fs.readFileSync(path.join(dir, 'cues.json'), 'utf8'));
const meta = JSON.parse(fs.readFileSync(path.join(dir, 'manifest.json'), 'utf8'));
if (wav.toString('ascii', 0, 4) !== 'RIFF' || wav.toString('ascii', 8, 12) !== 'WAVE' || wav.toString('ascii', 12, 16) !== 'fmt ' || wav.toString('ascii', 36, 40) !== 'data') throw Error('not canonical WAV');
const fmt = wav.readUInt16LE(20), ch = wav.readUInt16LE(22), rate = wav.readUInt32LE(24), bits = wav.readUInt16LE(34);
if (fmt !== 1 || ch !== 1 || bits !== 16) fail(`format ${fmt}/${ch}ch/${bits}bit, want PCM mono 16-bit`);
if (![22050, 44100, 48000].includes(rate)) fail(`rate ${rate}`);
if (rate !== meta.sampleRate || ch !== meta.channels || bits !== meta.bitsPerSample) fail('manifest format mismatch');
const data = wav.readUInt32LE(40), frames = data / 2, duration = frames * 1000 / rate;
if (44 + data !== wav.length || wav.readUInt32LE(4) !== wav.length - 8) fail('RIFF sizes inconsistent');
const s = (i) => wav.readInt16LE(44 + i * 2);
const required = ['menu', 'jump', 'duck', 'landing', 'milestone', 'revive', 'death',
  'start', 'best', 'pause', 'resume', 'countdown', 'click', 'purchase', 'royal', 'jackpot'];
for (const n of required) if (!(n in map)) fail(`missing cue ${n}`);
for (const n of Object.keys(map)) if (!meta.cues?.[n]) fail(`cue ${n} not documented in manifest`);
for (const n of Object.keys(meta.cues || {})) if (!(n in map)) fail(`manifest advertises absent cue ${n}`);
let peakAll = 0;
for (const [n, sl] of Object.entries(map)) {
  if (!Array.isArray(sl) || sl.length !== 2 || !sl.every(Number.isInteger) || sl[0] < 0 || sl[1] <= sl[0] || sl[1] > duration) { fail(`${n}: invalid bounds ${sl}`); continue; }
  const d = sl[1] - sl[0];
  if (d < 40 || d > 1500) fail(`${n}: duration ${d} ms out of 40..1500`);
  const a = Math.floor(sl[0] * rate / 1000), b = Math.min(frames, Math.ceil(sl[1] * rate / 1000));
  let peak = 0, sq = 0, nz = 0;
  for (let i = a; i < b; i++) { const x = s(i); peak = Math.max(peak, Math.abs(x)); sq += x * x; if (x) nz++; }
  const rms = Math.sqrt(sq / (b - a)), dbfs = 20 * Math.log10(peak / 32767);
  if (peak < 3000) fail(`${n}: too quiet (peak ${peak})`);
  if (peak >= 32000) fail(`${n}: clipping/near-full-scale peak ${peak}`);
  // edges must start/end near silence (no clicks)
  if (Math.abs(s(a)) > 600 || Math.abs(s(b - 1)) > 600) fail(`${n}: non-silent edge ${s(a)}/${s(b - 1)}`);
  peakAll = Math.max(peakAll, peak);
  console.log(`${n.padEnd(10)} ${sl[0]}-${sl[1]} ms (${d} ms) peak ${dbfs.toFixed(1)} dBFS rms ${rms.toFixed(0)} audible ${nz}`);
}
const ordered = Object.entries(map).sort((x, y) => x[1][0] - y[1][0]);
let minGuard = Infinity, guardNZ = 0;
for (let i = 0; i <= ordered.length; i++) {
  const prevEnd = i ? ordered[i - 1][1][1] : 0, next = i < ordered.length ? ordered[i][1][0] : duration;
  if (i && i < ordered.length) minGuard = Math.min(minGuard, next - prevEnd);
  for (let j = Math.ceil(prevEnd * rate / 1000); j < Math.floor(next * rate / 1000); j++) if (s(j)) guardNZ++;
}
if (minGuard < 80) fail(`guard ${minGuard} ms < 80`);
if (guardNZ) fail(`guard intervals contain ${guardNZ} nonzero samples`);
const packBytes = fs.readdirSync(dir).reduce((t, f) => t + fs.statSync(path.join(dir, f)).size, 0);
if (packBytes > 600 * 1024) fail(`pack ${packBytes} bytes > 600 KiB`);
if (!meta.licence || !meta.listening) fail('manifest missing licence/listening records');
if (errs.length) { console.error('FAIL:\n ' + errs.join('\n ')); process.exit(1); }
console.log(`PASS: ${Object.keys(map).length} cues, ${rate} Hz mono PCM16, ${duration.toFixed(0)} ms, peak ${peakAll}/32767, min guard ${minGuard} ms, guard nonzero ${guardNZ}, pack ${packBytes} B`);

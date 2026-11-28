// PEPE RUN — "Run Loop" (gameplay music, original composition).
// Editable score + deterministic synthesis source. No samples, no randomness except a seeded PRNG.
// Form (150 BPM, 4/4, 16th note = 0.1 s = 4410 samples, 24 bars = 38.4 s = 1,693,440 samples):
//   A  bars  1-8   Am F C G | Am F G E        hook on 25% pulse, triangle bass in driving 8ths
//   B  bars  9-16  Dm G C Am | Dm F E E       lyrical lead, galloping bass, offbeat chord stabs
//   A' bars 17-22  Am F C G | Am F            hook returns with 50% pulse octave double
//   T  bars 23-24  G | E                      turnaround: rising run + snare roll -> bar 1 (Am)
// The loop is rendered circularly (note tails past bar 24 wrap onto bar 1), so the join is seamless.


export const SR = 44100, BPM = 150, BARS = 24, STEPS_PER_BAR = 16;
export const STEP = Math.round((60 / BPM / 4) * SR);          // 4410 samples per 16th
export const LOOP_SAMPLES = BARS * STEPS_PER_BAR * STEP;       // 1,693,440
export const PEAK_DBFS = -6;

// ----------------------------------------------------------------------------------------------
// SCORE
// Lead lines: one token per 16th step. Note name = new note, '-' = hold, '.' = rest. '|' ignored.
// ----------------------------------------------------------------------------------------------
const HOOK_1 = 'A5 . A5 E5 A5 - C6 - B5 - A5 G5 A5 - E5 - | F5 - A5 - C6 - A5 - G5 - F5 E5 F5 - - .';
const HOOK_2 = 'E5 . E5 G5 C6 - E6 - D6 - C6 B5 C6 - G5 - | D6 - B5 - G5 - B5 D6 - - C6 - B5 - G5 -';
const HOOK_3 = 'D6 - B5 - G5 - D6 - E6 - D6 - B5 - G5 - | G#5 - B5 - E6 - - - D6 - B5 - G#5 - B5 -';
const B_LINE = [
  'F5 - - - A5 - - - D6 - - - C6 - A5 -', // Dm
  'B5 - - - D6 - - - G5 - - - A5 - B5 -', // G
  'C6 - - - E6 - - - G6 - - - E6 - C6 -', // C
  'E6 - - - - - - - C6 - B5 - A5 - - -', // Am
  'D6 - F6 - E6 - D6 - A5 - - - D6 - F6 -', // Dm
  'E6 - - - C6 - - - A5 - C6 - F6 - E6 -', // F
  'E6 - - - D6 - - - B5 - - - G#5 - - -', // E
  'B5 . B5 . B5 - C6 - D6 - E6 - G#6 - B6 -', // E (lift)
].join(' | ');
const TURN = 'G5 - B5 - D6 - G6 - F6 - D6 - B5 - G5 - | G#5 A5 B5 C6 D6 E6 F6 E6 D6 C6 B5 A5 G#5 - B5 -';
export const LEAD = [HOOK_1, HOOK_2, HOOK_1, HOOK_3, B_LINE, HOOK_1, HOOK_2, HOOK_1, TURN].join(' | ');

// Chord per bar: [name, bass root MIDI, chord tones as semitones above root]
const MIN = [0, 3, 7], MAJ = [0, 4, 7];
const C = { Am: [45, MIN], F: [41, MAJ], C: [48, MAJ], G: [43, MAJ], E: [40, MAJ], Dm: [38, MIN] };
export const PROG = ['Am', 'F', 'C', 'G', 'Am', 'F', 'G', 'E',
                     'Dm', 'G', 'C', 'Am', 'Dm', 'F', 'E', 'E',
                     'Am', 'F', 'C', 'G', 'Am', 'F',
                     'G', 'E'];
export const SECTIONS = [
  { name: 'A', bars: [1, 8] }, { name: 'B', bars: [9, 16] },
  { name: "A'", bars: [17, 22] }, { name: 'Turnaround', bars: [23, 24] },
];
const section = (bar) => (bar < 8 ? 'A' : bar < 16 ? 'B' : bar < 22 ? "A'" : 'T');

const NOTE = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };
const midiOf = (tok) => { const m = /^([A-G])(#|b)?(-?\d)$/.exec(tok); if (!m) throw Error('bad note ' + tok);
  return 12 * (Number(m[3]) + 1) + NOTE[m[1]] + (m[2] === '#' ? 1 : m[2] === 'b' ? -1 : 0); };
function parseLine(str) {
  const toks = str.split(/\s+/).filter((t) => t && t !== '|'), out = [];
  toks.forEach((t, i) => {
    if (t === '-') { if (out.length && out[out.length - 1].open) out[out.length - 1].len++; }
    else if (t === '.') { if (out.length) out[out.length - 1].open = false; }
    else { if (out.length) out[out.length - 1].open = false; out.push({ s: i, len: 1, m: midiOf(t), open: true }); }
  });
  if (toks.length !== BARS * STEPS_PER_BAR) throw Error(`lead has ${toks.length} steps, need ${BARS * 16}`);
  return out;
}

// Build the event list: {s: start step, len: steps, m: midi, inst, v: velocity, ...}
export function events() {
  const ev = [];
  for (const n of parseLine(LEAD)) {
    const bar = Math.floor(n.s / 16), sec = section(bar);
    ev.push({ ...n, inst: 'lead', v: 0.3 });
    ev.push({ ...n, s: n.s + 3, inst: 'echo', v: 0.09 });                    // dotted-8th echo
    if (sec === "A'" || sec === 'T') ev.push({ ...n, m: n.m - 12, inst: 'double', v: 0.11 });
  }
  for (let bar = 0; bar < BARS; bar++) {
    const s0 = bar * 16, [root, tones] = C[PROG[bar]], sec = section(bar);
    const fifth = root + 7, oct = root + 12;
    // --- triangle bass
    let pat;
    if (sec === 'B') pat = [[0, root, 2], [3, root, 1], [4, oct, 2], [6, root, 2], [8, root, 2], [11, root, 1], [12, oct, 2], [14, fifth, 2]];
    else if (bar === 23) pat = [[0, root, 2], [2, oct, 2], [4, root, 2], [6, oct, 2], [8, 44, 2], [10, 47, 2], [12, 50, 2], [14, 52, 2]];
    else pat = [0, 2, 4, 6, 8, 10, 12, 14].map((i, k) => [i, [root, root, oct, root, root, oct, fifth, oct][k], 2]);
    for (const [i, m, l] of pat) ev.push({ s: s0 + i, len: l * 0.85, m, inst: 'bass', v: 0.42 });
    // --- chord voices on 12.5% pulse
    const ch = tones.map((t) => root + 24 + t);
    if (sec === 'B') {
      for (const i of [2, 6, 10, 14]) for (const [k, m] of ch.entries()) ev.push({ s: s0 + i, len: 1.1, m, inst: 'stab', v: 0.05, pan: (k - 1) * 0.5 });
    } else {
      const arp = [ch[0], ch[1], ch[2], ch[0] + 12];
      for (let i = 0; i < 16; i++) ev.push({ s: s0 + i, len: 0.8, m: arp[(bar % 2 ? 3 - (i % 4) : i % 4)], inst: 'arp', v: 0.07 });
    }
    // --- drums
    const fillBar = bar % 4 === 3, roll = bar === 23;
    for (let i = 0; i < 16; i++) {
      const s = s0 + i;
      if (sec === 'B' ? i % 4 === 0 : [0, 8, 10].includes(i) || (i === 6 && bar % 2 === 1)) ev.push({ s, inst: 'kick', v: 0.62 });
      if (roll && i >= 8) ev.push({ s, inst: 'snare', v: 0.18 + 0.03 * (i - 8) });
      else if (fillBar && i >= 12 && sec !== 'B') ev.push({ s, inst: 'snare', v: i === 12 ? 0.4 : 0.22 });
      else if (i === 4 || i === 12) ev.push({ s, inst: 'snare', v: 0.4 });
      if (!(roll && i >= 8)) {
        if (sec === 'B') ev.push({ s, inst: 'hat', v: i % 2 ? 0.07 : 0.1 });
        else if (i % 2 === 0) ev.push({ s, inst: 'hat', v: 0.1 });
        else if (i === 15) ev.push({ s, inst: 'ohat', v: 0.08 });
        if (sec !== 'B' && i % 4 === 2) ev.push({ s, inst: 'ohat', v: 0.08 });
      }
    }
    if (bar === 0 || bar === 8 || bar === 16) ev.push({ s: s0, inst: 'crash', v: 0.16 });
  }
  return ev;
}

// ----------------------------------------------------------------------------------------------
// SYNTHESIS (2A03-style voices: band-limited pulse, 4-bit stepped triangle, LFSR noise)
// ----------------------------------------------------------------------------------------------
const hz = (m) => 440 * Math.pow(2, (m - 69) / 12);
const blep = (t, dt) => { // PolyBLEP residual for band-limited discontinuities
  if (t < dt) { t /= dt; return t + t - t * t - 1; }
  if (t > 1 - dt) { t = (t - 1) / dt; return t * t + t + t + 1; }
  return 0;
};
function pulse(ph, dt, duty) {
  let y = ph < duty ? 1 : -1;
  y += blep(ph, dt); y -= blep((ph - duty + 1) % 1, dt);
  return y;
}
const tri4 = (ph) => { const step = Math.floor(ph * 32); const v = step < 16 ? 15 - step : step - 16; return v / 7.5 - 1; };
function lfsr(short) { let r = 1; return () => { const fb = (r ^ (r >> (short ? 6 : 1))) & 1; r = (r >> 1) | (fb << 14); return r & 1 ? 1 : -1; }; }

const VOICE = {
  lead:   { duty: 0.25, pan: -0.12, a: 0.002, d: 0.08, sus: 0.78, rel: 0.025, vib: 0.0045 },
  echo:   { duty: 0.25, pan: 0.55,  a: 0.002, d: 0.08, sus: 0.7,  rel: 0.03,  vib: 0.0045 },
  double: { duty: 0.5,  pan: 0.25,  a: 0.003, d: 0.1,  sus: 0.7,  rel: 0.025, vib: 0 },
  arp:    { duty: 0.125, pan: 0.38, a: 0.001, d: 0.0,  sus: 1,    rel: 0.01,  decay: 14 },
  stab:   { duty: 0.125, pan: 0,    a: 0.001, d: 0.0,  sus: 1,    rel: 0.02,  decay: 9 },
  bass:   { pan: 0, a: 0.002, rel: 0.012 },
};
const DRUM_PAN = { kick: 0, snare: 0.06, hat: -0.32, ohat: 0.3, crash: -0.2 };

export function render({ score = events(), samples = LOOP_SAMPLES, step = STEP, loop = true, peakDbfs = PEAK_DBFS } = {}) {
  const L = samples, out = [new Float64Array(L), new Float64Array(L)];
  let seed = 0x2545f491; const rnd = () => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 2 ** 32) * 2 - 1;
  const add = (k, x, pan) => {
    if (!loop && k >= L) return;
    const i = k % L;
    out[0][i] += x * Math.sqrt(0.5 - pan / 2); out[1][i] += x * Math.sqrt(0.5 + pan / 2); };
  for (const e of score) {
    const t0 = Math.round(e.s * step);
    if (e.inst in VOICE) {
      const V = VOICE[e.inst], f = hz(e.m), n = Math.round(e.len * step), rel = Math.round(V.rel * SR);
      const pan = e.pan ?? V.pan, att = Math.max(1, Math.round(V.a * SR)); let ph = 0;
      for (let i = 0; i < n + rel; i++) {
        const t = i / SR;
        let env = i < att ? i / att : V.d ? V.sus + (1 - V.sus) * Math.exp(-(t - V.a) / V.d) : 1;
        if (V.decay) env *= Math.exp(-t * V.decay);
        if (i >= n) env *= 1 - (i - n) / rel;
        const vib = V.vib ? 1 + V.vib * Math.sin(2 * Math.PI * 5.8 * Math.max(0, t - 0.16)) * Math.min(1, Math.max(0, (t - 0.16) / 0.1)) : 1;
        const dt = (f * vib) / SR; ph += dt; if (ph >= 1) ph -= 1;
        const x = e.inst === 'bass' ? tri4(ph) : pulse(ph, dt, V.duty);
        add(t0 + i, x * env * e.v, pan);
      }
    } else { // drums
      const pan = DRUM_PAN[e.inst];
      if (e.inst === 'kick') { // triangle pitch sweep + noise click
        const n = Math.round(0.16 * SR), nz = lfsr(false); let ph = 0;
        for (let i = 0; i < n; i++) { const t = i / SR; ph += (48 + 140 * Math.exp(-t * 40)) / SR; if (ph >= 1) ph -= 1;
          const body = Math.sin(2 * Math.PI * ph) * Math.exp(-t * 16) * Math.min(1, (n - i) / 200);
          add(t0 + i, (body + (i < 220 ? 0.25 * nz() * (1 - i / 220) : 0)) * e.v, pan); }
      } else {
        const P = { snare: [0.17, 24, false, 9000], hat: [0.045, 85, true, 18000], ohat: [0.12, 30, true, 16000], crash: [1.2, 3.2, false, 14000] }[e.inst];
        const [dur, dec, short, clk] = P, n = Math.round(dur * SR), nz = lfsr(short); let hold = 0, acc = 0, ph = 0, prev = 0;
        for (let i = 0; i < n; i++) {
          const t = i / SR; acc += clk / SR; while (acc >= 1) { acc -= 1; hold = nz(); }
          let x = hold;
          const hp = x - prev; prev = x; // first-difference brightens hats; snare/crash keep more body
          x = e.inst === 'snare' || e.inst === 'crash' ? x * 0.6 + hp * 0.4 : hp * 0.8 + rnd() * 0.05;
          if (e.inst === 'snare') { ph += (190 * (1 + 0.6 * Math.exp(-t * 60))) / SR; x = 0.7 * x + 0.5 * Math.sin(2 * Math.PI * ph) * Math.exp(-t * 30); }
          add(t0 + i, x * Math.exp(-t * dec) * Math.min(1, (n - i) / 300) * e.v, pan);
        }
      }
    }
  }
  // master bus: DC block (HP ~20 Hz) + gentle low-pass (~13 kHz) run circularly twice so filter state wraps
  for (const ch of out) {
    const hpA = Math.exp(-2 * Math.PI * 20 / SR), lpA = Math.exp(-2 * Math.PI * 13000 / SR);
    let xPrev = 0, hp = 0, lp = 0; const y = new Float64Array(L);
    for (let pass = 0; pass < (loop ? 2 : 1); pass++) for (let i = 0; i < L; i++) {
      const x = ch[i]; hp = hpA * (hp + x - xPrev); xPrev = x; lp = lp * lpA + hp * (1 - lpA); if (pass || !loop) y[i] = lp;
    }
    ch.set(y);
  }
  let pk = 0; for (const ch of out) for (const v of ch) pk = Math.max(pk, Math.abs(v));
  const g = Math.pow(10, peakDbfs / 20) / pk;
  return { left: Float32Array.from(out[0], (v) => v * g), right: Float32Array.from(out[1], (v) => v * g), prePeak: pk, gain: g };
}

export async function oggVorbis(left, right, quality = 2, serial = OGG_SERIAL) {
  const { createOggEncoder } = await import('./vendor/wasm-media-encoders/index.mjs');
  const enc = await createOggEncoder(); enc.configure({ channels: 2, sampleRate: SR, vbrQuality: quality });
  const parts = [];
  for (let i = 0; i < left.length; i += 4096) parts.push(Buffer.from(enc.encode([left.subarray(i, i + 4096), right.subarray(i, i + 4096)])));
  parts.push(Buffer.from(enc.finalize()));
  return fixOggSerial(Buffer.concat(parts), serial);
}

// libogg picks a random stream serial number; pin it (and recompute page CRCs) so builds are bit-reproducible.
// Only the container serial/CRC fields change; the Vorbis packets and decoded PCM are untouched.
export const OGG_SERIAL = 0x50455045; // "PEPE"
const CRC_TABLE = Array.from({ length: 256 }, (_, i) => { let r = i << 24;
  for (let k = 0; k < 8; k++) r = r & 0x80000000 ? (r << 1) ^ 0x04c11db7 : r << 1; return r >>> 0; });
export function fixOggSerial(buf, serial = OGG_SERIAL) {
  for (let p = 0; p < buf.length;) {
    if (buf.toString('ascii', p, p + 4) !== 'OggS') throw Error('bad Ogg page at ' + p);
    const nseg = buf[p + 26]; let body = 0; for (let i = 0; i < nseg; i++) body += buf[p + 27 + i];
    const len = 27 + nseg + body;
    buf.writeUInt32LE(serial, p + 14); buf.writeUInt32LE(0, p + 22);
    let crc = 0; for (let i = p; i < p + len; i++) crc = ((crc << 8) ^ CRC_TABLE[((crc >>> 24) ^ buf[i]) & 0xff]) >>> 0;
    buf.writeUInt32LE(crc, p + 22); p += len;
  }
  return buf;
}

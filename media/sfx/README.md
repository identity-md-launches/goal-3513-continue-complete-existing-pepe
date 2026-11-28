# PEPE RUN sound effects

`cues.wav` is a 22.05 kHz, mono, signed 16-bit PCM sprite; `cues.json` maps each
cue to `[startMs, endMs]` (end exclusive) with >=80 ms digitally silent guards.
`manifest.json` describes every cue, the format, licence status and listening record.

Cues: menu, jump, duck, landing, milestone, revive, death (original seven) plus
start, best, pause, resume, countdown, click, purchase (purchase/unlock), royal
(Royal extra-life purchase), jackpot (weekly settlement/win).

Regenerate and validate (ES modules, matching the repository's `"type": "module"`):

```sh
node media/sfx/synthesize.mjs
node media/sfx/check.mjs
```

`check.js` is the legacy CommonJS check kept for `tools/check.mjs`.
Original procedural synthesis; no third-party samples. Listening evidence is
recorded separately from waveform checks in `manifest.json` (currently: not performed).

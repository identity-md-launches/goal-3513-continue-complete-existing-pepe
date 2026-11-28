# PEPE RUN music

The existing `media/music/run.ogg` URL serves the full 24-bar run loop at 150 BPM. The rest of the pack uses its lead, harmony, and synthesizer voices for shorter world themes and cues.

| Export | Use | Duration | Playback |
| --- | --- | ---: | --- |
| `run.ogg` | Lily Marsh and gameplay fallback | 38.400 s | Loop |
| `neon-rooftops.ogg` | Brighter A-section arrangement at 165 BPM | 11.636 s | Loop |
| `ruined-observatory.ogg` | Lower B-section arrangement at 138 BPM | 13.913 s | Loop |
| `menu.ogg` | Drumless opening motif at 110 BPM | 8.727 s | Loop |
| `game-over.ogg` | Low-register hook with a dominant ending | 1.625 s | One-shot |
| `jackpot.ogg` | Hook in the relative major with a held chord | 2.156 s | One-shot |

`manifest.json` supplies paths relative to its own location, gameplay world IDs, exact audio durations, loop bounds in samples, target master peaks in dBFS, and export hashes. All loops cover the full decoded file from sample zero through the exclusive end. `loop: null` identifies a one-shot. The app owns when to switch world tracks and when to play cues.

## Build and verification

From the checkout root, run `node media/music/build.mjs` to regenerate the Ogg Vorbis exports and manifest. Edit the full score and synth in `run-score.mjs` and the cue arrangements in `build.mjs`. The builder writes stereo 44.1 kHz Vorbis q2 and fixes each Ogg stream serial and page checksums for reproducibility.

Run `node media/music/check.mjs` to regenerate in memory, compare the exact shipped bytes and manifest, and decode all six shipped Oggs. The check covers sample rate, channel count, exact sample count, finite PCM, clipping, peak and RMS levels, signal-to-error ratio against the rendered master, both channels of each loop seam, and one-shot boundaries. It also enforces the 2.5 MiB limit for the whole directory. Both commands use Node and the included [codec dependencies](vendor/README.md).

The full run master matched the pinned prior job's two float PCM channels bit for bit. The local decoded run measured 1,693,440 samples per channel, a −6.44 dBFS peak, and a −20.62 dBFS RMS level. The maximum measured seam step across all four loops was 0.03137 full scale (run, left channel). All six exports had zero clipped samples. No listening check was performed. A listening pass on desktop and mobile remains open for musical balance against SFX, continuous playback across loop seams, and transitions between tracks in the app.

## Provenance and rights

The full run composition and synthesis source came from IdentityMD job `04ee3159-9e64-4d01-bf0c-0cb280e0d7a1` at commit [95e58fe7d05acd08f47986e6b64f19c7050fc73d](https://github.com/identity-md-launches/launch-3507-deliver-one-original-production/commit/95e58fe7d05acd08f47986e6b64f19c7050fc73d). That commit contains the score, a WAV-analysis script, and the encoder. This pack renders from that score and synthesizes its arrangements without external recordings or samples.

Music asset rights remain unresolved. Release review needs the prior job's applicable asset terms or written confirmation that the project may use, adapt, redistribute, and publish the score and its derivatives in PEPE RUN. The vendored codec licenses apply to the tools.

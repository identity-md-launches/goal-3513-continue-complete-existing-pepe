# PEPE RUN parallax backgrounds

Three night worlds share one atlas. Each world has a far, mid and near layer, and an opaque ground strip. Two ground transition strips join the worlds.

| File | Purpose |
| --- | --- |
| `backgrounds.png` | Runtime atlas, 1280 × 384 PNG RGBA8 (original path kept) |
| `backgrounds.json` | Rectangles, horizon, ratios, thresholds and transitions (original path and keys kept) |
| `backgrounds.source.svg` | Editable vector source with one group per rectangle. It reconstructs the PNG exactly. |
| `build-atlas.py` | Editable generator (Python 3 standard library). Writes the three files above. |
| `worlds.mjs` | World selection by distance and integer layer offsets (pure JS) |
| `check.mjs` | Pack check: `node media/backgrounds/check.mjs` |
| `provenance.json` | Reuse/change inventory, hashes, and licence status |

## Layout (top-left origin, exclusive right/bottom)

| Row / world | far (0.12) | mid (0.38) | near (0.72) | ground strip (1.0) | ground transition into this world |
| --- | --- | --- | --- | --- | --- |
| Lily Marsh, 0 m | 0,0 320×128 | 320,0 | 640,0 | 960,104 320×24 | none (first world) |
| Neon Rooftops, 400 m | 0,128 | 320,128 | 640,128 | 960,232 320×24 | 960,128 320×24 |
| Ruined Observatory, 1000 m | 0,256 | 320,256 | 640,256 | 960,360 320×24 | 960,256 320×24 |

The other pixels in column x ≥ 960 are transparent black. The first three columns are pixel-identical to the reused delivery. The atlas is still three rows of 128 px. A renderer that reads `rows = height / 128` and only columns 0–2 behaves as it did before.

## Drawing

- Draw far, then mid, then near, then the ground strip, then actors. Every cell shares the horizon at cell-local **y = 104**. Put the top row of each ground strip on that line. Strips are 24 px tall, which is the cell's 104–127 band.
- Scroll: `srcX = floor(cameraPx * ratio) mod 320`, using `layerSourceX` in `worlds.mjs`. Wrap each rectangle on its own. Never wrap the whole atlas. Use nearest sampling, clamp to the rectangle, place at integer screen positions, and use an integer scale if you scale.
- Seams: in every repeating rectangle, column 319 equals column 0. A transition strip's column 0 equals the source world's ground column 0. Its column 319 equals the destination world's ground column 0. So the sequence `A…A | T | B…B` tiles with no step.
- World selection uses the greatest `startDistanceMeters` ≤ distance. Lily Marsh starts at 0 m, Neon Rooftops at 400 m and Ruined Observatory at 1000 m. The observatory is kept forever after 1000 m, and nothing loops back to the marsh. Use `worldIndexForDistance` or `selectWorld`.
- Transitions: draw the transition strip as the first ground tile at or after the threshold, then destination tiles. Either switch far/mid/near at the threshold or crossfade them over `blendMeters` (6.4 m, one ground tile at the engine's 20 mm/px, from `game/engine.mjs` `MM_PER_PX`).
- Art only. No rectangle is collision geometry. Nothing here changes the engine's ground line, actor positions, speed or physics.

Every opaque pixel at cell-local y ≥ 64, strips included, is capped at relative luminance 0.052, so bright actor sprites stand out from the play corridor.

## Regenerate and check (offline)

```sh
python3 media/backgrounds/build-atlas.py          # rewrite png/json/svg in place
python3 media/backgrounds/build-atlas.py OUT --previews PREVIEWDIR   # write elsewhere, plus a review render (not delivered)
node media/backgrounds/check.mjs
```

`check.mjs` checks the following:
- PNG signature, CRCs and RGBA8 header.
- JSON invariants: horizon 104, ratios 0.12/0.38/0.72, the 0/400/1000 m thresholds and final-world retention.
- Rectangles: in bounds, no overlaps, and nothing drawn outside them.
- Alpha: far, ground and transition rectangles are opaque. Mid and near use binary alpha with no RGB bleed.
- Seams: every repeating rectangle and both transition joins.
- Horizon: the near band is opaque and mid is empty below y = 104.
- The luminance cap.
- The x < 960 pixels against the reused delivery's pixel hash.
- Threshold selection cases.
- That the SVG reconstructs the PNG exactly.
- The provenance hashes.
- A full regeneration into a temporary directory, compared pixel-for-pixel (PNG), and byte-for-byte for the JSON and SVG.

## Known integration gaps (owned by the renderer target, not this pack)

`web/js/render.mjs` (as of trunk 6b08ee0) uses ratios 0.15/0.4/0.8 instead of 0.12/0.38/0.72. It changes world every 500 m instead of at 0/400/1000 m with final-world retention. It scales cells by 168/128, which is not an integer, so the horizon at y = 104 lands at screen y ≈ 136.5 and not on its `GROUND_Y = 168`. It does not draw the ground or transition strips. This pack keeps the original paths and the first three columns, so that renderer still runs unchanged.

## Provenance and rights

See `provenance.json`. The 9 scenery cells, the generator and the SVG approach are reused from job 8d432742-6d5b-4b4b-a977-e3b66fe324a3:
- repository identity-md-launches/launch-3506-deliver-one-production-parallax-world, commit a3f782e55ce88e390dbecf70fda55f819b0e6121, `artifacts/`;
- atlas sha256 `84d044cf05e95e67aa3d8aaa4734e77a049350f2e382a245bd4ebd16854ac18d`.

The ground strips and transitions were drawn for this target in the same generator. The concept image, preview renders, reference copies and the old `atlas_source.py`/`check_atlas.py` (the pre-a3f782e reference pack) are left out.

No licence file exists in either the reused repository or this one. No licence grant for the artwork has been found. The rights holder must still confirm a licence, and the PEPE name and character rights are unverified. See `provenance.json` → `licence`.

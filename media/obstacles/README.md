# PEPE RUN obstacle pack

Engine-exact animated obstacle sprites for the four kinds in `game/engine.mjs` (`peperun-physics/2`),
one variant per world from `media/backgrounds/backgrounds.json`. Physics is not changed here.

| kind | frame (w x h) | bottomPx | action |
|---|---|---|---|
| `ground_small` | 24 x 30 | 0 | jump |
| `ground_tall` | 22 x 46 | 0 | jump |
| `ground_wide` | 56 x 28 | 0 | jump |
| `overhead` | 64 x 120 | 30 | duck (24 px duck box clears the 30 px gap, 44 px standing box does not) |

## Files
- `obstacles-atlas.png` (698x368): one row per world (`lily-marsh`, `neon-rooftops`, `ruined-observatory`),
  per row the kinds in `KIND_CODES` order, 4 frames each, 2 px transparent gutters, binary alpha.
- `obstacles.json` (schemaVersion 2): `kinds[kind].variants[worldId].frames[i].sourceRect`,
  `solidBounds` (= the full frame), `anchor` (bottom-left -> `(xPx, bottomPx)`), `frameDurationsMs`
  (4 x 120 ms), `overhead.safeGap`, `render.destRect`. The v1 keys (`image`, `cell`, `obstacles`)
  still describe `obstacles.png` for the current renderer.
- `obstacles.png`: the imported v1 sheet, unchanged. `legacy-v1.mjs`: its exact Node port.
- `obstacles-preview.png`: each world at the renderer's 320x192 view (ground y=168), scaled x2, with
  standing (green) and ducking (gold) player boxes.
- `generate.mjs`: the editable source. `build_obstacles.py`: imported v1 generator, unchanged.
- `check.mjs`, `provenance.json`, `PROVENANCE.md`.

## Renderer contract
```js
const k = meta.kinds[o.kind], f = k.variants[worldId].frames[Math.floor(ms / 120) % 4].sourceRect;
ctx.imageSmoothingEnabled = false;
ctx.drawImage(atlas, f.x, f.y, f.w, f.h, RUNNER_FRONT_X + o.xPx, GROUND_Y - o.bottomPx - o.heightPx, f.w, f.h);
```
Frames are already `widthPx x heightPx`, so there is no stretch: the visible silhouette touches all four
edges of the collision rect, and the overhead's bottom opaque row is exactly its underside at 30 px.
`worldId` uses the backgrounds pack's selection (`media/backgrounds/worlds.mjs`). The animation is cosmetic only.

## Commands
```
node media/obstacles/generate.mjs           # rewrite atlas, preview, json
node media/obstacles/check.mjs              # full verification, exits 1 on failure
```

# Obstacle pack provenance

- **Original artwork**, procedurally drawn from code in this directory (Node standard library only).
  No third-party art, fonts, AI-generated images, samples or external image services.
- **v1 sheet** `obstacles.png` (256x128, 64x64 cells, row 0 ground hazard, row 1 overhead gate) is the
  imported trunk file, byte-identical (sha256 `8855ff08…e777b`). Its generator `build_obstacles.py` is
  kept unchanged; `legacy-v1.mjs` is an exact Node port and `check.mjs` proves it reproduces every pixel.
- **v2 engine atlas** `obstacles-atlas.png` is drawn by `generate.mjs`, reusing the v1 style: 1 px
  `#F4F1FF` outline + 1 px `#140826` inner ring, v1 Lily Marsh palette, climbing spike glow, scrolling
  chevrons, hazard stripes and blinking underside lamps. Neon Rooftops and Ruined Observatory palettes are new.
- **Previous purchased child** `3eff63b4-ac65-42a0-af2c-1e96d2124a99`: blocked with
  `node create_image: runtime_error`, no delivered commit (as stated in the batch brief). Nothing from
  it was used and its external image dependency was not retried. No new paid job was started.
- **Rights**: original work contributed to the PEPE RUN project. No owner licence or IP clearance is
  recorded yet; that is an owner/legal input before paid launch.
- Machine-readable record with decoded-pixel hashes: `provenance.json`.

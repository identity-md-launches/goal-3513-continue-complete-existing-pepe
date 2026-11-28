# PEPE RUN logo pack

The completed PEPE RUN logo from job `b46d4b32-f528-477c-865b-9df7fd7a1b48` is preserved byte for byte at the existing project paths. The editable master has separate SVG groups for the runner, speed trails, wordmark, and tagline. The prior job generated a concept using OpenAI image generation, sampled it onto a 128 × 128 grid, mapped it to a limited palette, and traced it into editable rectangles. [Pinned delivery and original renderer](https://github.com/identity-md-launches/launch-3503-deliver-one-production-pepe/tree/66548953dc1c1c3469826ecbfe225acf0a6105cc)

| Local file | Prior delivery file | SHA-256 |
| --- | --- | --- |
| `logo.svg` | `deliverables/pepe-run-logo.svg` | `c30dc4cacd30f29d857e5408dc0e59ea875dce92aec6b3c9538333b6792441e3` |
| `logo.png` | `deliverables/pepe-run-logo.png` | `549834b7cc87d485681e3104c3ccbe526e8beac962a04f52096ce2ea092224a5` |
| `check-32.png` | `deliverables/pepe-run-preview-32.png` | `efd55de2e3b503f243d974814367a412a945c9a4347ae9b2ee5f0059b14125fe` |

The pre-update project PNG had SHA-256 `26825c2537fcc83a682f7f5ce7b90a70d9704c5951162e03c524104e6859fa74`, matching the prior job's reference image. The pinned delivery manifest is retained verbatim as `upstream-manifest.json`. Its `artifacts/` paths describe the prior repository. `sha256.json` lists the local assets. [Original project reference](https://raw.githubusercontent.com/identity-md-launches/goal-3502-build-audit-deploy-pepe/c37a47850e3f6605a39c8b6259248c9424a4e47a/media/logo/logo.png)

## Web assets

| Path relative to `media/logo/` | Use |
| --- | --- |
| `logo.svg`, `logo.png` | Editable master and opaque 512 × 512 production image |
| `check-32.png` | Original circular readability sample |
| `favicon-16.png`, `favicon-32.png`, `favicon.ico` | Circular PNG icons with transparent corners and a two-frame ICO. The 32 px asset reuses the original preview. |
| `apple-touch-icon.png` | Opaque 180 × 180 Apple touch icon |
| `site.webmanifest`, `icon-192.png`, `icon-512.png` | Manifest and square opaque icons with paths relative to the manifest |
| `social-card.png` | Opaque 1200 × 630 sharing image with the full wordmark and tagline |

From the repository root, run `node media/logo/check.mjs` to check the pack without network access or installed packages. Run `node media/logo/generate.mjs test/scratch/logo-render` to render the PNG and ICO files to a fresh output directory. The generator ports the prior rectangle renderer and crop. The check verifies the published bytes against their hashes and compares decoded pixels with offline regeneration, since the compressed bytes can vary by zlib version.

## Cost and rights

The prior job's cost record reports US$0 metered, zero receipts, and one unmetered item. The unmetered amount is unknown. This update commissioned no new media and generated the added formats locally from the prior artwork. [Prior job cost record](https://api.imd.fun/jobs/b46d4b32-f528-477c-865b-9df7fd7a1b48/cost)

The pinned delivery states, “This package grants no separate license.” The pinned tree contains no license file. Rights in the original reference, the applicable image-generation terms for the prior job, and clearance for use of the Pepe name and character association remain unresolved. Public branding approval requires the reference permissions, applicable generation terms or other recorded grant, and owner confirmation of name and character clearance. The completion and cost records establish delivery and metering history. [Prior delivery rights statement](https://github.com/identity-md-launches/launch-3503-deliver-one-production-pepe/blob/66548953dc1c1c3469826ecbfe225acf0a6105cc/README.md#review-and-rights)

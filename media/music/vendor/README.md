# Music build dependencies

All modules are local files. The codec tools are used by the Node build and check. The game can serve the Oggs and manifest directly.

| Dependency | Source and local changes | License |
| --- | --- | --- |
| wasm-media-encoders 0.7.0 | Encoder from the pinned prior music job. The upstream package revision is `4a45333baadbab312d1cc0911151dfad23157c51`. The prior job replaced three SWC imports with local equivalents. This pack removes the unused LAME payload and its MP3 factory/export. | [MIT](wasm-media-encoders/LICENSE) |
| SWC helpers 0.5.10 | License for the upstream helpers whose behavior the local equivalents implement. | [Apache-2.0](licenses/swc-helpers.txt) |
| @wasm-audio-decoders/ogg-vorbis 0.1.20 and common 9.0.7 | Published single-threaded decoder, common module, and generated Wasm wrapper from wasm-audio-decoders revision `6fe55b9a29543d0a5a2d896338c39199a81d9a58`. Imports point to the local modules. The unused worker entry points are omitted. | [MIT](ogg-vorbis-decoder/LICENSE) |
| codec-parser 2.5.0 | Published, unbundled JS source from revision `7834ca161922cd58f5e627d75b7dcc45dcce7e58` in its own replaceable module directory. | [LGPL-3.0](codec-parser/LICENSE), [GPL-3.0](codec-parser/GPL-3.0.txt) |
| simple-yenc 1.0.4 | Published editable JS source used to unpack embedded Wasm. | [MIT](simple-yenc/LICENSE) |
| libogg and libvorbis | Xiph.Org libraries used by the codec builds. Decoder source revisions are libogg `3069cc2bb44160982cdb21b2b8f0660c76b17572` and libvorbis `84c023699cdf023a32fa4ded32019f194afcdad0`. | BSD-3-Clause for [libogg](licenses/libogg.txt) and [libvorbis](licenses/libvorbis.txt) |
| puff 2.3 | Mark Adler's inflater, embedded by the decoder's common module. | [zlib](licenses/puff.txt) |

Upstream repositories are [wasm-media-encoders](https://github.com/arseneyr/wasm-media-encoders), [wasm-audio-decoders](https://github.com/eshaz/wasm-audio-decoders), [codec-parser](https://github.com/eshaz/codec-parser), and [simple-yenc](https://github.com/eshaz/simple-yenc).

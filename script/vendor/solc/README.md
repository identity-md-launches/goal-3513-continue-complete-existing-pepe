# Vendored Solidity compiler 0.8.26 (offline build dependency)

`script/lib.mjs` pins `solc 0.8.26+commit.8a97fa7a`, the version in the root `foundry.toml`. This directory
holds that compiler as ordinary committed files, so `node script/build.mjs` and every check that recompiles
run with no network and no tool installed beyond Node 22. This is not a git submodule, and there is no
download step at build time.

| File | What it is | sha256 |
|---|---|---|
| `solc-linux-amd64-v0.8.26+commit.8a97fa7a.br` | The upstream static linux-amd64 binary, compressed with brotli (quality 11, window 24) by Node's built-in `zlib` | `41464c75ee4a6872d83eb1f48589e2afe28b0dae8aa22aeb3ea7b7c97c8ee694` |
| `LICENSE.txt` | The solc licence, GNU GPL v3, copied unchanged from `https://raw.githubusercontent.com/ethereum/solidity/v0.8.26/LICENSE.txt` | `0ae0485a5bd37a63e63603596417e4eb0e653334fa6c7f932ca3a0e85d4af227` |

## Upstream identity of the binary after unpacking

These values come from `https://binaries.soliditylang.org/linux-amd64/list.json`:

- URL: `https://binaries.soliditylang.org/linux-amd64/solc-linux-amd64-v0.8.26+commit.8a97fa7a`
- sha256: `0xd5f23436f443edb85d8e76906d12f0a86ce0490e7663a9e608efeb7a93f149ef`
- keccak256: `0x9d138fc8bb5c20b4aaaa3a868d16eb897584ce8536a5c3a466d718e47ccbafb7`
- IPFS: `Qmctr14Exi4R3nbhcg3fYsMDesZ8PBzfgPpLfprvFy7ANZ`
- size: 15,434,456 bytes
- `solc --version`: `0.8.26+commit.8a97fa7a.Linux.g++`

`vendoredSolc()` in `script/lib.mjs` handles the binary in this order:

1. It checks the compressed file's sha256.
2. It decompresses the file into the OS temp directory (`$TMPDIR/peperun-solc-d5f23436f443edb8/solc-0.8.26`), never into the repository.
3. It requires the upstream sha256 and keccak256 above before using the binary.
4. It re-checks the sha256 on every later use.

The binary is linux x86-64 only. On another platform, `findSolc()` falls back to `$SOLC`, `~/.svm` or `PATH`. On those paths it requires `--version` to report the exact pinned long version.

## Source (GPL-3.0 corresponding source)

- Tag: `https://github.com/ethereum/solidity/tree/v0.8.26`
- Release tarball: `https://github.com/ethereum/solidity/releases/download/v0.8.26/solidity_0.8.26.tar.gz`
  - sha256 `5d48c9a38e101eb494bc58e20cf3786a8910d89c2ca0073ab04738edd30cf03a`

The compiler is a build tool only. PEPE RUN's contracts are MIT-licensed sources, and the compiler's licence does not extend to them.

## How it was produced (reproduce)

```sh
curl -sSfL -o solc https://binaries.soliditylang.org/linux-amd64/solc-linux-amd64-v0.8.26+commit.8a97fa7a
sha256sum solc   # d5f23436f443edb85d8e76906d12f0a86ce0490e7663a9e608efeb7a93f149ef
node -e 'const z=require("zlib"),fs=require("fs");const b=fs.readFileSync("solc");fs.writeFileSync("solc.br",z.brotliCompressSync(b,{params:{[z.constants.BROTLI_PARAM_QUALITY]:11,[z.constants.BROTLI_PARAM_LGWIN]:24,[z.constants.BROTLI_PARAM_SIZE_HINT]:b.length}}))'
```

Compressed bytes can vary between brotli versions. The binding check is the upstream sha256 and keccak256 of the decompressed output. `test/artifact-refresh/check.mjs` verifies them.

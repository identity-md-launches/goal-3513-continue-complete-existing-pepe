# PEPE RUN

PEPE RUN is a deterministic 2D endless runner with browser free practice and an
Ethereum weekly-jackpot system under development. This repository continues
[the existing project at commit 6083f1b5db4c14344351876ca9d2d057b768ad85](https://github.com/identity-md-launches/goal-3502-build-audit-deploy-pepe/tree/6083f1b5db4c14344351876ca9d2d057b768ad85).
The original component paths and implementations are preserved.

The imported browser page is free practice: no wallet or payment, and its local
records do not qualify for the jackpot. Building this page does not enable paid
play or deploy contracts. Paid play still requires the integrated system,
independent security review, infrastructure and legal eligibility validation,
and Sepolia testing before Ethereum mainnet deployment.

The approved continuation uses direct transfers to
`0x000000000000000000000000000000000000dEaD` for the 25% sink share. This removes
tokens from circulation while **totalSupply remains unchanged**. The 50% weekly
jackpot / 25% sink / 25% developer split is retained. The imported Solidity still
uses unsupported IMD burn calls; the sink change belongs to subsequent contract
work. Passing the existing tests is not evidence that those purchases work on
mainnet.

| Path | Contents |
| --- | --- |
| `src/`, `test/` | Solidity contracts and Foundry tests |
| `game/` | Deterministic engine, replay fixtures, tests and fixture generator |
| `backend/` | Protocol, SQLite store, admission and authoritative runtime components |
| `web/` | Free-practice HTML, CSS, browser modules and tests |
| `media/` | Characters, backgrounds, obstacles, logo, music and sound effects, plus source/check tools |
| `docs/` | Existing contract, protocol and verification documentation |

Operational handoff, machine-readable release readiness, restore/incident
runbook, reuse ledger and integrated audit triage are in
[`docs/operations/`](docs/operations/) and [`docs/audit/triage/`](docs/audit/triage/).
Paid play is fail-closed until those ledgers contain independently verified
real evidence; null or unapproved entries never enable it.
| `tools/` | Stable npm entry points and shared tooling |
| `dist/` | Generated static site and SHA-256 manifest; ignored by Git |
| `test/scratch/` | Temporary checks, databases and build staging; ignored by Git |

Use **Node >=22.13** (the backend uses `node:sqlite`) and npm. There are no npm
dependencies and no install step is needed for these scripts. `npm run check`
also needs Python 3 for the existing background check. Install Foundry and cache
Solidity **0.8.26** for Solidity verification. The imported protocol check has its
own Foundry prerequisite and can download a hash-verified compiler into scratch
if none is found; set `SOLC_PATH` for that check and `FOUNDRY_SOLC` for Foundry to
an already installed compiler if needed. The final Forge step always runs
offline. No RPC or signer is needed for the local suite.

| Command | What it runs |
| --- | --- |
| `npm test` | `tools/test.mjs`: recursively discovers every `*.test.mjs` and passes the sorted paths explicitly to `node --test`; excludes `test/scratch/`, all `node_modules/`, Git metadata and symlinks |
| `npm run check` | `tools/check.mjs`: runs the full test suite, then discovered component checks in sorted order, then `forge test --offline` if Forge is installed |
| `npm run test:game` | `tools/test-game.mjs`: runs `game/test/**/*.test.mjs` through the same Node runner, retaining the original game-only behavior |
| `npm run fixtures:game` | `tools/fixtures-game.mjs`: executes the existing `game/tools/make-fixtures.mjs`, regenerating `game/fixtures/replays.json`; review the resulting diff |
| `npm run site` | `tools/build-site.mjs`: builds `dist/` and prints its sorted SHA-256 manifest |
| `npm run serve` | `tools/serve.mjs`: serves the repository root at `http://127.0.0.1:8080/web/`; `/` redirects there |

`check` recognizes `check.mjs`, `check.js`, `check.cjs`, `check.py`, `check.sh`,
and names starting with `check-` or `check_` with those extensions. Node scripts
use the current Node executable, Python scripts use `python3`, and shell scripts
use `sh`. Check discovery also excludes generated `dist/`, `out/` and `cache/`.
Checks run from the repository root, with their original output and a
final `PASS` or `FAIL` line per step. A failure does not prevent later checks
from running; any failure makes the final exit code nonzero. Missing Forge is
reported as `SKIP` for the final optional step; it does not suppress a component
check's own prerequisite failure. Future waves can add component checks or edit
`tools/` without changing `package.json`.

The imported checks currently cover admission, protocol, runtime, backgrounds,
characters and SFX. `tools/run-commonjs.mjs` gives the existing SFX `check.js`
its CommonJS bindings and original directory without changing `type: module`.
`tools/common.mjs` supplies root resolution, discovery and child-process status
handling. `tools/static-server.mjs` provides the preview server's request handler.
The music `measure.mjs` is an optional decoding/reporting utility,
not an assertion check; it requires its separately documented decoder package
and is not part of this dependency-free runner. Media generators are not run
by `check`.

The site build copies browser files under `web/`, the original
`game/engine.mjs`, and media assets under `media/`. Its root `index.html` uses
`<base href="./web/">` so the original relative links and module imports
resolve correctly both at a domain root and under a subdirectory. The original
`web/index.html` is also present unchanged. Backend code, test fixtures and
media generators are excluded. Successful builds replace `dist/`, removing
stale files. Source files are never rewritten. `dist/SHA256SUMS` records every
published file except itself; verify it with:

```sh
npm run site
cd dist
sha256sum -c SHA256SUMS
```

Serve the repository with `npm run serve` and visit `/dist/` to preview the
built root page or `/web/` for the source page. Publish the contents of `dist/`
on a static host supporting JavaScript modules, JSON, PNG, SVG, Ogg and WAV MIME
types. No backend rewrite or SPA fallback is required.

```sh
npm run serve -- --port 8081
npm run serve -- --host 0.0.0.0 --port 8081
npm run serve -- --help
```

The second command exposes the development server to the local network for
phone testing. This is a local preview server, not production hosting. It
supports GET, HEAD and single byte ranges for media; it rejects path traversal,
hidden files, scratch files, dependency directories, SQLite files and symlinks
escaping the repository. It does not list directories. Stop it with Ctrl-C.

Foundry keeps the original offline compiler, optimizer, Cancun EVM and metadata
settings, with only read access added for the repository via `fs_permissions`.
The existing fork test returns early unless `IMD_FORK_RPC` is provided. A green
offline suite therefore does not attest that a fork transaction was exercised.

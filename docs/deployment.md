# PEPE RUN contract deployment

**Status: not deployed.** No contract exists yet on Sepolia (11155111) or on Ethereum mainnet (1). These scripts get both contracts ready for a deployment someone can reproduce. They never broadcast, never hold a key and never fill in a missing value. A mainnet-fork test passing does **not** mean a live Sepolia or mainnet deployment succeeded.

## What is in the repository

| Path | Contents |
|---|---|
| `deployments/artifacts/RunVerifier.json`, `RunArcade.json` | ABI, creation and runtime bytecode with their keccak256, `immutableReferences`, the constructor schema, compiler settings, and the sha256/keccak256 of each source file |
| `deployments/artifacts/standard-json-input.json` | The exact solc standard-JSON input, for Etherscan/Sourcify verification |
| `deployments/manifest.json` | Deploy order (RunVerifier, then RunArcade), the rules hash recomputed from `game/engine.mjs` and its dependencies, source and bytecode hashes |
| `deployments/chain-1.json`, `deployments/chain-11155111.json` | Per-chain configuration. Every value that has not been supplied is `null` |
| `deployments/evidence/sepolia-rehearsal.json` | Template for the Sepolia rehearsal receipts. `status: not-run` |
| `script/build.mjs` | Compiles with the pinned solc `0.8.26+commit.8a97fa7a` (binary sha256 `d5f23436…149ef`), using the same settings as `foundry.toml`: optimizer 200 runs, cancun, `bytecode_hash=none`, no CBOR. `--check` fails if the committed artifacts differ from a fresh build |
| `script/deploy.mjs` | `plan`, `initcode`, `ctor-args`, `verify-onchain` (read-only) |
| `script/rehearse.mjs` | `fork`, `sepolia`, `steps`. Each run reports exactly one status: `passed`, `failed`, `skipped`, `error`, `receipts-unverified` or `verified` |
| `script/check.mjs` | Tests the schema, guards and encoding, and checks that the artifacts match a fresh build (solc and `forge build`) |

Rules hash: `0xc1ac72b3b48d0ae00785493643166df13ba8c0d160cbdcd6a9e32388e8e7a338` (`peperun-physics/2`). The check recomputes it from the source files.

Constructor arguments are all immutable:
- `RunVerifier()` takes none.
- `RunArcade(verifier, admissionAuthority, scoreAuthority, replayVerifier, token)` takes five addresses. The constructor reverts if:
  - any two roles share a key,
  - a role is not a valid signer,
  - the verifier or the token has no code,
  - the token's unit is not divisible by 4,
  - on chain 1, the token is not the pinned IMD `0xD34a99Bc0f67aE1bbd63C660e6d0b0dd03E263B7`.

Prices (1/5/10 IMD), the 50/25/25 split, the sink `0x000000000000000000000000000000000000dEaD` and the developer wallet `0x83027AD9d0D5374335086c539dADD1db983441B0` are constants. No owner exists and nothing can change them. Tokens sent to the sink leave circulation, but `totalSupply` does not change.

## Absent inputs (blocking)

Each of these is `null` in the config and only the requester or the operators can supply it. `node script/deploy.mjs plan --chain <id>` lists them and exits with code 3.

Both chains:
- `rpcEndpoint`: an https endpoint with no credential in the URL. Pass the real URL at runtime as `$RPC_URL`.
- `deployer`: the address of the deployer's own wallet. It must not be one of the signer keys.
- `roles.admissionAuthority`, `roles.scoreAuthority`, `roles.replayVerifier`: three distinct EIP-55 addresses for the signer keys.
- `operators.admissionAuthority`, `operators.scoreAuthority`, `operators.replayVerifier`: the names of three **independent** operating parties, one per role.
- `requires.securityAudit`, `requires.infrastructure`, `requires.legalEligibility`, `requires.ipRights`: references to the approval evidence for each.

Sepolia only:
- `token.address`: an **existing** Sepolia ERC20 that the requester designates. These scripts create no token and substitute none. It must not be the mainnet IMD address.
- `token.designatedBy`: a reference to the requester's confirmation of that token.

Mainnet only:
- `requires.sepoliaRehearsal`, plus `deployments/evidence/sepolia-rehearsal.json` with every transaction filled in and `status: verified`.

Evidence that is also absent:
- Sepolia receipts for every rehearsal step.
- The mainnet fork run, which needs `IMD_FORK_RPC`.
- Deployed addresses (`deployed.RunVerifier`, `deployed.RunArcade`).
- Explorer verification.

The guards reject these values:
- zero, sink or developer addresses used as a role or deployer,
- publicly known test keys (anvil/hardhat, forge default, `vm.addr(n)`),
- repeated-digit or low placeholder addresses,
- addresses without an EIP-55 checksum,
- a deployer that is also a signer,
- two roles that share a key or an operator,
- `broadcastByDefault: true`,
- unknown keys such as `privateKey`.

## How operators use their own wallets

1. Fill in the config for chain 11155111 with real values and commit it. Never put a key in the config.
2. `node script/deploy.mjs plan --chain 11155111`: rebuilds and compares the artifacts, then prints the commands to sign:
   - `cast send --create "$(node script/deploy.mjs initcode RunVerifier --chain 11155111)" $DEPLOYER_WALLET_FLAGS`. Set `$DEPLOYER_WALLET_FLAGS` to `--ledger`, `--trezor` or `--account <keystore>`. Never use `--private-key`.
   - `forge verify-contract … --compiler-version v0.8.26+commit.8a97fa7a --optimizer-runs 200 --evm-version cancun`
   - RunArcade comes next, with `initcode RunArcade --verifier $VERIFIER`, then `verify-contract --constructor-args "$(… ctor-args …)"`.
3. `RPC_URL=… node script/deploy.mjs verify-onchain --chain 11155111 --verifier … --arcade …`: a read-only check. It requires the RunVerifier runtime to match exactly, requires the RunArcade runtime to match everywhere except the immutable slots, and checks every immutable's value.
4. Run the Sepolia rehearsal from real wallets (`node script/rehearse.mjs steps`):
   1. `deployRunVerifier`, then `deployRunArcade`
   2. `approveEntry`, then `purchaseEntry` (1 IMD-unit)
   3. `approveSkin`, then `purchaseSkin` (5)
   4. `approveRoyal`, then `purchaseRoyal` (10)
   5. `submitScore`, which needs signatures from the two independent score operators
   6. `settleWinnerWeek`, which pays the whole pot to the highest score; a tie goes to the lower entry ID
   7. `settleEmptyWeekRollover`, which rolls the pot over to the next week

   Write each transaction hash into `deployments/evidence/sepolia-rehearsal.json`. Then `RPC_URL=… node script/rehearse.mjs sepolia --write` fetches the actual receipts, checks status and target, and sets `status: verified`. Without receipts it reports `skipped`. Without an RPC it reports `receipts-unverified`.
5. Mainnet fork: `IMD_FORK_RPC=… node script/rehearse.mjs fork` runs `RunArcadeForkTest`, which does purchases, a score and settlement against pinned IMD state. Without `IMD_FORK_RPC` it reports `skipped`, which is not a pass. A fork result never stands in for a Sepolia or mainnet result.
6. Only after steps 1–5, and after the security, infrastructure, legal and IP approvals are recorded, fill in `chain-1.json` and repeat steps 2–3 with `--chain 1`. Paid play stays disabled until all of this evidence exists.

## Checks

`node script/check.mjs` must exit 0. If the pinned solc is missing it downloads it into `.cache/solc/`, checks its sha256, and uses it. You can point it at your own copy with `SOLC=/path`.

# PEPE RUN contract deployment

**Status: not deployed by this item.** The Sepolia (11155111) and Ethereum mainnet (1) configurations have no recorded deployment addresses. These scripts get both contracts ready for a deployment someone can reproduce. They never broadcast, never hold a key and never fill in a missing value. A mainnet-fork test passing does **not** mean a live Sepolia or mainnet deployment succeeded.

## What is in the repository

| Path | Contents |
|---|---|
| `deployments/compiled/RunVerifier.json`, `RunArcade.json` | ABI, creation and runtime bytecode with their keccak256, `immutableReferences`, the constructor schema, compiler settings, and the sha256/keccak256 of each source file |
| `deployments/compiled/standard-json-input.json` | The exact solc standard-JSON input, for Etherscan/Sourcify verification |
| `deployments/manifest.json` | Deploy order (RunVerifier, then RunArcade), the rules hash recomputed from `game/engine.mjs` and its dependencies, source and bytecode hashes |
| `deployments/chain-1.json`, `deployments/chain-11155111.json` | Per-chain configuration. Every value that has not been supplied is `null` |
| `deployments/evidence/sepolia-rehearsal.json` | Template for the Sepolia rehearsal receipts. `status: not-run` |
| `script/build.mjs` | Compiles with the pinned solc `0.8.26+commit.8a97fa7a` (binary sha256 `d5f23436…149ef`), using the same settings as `foundry.toml`: optimizer 200 runs, cancun, `bytecode_hash=none`, no CBOR. `--check` fails if the committed artifacts differ from a fresh build |
| `script/deploy.mjs` | `plan`, `initcode`, `ctor-args`, `verify-onchain` (read-only) |
| `script/rehearse.mjs` | `fork`, `sepolia`, `steps`. Each run reports exactly one status: `passed`, `failed`, `skipped`, `error`, `receipts-unverified` or `verified` |
| `script/receipts.mjs` | Verifies the creation transactions and purchase, score, settlement and rollover events against the supplied receipts |
| `script/check.mjs` | Tests the schema, guards and encoding. It always checks offline that the committed artifacts, the standard-JSON input and the manifest were built from the current sources, settings and rules hash. When the pinned solc can be found (`$SOLC`, `.cache/solc`, `~/.svm`, `PATH`) or downloaded with its sha256 pin, it also compares them byte for byte with a fresh build and with `forge build`. If no compiler is available, it prints `NOT RUN fresh-compile comparison` rather than claiming a pass. Before any deployment, operators must run it with `SOLC=/path/to/solc-0.8.26` |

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
- `requires.sepoliaRehearsal` and a working `SEPOLIA_RPC_URL` for a fresh read-only recheck, plus `deployments/evidence/sepolia-rehearsal.json` with every transaction filled in and `status: verified`.

Evidence that is also absent:
- Sepolia receipts for every rehearsal step.
- A passing mainnet fork run. The local run at block 26,511,406 failed with `InvalidRoles()` during RunArcade construction in `test/arcade/RunArcade.t.sol`. Read-only `eth_getCode` at the pinned block found 23 bytes of code at each of the admission and replay fixture addresses. RunArcade requires code-free signer addresses. The fork fixture needs code-free test signers before this test can exercise purchases, score submission or payout.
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

1. Fill in the config for chain 11155111 with real values and commit it. Deploy and make the first purchases in the same Sunday week, before the entry cutoff. Never put a key in the config.
2. `RPC_URL=… node script/deploy.mjs plan --chain 11155111`: rebuilds and compares the artifacts, then prints the commands to sign:
   - Use the generated `cast send --create` command with the initcode and RPC options exactly as printed. Set `$DEPLOYER_WALLET_FLAGS` to `--ledger`, `--trezor` or `--account <keystore>`. Never use `--private-key`.
   - `forge verify-contract … --compiler-version v0.8.26+commit.8a97fa7a --optimizer-runs 200 --evm-version cancun`
   - After verifying RunVerifier, RunArcade comes next, with `initcode RunArcade --verifier $VERIFIER`, then `verify-contract --constructor-args "$(… ctor-args …)"`.
3. `RPC_URL=… node script/deploy.mjs verify-onchain --chain 11155111 --verifier … --arcade …`: a read-only check. It requires the RunVerifier runtime to match exactly, compares the RunArcade runtime outside compiler-declared immutable slots, and reads back its verifier, token, roles, rules hash and token unit. Sepolia receipt verification also checks the genesis epoch against the deployment block timestamp.
4. Run the Sepolia rehearsal from real wallets. `node script/rehearse.mjs steps` prints commands for operator review and execution in Bash. Set `RPC_URL`, `ARCADE` and `TOKEN` from the Sepolia configuration and deployment receipts. Use `PLAYER_WALLET_FLAGS` and `RELAYER_WALLET_FLAGS` for those operators’ hardware wallets or encrypted keystores. Use one funded player for these steps. Have the admission service provide each `ADMISSION_*` tuple in RunVerifier field order and its matching `ADMISSION_SIG_*` signature. Supply the `SCORE` tuple in RunVerifier field order, with `SCORE_SIG` and `REPLAY_SIG` from the two independent score operators.
   1. `deployRunVerifier`, then `deployRunArcade`
   2. `approveSkin`, then `purchaseSkin` (action 2, SKU 1–20, 5 units)
   3. `approveRoyal`, then `purchaseRoyal` (action 3, SKU 21, 10 units)
   4. `approveEntry`, then `purchaseEntry` (action 1, purchased skin, 1 unit, before entry cutoff)
   5. `submitScore` for that entry before the winner week closes
   6. `settleWinnerWeek` after the close, paying the 8-unit pot
   7. `approveRolloverEntry` and `purchaseRolloverEntry` before the next week's entry cutoff. Use a fresh admission for the same player and purchased skin. Leave the entry unscored.
   8. `settleEmptyWeekRollover` after the second week's close. This should roll the funded half-unit pot into the following week.

   Enter both contract addresses and the transaction hashes in `deployments/evidence/sepolia-rehearsal.json`. Run `RPC_URL=… node script/rehearse.mjs sepolia --write` after the receipts finalize. The script checks the RPC chain, fresh build, runtimes, creation calldata, receipt status and order, exact approvals, expected purchase and score events, the winner payout transfer, Royal expiry and funded rollover. It saves the actual receipts and marks the evidence verified on success. Incomplete transaction evidence reports `skipped`. A missing RPC with complete hashes reports `receipts-unverified`.
5. Mainnet fork: `IMD_FORK_RPC=… node script/rehearse.mjs fork` runs `RunArcadeForkTest`, which does purchases, a score and settlement against pinned IMD state. Without `IMD_FORK_RPC` it reports `skipped`, which is not a pass. A fork result never stands in for a Sepolia or mainnet result.
6. Resolve the fork failure and record security, infrastructure, legal and IP approvals. Operators must confirm independent signer custody and review those approvals through their issuing parties. Config validation checks for distinct recorded operators and approval references. Fill in `chain-1.json` after that review, then repeat steps 2–3 with `--chain 1`, setting `SEPOLIA_RPC_URL` for the rehearsal recheck and `RPC_URL` for Ethereum mainnet. Paid play stays disabled pending this evidence.

## Checks

`node script/check.mjs` must exit 0. If the pinned solc is missing it downloads it into `.cache/solc/`, checks its sha256, and uses it. You can point it at your own copy with `SOLC=/path`.

Explorer API access or access to an explorer’s Standard JSON submission is required. The exact submission input is `deployments/compiled/standard-json-input.json`. Keep any explorer credential in the operator environment.

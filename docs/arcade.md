# RunArcade: purchase, inventory and weekly jackpot ledger

`src/RunArcade.sol` (+ `src/arcade/IArcadeToken.sol`) is the second deployable contract beside
`RunVerifier`. Its tests are in `test/arcade/RunArcade.t.sol`. This source is not deployment
authorization: paid play remains unavailable until independent security, service-operation, and legal
eligibility gates are approved.

## IMD and the sink

On Ethereum mainnet (chain ID 1), the constructor requires IMD at
`0xD34a99Bc0f67aE1bbd63C660e6d0b0dd03E263B7`; the token address is immutable. On Sepolia (chain ID
11155111), pass the deployed testing ERC-20. It must represent exact quarter-unit shares and transfer
the complete requested amount.

Every purchase transfers 25% directly to the irrecoverable sink
`0x000000000000000000000000000000000000dEaD`. Tokens transferred there leave circulation permanently
while IMD `totalSupply()` remains unchanged. This is a transfer, never an unsupported IMD burn call.

## Public interface and deployment assumptions

Constants: `SINK`, `DEV` (`0x83027AD9d0D5374335086c539dADD1db983441B0`), `ACTION_ENTRY=1`,
`ACTION_SKIN=2`, `ACTION_ROYAL=3`, `SKU_CLASSIC=0`, `SKU_PERMANENT_LAST=20`, `SKU_ROYAL=21`,
`EPOCH_ANCHOR=331200`, `WEEK=604800`, and `ENTRY_CUTOFF_OFFSET=WEEK-1800`.

The constructor ABI is:

```solidity
constructor(
    RunVerifier verifier,
    address admissionAuthority,
    address scoreAuthority,
    address replayVerifier,
    IArcadeToken token
)
```

This five-argument ABI is deployment-critical. `verifier` must already be deployed; its `RULES_HASH()` is
read once into the immutable `RULES_HASH`. `admissionAuthority`, `scoreAuthority`, and `replayVerifier`
must be non-zero EOAs, pairwise distinct, and not `SINK` or `DEV`; contract-wallet signatures are unsupported
because `RunVerifier` uses `ecrecover`. Indexers, wallets, and deploy tooling must read the constructor
arguments and immutables from the deployed ledger, rather than replacing a token, signer, or rules hash
from configuration.

- `purchase(RunVerifier.Admission a, bytes signature) returns (uint256 entryId)` requires `msg.sender == a.wallet`,
  the current epoch, a single-use nonce, a valid `ADMISSION_AUTHORITY` signature, and
  `a.rulesHash == RULES_HASH`. Entries and Royal close Sunday 19:30 UTC; skins remain available to week
  close. Entries cost 1 IMD unit, skins 5, and Royal 10. There are 20 permanent non-transferable skins;
  Royal is one non-stackable weekly revive whose state is snapshotted into each entry.
- Each purchase keeps 50% in the current weekly pot, transfers 25% to `SINK`, and transfers 25% to `DEV`.
  The ledger validates payer, ledger, sink, developer, and total-supply deltas. Any false return, unexpected
  balance/supply change, or revert rolls back admission consumption and inventory too.
- `submitScore(RunVerifier.Score s, bytes scoreAuthoritySig, bytes replaySig)` is relayable by anyone.
  `sessionId`, wallet, epoch, Royal flag, seed commitment, and rules hash must match the stored entry.
  It needs distinct `SCORE_AUTHORITY` and `REPLAY_VERIFIER` signatures, strictly precedes week close, and
  accepts one score per entry. Highest score wins; ties select the lower entry ID.
- `MAX_SCORE_METERS` is 129,600. Its reproducible v2 ceiling is
  `432000 ticks × 18000 mm/s ÷ 60 ticks/s ÷ 1000 mm/m`, mirroring `MAX_RUN_TICKS` in
  `game/replay-codec.mjs` and `MAX_SPEED_MM_S`/`TICK_RATE` in `game/engine.mjs`. Scores above it revert.
- `settle()` is permissionless and O(1): after the oldest unsettled week closes, it sends its entire pot
  directly to the recorded winner. With no verified score, it rolls the whole pot to the next week. There
  is no discretionary veto, pull-payment redesign, or tie change. Settlement also checks total supply.
- `absorbDonations()` is permissionless and credits any balance above `liabilities` to the current week.

Views include `RULES_HASH`, all three authorities, the score-ceiling derivation constants, `entryOf`,
`weekOf`, inventory, epoch, and liability fields. There is no owner, upgrade, withdrawal, winner selection,
free-skin/free-life grant, or payout-veto surface.

The legacy `Distributed(epoch, jackpot, burned, developer)` event ABI field named `burned` means the amount
transferred to `SINK`; its name is retained for indexer compatibility. Consumers should use sink terminology
and track only `RunArcade` events. The transfer removes circulating supply while token `totalSupply()` does
not change.

## Signing domains and remaining risk

`RunVerifier` EIP-712 digests and its `seedCommitment` / `deriveSeed` helpers bind the immediate caller as
the verifying contract. Off-chain code must calculate helper values and signatures for the deployed
`RunArcade` address, rather than calling a helper from another address and reusing its result. This gives
separate ledgers separate domains. The caller-dependent seed helpers do not themselves attest an opening;
the verifier must still enforce commitment opening, `entryBlock + 2`, and finalized canonical-chain evidence.

F-09 is fixed by `SCORE_AUTHORITY`, immutable and distinct from the admission and replay roles. F-01 remains
an operational collusion risk: the two independent score signers can jointly attest a false score below the
129,600 m ceiling. The ceiling limits magnitude but cannot prove a replay. Independent replay verification,
protected signer operations, published evidence, and monitoring remain required. The contract deliberately
has no administrator challenge, payout veto, or winner override.

## Security regression coverage

The offline suite covers F-00/F-04 role and signature-domain separation; F-05/F-06/F-07/F-11 exact pinned
token, sink, supply, and balance deltas; cutoff/expiry and score-close boundaries; no-admin selector checks;
reentrancy; deterministic lower-entry-ID ties; and F-12/F-15 stateful liability conservation through
purchases, donations, rollovers, and settlement. It rejects a score above the runtime-derived ceiling and a
minting settlement transfer. The signer-collusion risk described above is the remaining open contract risk.

## Checks

Run `node test/arcade/check.mjs`. It runs the offline `RunArcadeTest` suite and then explicitly reports
`FORK: NOT RUN` if `IMD_FORK_RPC` is absent; that is not a fork success. `RunArcadeForkTest` itself fails,
rather than skips, when the variable is absent. With an approved Ethereum RPC serving block 26,511,406:

```sh
IMD_FORK_RPC=https://your-approved-rpc.example forge test --match-contract '^RunArcadeForkTest$' -vv
```

The fork test verifies pinned IMD runtime and supply, funds a buyer from a historical holder, buys a
permanent skin, Royal, and an entry, submits both score signatures, and settles the full pot while recording
ledger, sink, developer, winner, and total-supply balances.

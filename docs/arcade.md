# RunArcade: purchase, inventory and weekly jackpot ledger

`src/RunArcade.sol` (+ `src/arcade/IArcadeToken.sol`) is the second deployable contract beside `RunVerifier`.
Its tests are in `test/arcade/RunArcade.t.sol`.

## IMD and the sink

On Ethereum mainnet (chain ID 1), the constructor requires IMD at
`0xD34a99Bc0f67aE1bbd63C660e6d0b0dd03E263B7`. The token address is immutable. On Sepolia
(chain ID 11155111), pass the address of the deployed ERC-20 used for testing.
Use a token that can represent exact quarter-unit shares and transfers the full requested amounts.

Every purchase transfers 25% directly to the irrecoverable sink
`0x000000000000000000000000000000000000dEaD`. Tokens sent to the sink leave circulation
permanently while the token's `totalSupply()` stays unchanged. The ledger uses ERC-20 transfers supported by mainnet IMD.

## Public interface

Constants: `SINK` (0x000000000000000000000000000000000000dEaD), `DEV` (0x83027AD9d0D5374335086c539dADD1db983441B0), `ACTION_ENTRY=1`, `ACTION_SKIN=2`, `ACTION_ROYAL=3`,
`SKU_CLASSIC=0`, `SKU_PERMANENT_LAST=20`, `SKU_ROYAL=21`, `EPOCH_ANCHOR=331200`, `WEEK=604800`, `ENTRY_CUTOFF_OFFSET=WEEK-1800`.
Immutables: `IMD`, `VERIFIER`, `ADMISSION_AUTHORITY`, `REPLAY_VERIFIER` (non-zero, distinct, neither equal to DEV), `UNIT=10**decimals`, `GENESIS_EPOCH`.

- `constructor(RunVerifier verifier, address admissionAuthority, address replayVerifier, IArcadeToken token)`
- `purchase(RunVerifier.Admission a, bytes sig) returns (uint256 entryId)`: msg.sender must be `a.wallet`; `a.epoch` must be the current epoch;
  entries and Royal close at `entryCutoff` (Sunday 19:30 UTC), while skins can be bought until the week ends. The nonce is single-use per wallet.
  Each call needs an exact approval of `priceOf(action)` = 1/5/10 × UNIT. Action 1: sku 0 or an owned skin, a monotonic entryId,
  and the Royal state snapshotted. Action 2: sku 1..20, once per wallet; ownership is non-transferable. Action 3: sku 21, once per week, no stacking.
- Split: p/2 stays in the current week's pot, p/4 goes to `SINK` and p/4 goes to `DEV`. All three movements
  happen in the purchase transaction. RunArcade checks the payer debit on collection and the exact net balance
  changes for the ledger, sink and developer wallet. Total supply must match its starting value after each
  transfer. A false return, reverted transfer, unexpected balance change or supply change reverts the whole
  purchase, including the admission and any inventory changes.
- `submitScore(RunVerifier.Score s, bytes authoritySig, bytes replaySig)`: anyone can relay it. `sessionId = bytes32(entryId)`, and
  wallet/epoch/royal/seedCommitment/rulesHash must equal the recorded entry. Each entry is scored once. Signature expiry is inclusive
  (in RunVerifier), but the block timestamp must be strictly before the epoch ends. Highest meters wins, and a tie goes to the lower entryId.
- `settle() returns (uint256 epoch)`: permissionless, O(1), settles `nextUnsettledEpoch` once that week has ended. It pays the entire pot to the winner's wallet,
  or with no verified score rolls the full pot into epoch+1. Missed weeks are caught up one O(1) call per week, so no funds are lost.
- `absorbDonations()`: permissionless; any IMD balance above `liabilities` is credited to the current week's pot.
- Views: `epochOf`, `currentEpoch`, `epochStart`, `epochEnd`, `entryCutoff`, `priceOf`, `ownsSkin`, `royalActive`, `entryOf`, `weekOf`,
  `nonceUsed`, `skinMask`, `royalEpochPlusOne`, `lastEntryId`, `nextUnsettledEpoch`, `liabilities`.
- Events include `DonationAbsorbed(epoch, amount)`. The `burned` field of
  `Distributed(epoch, jackpot, burned, developer)` reports the amount transferred to the sink. The field
  name is retained for indexer compatibility.
- There is no owner, upgrade, withdrawal, winner selection or payout veto.

## Checks

Run the offline unit and fuzz tests with `forge test --offline`. The mainnet fork test is skipped unless
`IMD_FORK_RPC` is set. Use an Ethereum RPC that serves historical state at block 26,511,406.

```sh
IMD_FORK_RPC=https://eth.drpc.org forge test --match-contract RunArcadeForkTest -vv
```

The fork test verifies the pinned IMD runtime, impersonates an existing holder to fund the buyer,
and buys a permanent skin, Royal, and an entry. It submits a score signed by both configured test
roles, advances the local fork to the weekly boundary, and settles the jackpot. The verbose output
records the four relevant balances and total supply across these calls.

# PEPE RUN operational release gate

This is a handoff ledger, not an approval. Free practice may be published; paid
play remains disabled until every required row in `readiness.json` has current,
independently verifiable evidence. A checkbox, a passing local test, or an owner
statement is not evidence. Replace `null` only with a real document hash,
transaction, public address, or authenticated service record and record who
verified it. Never put secrets in this repository.

## Immutable product rules

Prices are 1 IMD/game, 5 IMD/permanent skin, and 10 IMD/Royal. Every purchase is
50% weekly jackpot, 25% direct transfer to
`0x000000000000000000000000000000000000dEaD`, and 25% to
`0x83027AD9d0D5374335086c539dADD1db983441B0`. The sink removes circulating
tokens; **totalSupply remains unchanged**. Sunday weeks, full-pot highest verified
score, lower entry ID tie-break, rollover, 20 permanent skins, and one weekly
Royal extra life are immutable. Royal expires at the weekly close and is a real
ranking advantage. There is no NFT, new token, admin payout veto, withdrawal, or
discretionary winner selection. Non-IMD funds and bridged-token trust are not
covered by these guarantees and must be disclosed before any swap is enabled.

## Required release evidence

The release owner must verify the following, with separate named operators and
actual public addresses where applicable: domain/DNS/TLS and hosting control;
two independent finalized RPC providers and disagreement policy; admission,
score/replay/witness and settlement signer custody; encrypted storage/KMS and
backup restore; eligibility provider and operator/markets; age, location and
sanctions rules; terms/privacy hashes; IP and asset licences; security,
infrastructure and legal approvals; deployed bytecode/config and a successful
Sepolia rehearsal plus Ethereum fork transaction evidence. The same person or
key may not operate two independent signer/verifier roles. All entries belong in
`readiness.json`; absent data must stay `null`/`unapproved`.

Paid release requires: distinct role identities, two agreeing finalized RPCs,
fresh approvals, successful restore drill, witness and verifier health, funded
permissionless keeper, complete Sepolia/fork evidence, and a legal reviewer’s
record. Any expiry, disagreement, missing receipt, reorg quarantine, signer
loss, or eligibility outage fails closed. The owner cannot override this gate.

## Reuse and cost ledger

| Asset/job | disposition | evidence/cost |
|---|---|---|
| backgrounds pack | reused, four completed packs/site source set | `media/backgrounds/README.md`, `media/backgrounds/manifest.json`; no new charge recorded |
| music pack | reused, four completed packs/site source set | `media/music/README.md`, `media/music/manifest.json`; no new charge recorded |
| sfx pack | reused, four completed packs/site source set | `media/sfx/README.md`, `media/sfx/manifest.json`; no new charge recorded |
| logo/site source | reused, four completed packs/site source set | `media/logo/PROVENANCE.md`, `web/README.md`; no new charge recorded |
| blocked character/obstacle packs | recovered from existing source and regenerated locally | `media/characters/README.md`, `media/obstacles/README.md`; no duplicate job authorized |

The ledger records no purchased deployment or media job by this target. The
release owner must reconcile previous job IDs, invoices and licences before
publication; unknown cost or provenance is a blocker, not an estimate.

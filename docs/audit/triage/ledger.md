# Integrated audit triage ledger

Status means this repository's checks cover the stated boundary; it is not a
production certification. `open` items block paid release. Contract identifiers
are F-00..F-15, backend F1..F16, and game/web F-01..F-15 plus E-02..E-07.

| IDs | disposition | evidence / residual |
|---|---|---|
| contract F-00..F-15 | fixed/tested at contract and deployment boundaries | `docs/arcade.md`, `script/check.mjs`, `test/arcade/check.mjs`; live deployment, Sepolia and fork evidence open |
| backend F1..F16 | fixed/tested across protocol, admission, store and runtime boundaries | component checks and their `AUDIT.md` files; independent production operators, custody, capacity and recovery evidence open |
| game/web F-01..F-15 | fixed/tested in engine, renderer, API, wallet, swap and integration checks | `game/check.mjs`, `web/tests/*/check.mjs`, `test/integration/check.mjs`; browser device run, hosting and legal/IP evidence open |
| E-02..E-07 | fixed/tested where replay, collision, animation, audio, mobile and paid gating are implemented | component checks and integration check; human/browser/fork evidence remains open |
| collusion / bot-winning | residual | independent replay proves consistency, not human play; bots, leaked course data and colluding operators remain economic risks |
| withholding / cutoff losses | residual | durable witness and cutoff rules bound evidence; censorship, RPC outage and proposer withholding need live monitoring and incident evidence |
| immutable payout legal limits | residual | contract has no discretionary veto or withdrawal; jurisdiction, age, sanctions, terms/privacy and consumer-law approval are absent |

The ledger does not mark a finding fixed merely because a test passes. Reviewers
must attach evidence references and hashes in `readiness.json`. Direct sink
payout and lower-entry-ID ties are preserved; no alternate winner path is
permitted.

import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';

const root = process.cwd();
const read = (p) => JSON.parse(fs.readFileSync(path.join(root, p), 'utf8'));
const readiness = read('docs/operations/readiness.json');
assert.equal(readiness.paidRelease.enabled, false);
assert.equal(readiness.paidRelease.status, 'blocked');
assert.equal(readiness.chain.chainId, 1);
assert.equal(readiness.chain.sepoliaRequired, true);
for (const [name, role] of Object.entries(readiness.roles)) {
  assert.equal(role.approved, false, `${name} cannot be approved without evidence`);
  assert.equal(role.address, null, `${name} address must not be fabricated`);
}
for (const [name, approval] of Object.entries(readiness.approvals)) {
  assert.notEqual(approval.status, 'approved', `${name} cannot approve paid release`);
}
const links = [
  'docs/operations/release-gate.md', 'docs/operations/runbook.md',
  'docs/audit/triage/ledger.md', 'docs/audit/triage/index.json'
];
for (const p of links) assert.ok(fs.statSync(path.join(root, p)).isFile(), p);
const ledger = fs.readFileSync(path.join(root, 'docs/audit/triage/ledger.md'), 'utf8');
for (const id of ['F-00..F-15', 'F1..F16', 'F-01..F-15', 'E-02..E-07', 'collusion', 'bot-winning', 'withholding', 'cutoff losses', 'immutable payout legal limits']) assert.ok(ledger.includes(id), id);
const gate = fs.readFileSync(path.join(root, 'docs/operations/release-gate.md'), 'utf8');
for (const term of ['totalSupply remains unchanged', '0x000000000000000000000000000000000000dEaD', '0x83027AD9d0D5374335086c539dADD1db983441B0', 'Royal', 'non-imd', 'bridged-token']) assert.ok(gate.toLowerCase().includes(term.toLowerCase()), term);
console.log('PASS operations release gate: blocked until real evidence; links and audit coverage verified');

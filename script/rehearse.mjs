#!/usr/bin/env node
// Rehearsals. Every run reports one explicit status: passed | failed | skipped | error |
// verified | receipts-unverified. Nothing is broadcast. A fork result is never a live result.
//
//   node script/rehearse.mjs fork      mainnet-fork purchase/score/settle test (needs IMD_FORK_RPC)
//   node script/rehearse.mjs sepolia   checks operator-supplied Sepolia receipts (needs RPC_URL)
//   node script/rehearse.mjs steps     prints the ordered Sepolia rehearsal the operators run
import { readFileSync, writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { rel, findSolc } from './lib.mjs';
import { validateEvidence, REHEARSAL_STEPS } from './config.mjs';
import { gates } from './deploy.mjs';

const report = (o) => { console.log(JSON.stringify({ liveNetworkClaim: false, broadcast: false, ...o }, null, 2)); };

export const STEP_GUIDE = {
  deployRunVerifier: 'deployer wallet: node script/deploy.mjs plan --chain 11155111, step 1',
  deployRunArcade: 'deployer wallet: step 2 (constructor rejects shared/invalid roles and code-less tokens)',
  approveEntry: 'player wallet: cast send $TOKEN "approve(address,uint256)" $ARCADE $(cast call $ARCADE "priceOf(uint8)(uint256)" 1)',
  purchaseEntry: 'player wallet: purchase(admission, sig) with an admission signed by the admission service (action 1)',
  approveSkin: 'player wallet: exact approval of priceOf(2)',
  purchaseSkin: 'player wallet: purchase(...) action 2, sku 1..20',
  approveRoyal: 'player wallet: exact approval of priceOf(3)',
  purchaseRoyal: 'player wallet: purchase(...) action 3, sku 21',
  submitScore: 'any wallet: submitScore(...) with score + replay signatures from the two independent operators',
  settleWinnerWeek: 'any wallet after the week closes: settle() pays 100% of the pot to the best verified entry',
  settleEmptyWeekRollover: 'any wallet: settle() of a week with no verified score rolls the pot to the next week',
};

function fork() {
  if (!process.env.IMD_FORK_RPC) return report({ mode: 'mainnet-fork', status: 'skipped', reason: 'IMD_FORK_RPC not set; this is not a pass' }), 0;
  const solc = findSolc();
  if (!solc) return report({ mode: 'mainnet-fork', status: 'error', reason: 'pinned solc unavailable' }), 1;
  const r = spawnSync('forge', ['test', '--use', solc.path, '--match-contract', '^RunArcadeForkTest$', '-vv'], { cwd: rel('.'), encoding: 'utf8', env: process.env });
  const out = `${r.stdout ?? ''}${r.stderr ?? ''}`;
  const skipped = /\bskipped\b/i.test(out) && !/0 skipped/.test(out);
  const status = r.error ? 'error' : r.status === 0 && !skipped ? 'passed' : 'failed';
  report({ mode: 'mainnet-fork', status, note: 'fork state only: not evidence of Sepolia or mainnet deployment', tail: out.slice(-1500) });
  return status === 'passed' ? 0 : 1;
}

function sepolia() {
  const path = rel('deployments/evidence/sepolia-rehearsal.json');
  const ev = JSON.parse(readFileSync(path, 'utf8'));
  const e = validateEvidence(ev);
  const { blockers } = gates(11155111, { rebuild: false });
  if (e.errors.length) return report({ mode: 'sepolia', status: 'error', errors: e.errors }), 1;
  if (!e.complete) return report({ mode: 'sepolia', status: 'skipped', reason: 'no receipts supplied', missingEvidence: e.missing, configBlockers: blockers }), 0;
  if (!process.env.RPC_URL) return report({ mode: 'sepolia', status: 'receipts-unverified', reason: 'RPC_URL not set' }), 0;
  const results = {};
  for (const s of REHEARSAL_STEPS) {
    const r = spawnSync('cast', ['receipt', ev.transactions[s], '--json', '--rpc-url', process.env.RPC_URL], { encoding: 'utf8' });
    if (r.status !== 0) return report({ mode: 'sepolia', status: 'error', step: s, error: r.stderr.trim() }), 1;
    const rc = JSON.parse(r.stdout);
    const ok = rc.status === '0x1' || rc.status === 1;
    const target = (rc.contractAddress || rc.to || '').toLowerCase();
    const expected = s === 'deployRunVerifier' ? ev.contracts.RunVerifier : s.startsWith('approve') ? null : ev.contracts.RunArcade;
    results[s] = { tx: ev.transactions[s], block: rc.blockNumber, success: ok, targetMatches: expected ? target === String(expected).toLowerCase() : null };
    if (!ok || results[s].targetMatches === false) return report({ mode: 'sepolia', status: 'failed', results }), 1;
  }
  if (process.argv.includes('--write')) writeFileSync(path, JSON.stringify({ ...ev, status: 'verified', receipts: results }, null, 2) + '\n');
  report({ mode: 'sepolia', status: 'verified', results, liveNetworkClaim: 'sepolia only' });
  return 0;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const mode = process.argv[2];
  try {
    if (mode === 'fork') process.exit(fork());
    else if (mode === 'sepolia') process.exit(sepolia());
    else if (mode === 'steps') { for (const s of REHEARSAL_STEPS) console.log(`${s}: ${STEP_GUIDE[s]}`); }
    else { console.error('usage: rehearse.mjs fork|sepolia|steps'); process.exit(2); }
  } catch (err) { report({ mode, status: 'error', error: err.message }); process.exit(1); }
}

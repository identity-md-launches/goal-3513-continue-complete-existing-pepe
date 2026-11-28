// Validates report.json/report.md and re-runs the offline proofs. Exit status does not change the verdict.
import { readFileSync, existsSync } from 'node:fs';
import { run, sha } from '../../../test/audit-system/proofs.mjs';
const here = p => new URL(p, import.meta.url);
const errs = [];
const r = JSON.parse(readFileSync(here('report.json'), 'utf8'));
for (const k of ['verdict','reviewer','pinnedSources','attacks','findings','gateMatrix','missingInputs']) if (!r[k]) errs.push('missing ' + k);
if (r.verdict === 'ELIGIBLE' || /CERTIF/i.test(r.verdict)) errs.push('verdict must not certify');
for (const g of ['Sepolia','legal','devices']) if (!JSON.stringify(r.gateMatrix).includes(g)) errs.push('gate missing ' + g);
if (!existsSync(here('report.md'))) errs.push('report.md missing');
for (const [p, h] of Object.entries(r.pinnedSources)) { let cur; try { cur = sha(p); } catch { cur = 'absent'; }
  if (cur !== h) console.log(`DRIFT ${p}: pinned ${h.slice(0,12)} now ${cur.slice(0,12)} (re-audit needed)`); }
const pr = run(); for (const x of pr) { console.log(`${x.pass ? 'ok  ' : 'FAIL'} ${x.id}`); if (!x.pass) errs.push(x.id); }
console.log(`verdict: ${r.verdict}`); if (errs.length) { console.error(errs.join('\n')); process.exit(1); } console.log('check ok');

#!/usr/bin/env node
// Compiles both contracts with the pinned solc and writes reproducible deployment artifacts.
//   node script/build.mjs           write deployments/compiled/*
//   node script/build.mjs --check   rebuild in memory and fail if committed artifacts differ
import { mkdirSync, writeFileSync, readFileSync, existsSync } from 'node:fs';
import { rel, findSolc, buildArtifacts, assertSettingsMatchFoundry, currentRulesHash, sourceRulesHash, SOURCES, fileSha256, SOLC } from './lib.mjs';

export const OUTPUTS = ['deployments/compiled/RunVerifier.json', 'deployments/compiled/RunArcade.json', 'deployments/compiled/standard-json-input.json', 'deployments/manifest.json'];

export function generate(solc) {
  assertSettingsMatchFoundry();
  const rules = currentRulesHash();
  const src = sourceRulesHash();
  if (rules.rulesHash !== src) throw new Error(`rules hash from engine sources ${rules.rulesHash} != RunVerifier.RULES_HASH ${src}`);
  if (rules.rulesHash !== rules.manifestRulesHash) throw new Error('game/rules-manifest.json rulesHash is stale');
  const { artifacts, standardJsonInput } = buildArtifacts(solc);
  const manifest = {
    schema: 'peperun.deployment-manifest/1',
    deployOrder: ['RunVerifier', 'RunArcade'],
    compiler: { solc: SOLC.longVersion, solcBinarySha256: SOLC.linuxAmd64.sha256, foundryToml: 'unchanged; settings mirrored and cross-checked' },
    rules: { rulesVersion: rules.rulesVersion, rulesHash: rules.rulesHash, engineSha256: rules.engineSha256, dependencies: rules.dependencies, derivedFrom: 'backend/protocol/hashing.mjs rulesHash() over game/engine.mjs and game/rules-manifest.json dependency bytes' },
    sources: Object.fromEntries(SOURCES.map((s) => [s, fileSha256(s)])),
    contracts: Object.fromEntries(Object.entries(artifacts).map(([n, a]) => [n, { creationBytecodeKeccak256: a.creationBytecodeKeccak256, runtimeBytecodeKeccak256: a.runtimeBytecodeKeccak256, creationBytes: (a.creationBytecode.length - 2) / 2, runtimeBytes: (a.runtimeBytecode.length - 2) / 2, constructor: a.constructor.inputs }])),
  };
  const files = {
    'deployments/compiled/RunVerifier.json': artifacts.RunVerifier,
    'deployments/compiled/RunArcade.json': artifacts.RunArcade,
    'deployments/compiled/standard-json-input.json': standardJsonInput,
    'deployments/manifest.json': manifest,
  };
  for (const [n, a] of Object.entries(artifacts)) if ((a.runtimeBytecode.length - 2) / 2 > 24576) throw new Error(`${n} runtime exceeds EIP-170 limit`);
  return Object.fromEntries(Object.entries(files).map(([k, v]) => [k, JSON.stringify(v, null, 2) + '\n']));
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const solc = findSolc();
  if (!solc) { console.error(`solc ${SOLC.longVersion} unavailable (set SOLC=/path/to/solc)`); process.exit(2); }
  const files = generate(solc);
  if (process.argv.includes('--check')) {
    let bad = 0;
    for (const [p, c] of Object.entries(files)) if (!existsSync(rel(p)) || readFileSync(rel(p), 'utf8') !== c) { console.error(`STALE: ${p}`); bad++; }
    process.exit(bad ? 1 : 0);
  }
  mkdirSync(rel('deployments/compiled'), { recursive: true });
  for (const [p, c] of Object.entries(files)) { writeFileSync(rel(p), c); console.log(`wrote ${p}`); }
}

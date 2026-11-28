// Shared, dependency-free deployment preparation helpers for PEPE RUN.
// Nothing here holds keys, signs, or broadcasts. Operators sign with their own wallets.
import { readFileSync, existsSync, mkdirSync, writeFileSync, chmodSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { keccak256, keccakText, sha256Hex, rulesHash as computeRulesHash } from '../backend/protocol/hashing.mjs';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const rel = (p) => path.join(ROOT, p);

// Pinned compiler, identical to foundry.toml (root config is read, never modified).
export const SOLC = Object.freeze({
  version: '0.8.26',
  longVersion: '0.8.26+commit.8a97fa7a',
  linuxAmd64: {
    url: 'https://binaries.soliditylang.org/linux-amd64/solc-linux-amd64-v0.8.26+commit.8a97fa7a',
    sha256: '0xd5f23436f443edb85d8e76906d12f0a86ce0490e7663a9e608efeb7a93f149ef',
  },
});
export const SOURCES = Object.freeze(['src/RunVerifier.sol', 'src/RunArcade.sol', 'src/arcade/IArcadeToken.sol']);
export const SETTINGS = Object.freeze({
  optimizer: { enabled: true, runs: 200 },
  evmVersion: 'cancun',
  metadata: { bytecodeHash: 'none', appendCBOR: false },
  outputSelection: { '*': { '*': ['abi', 'evm.bytecode.object', 'evm.deployedBytecode.object', 'evm.deployedBytecode.immutableReferences', 'evm.methodIdentifiers'] } },
});

export const CHAINS = Object.freeze({ 1: 'mainnet', 11155111: 'sepolia' });
export const MAINNET_IMD = '0xD34a99Bc0f67aE1bbd63C660e6d0b0dd03E263B7';
export const SINK = '0x000000000000000000000000000000000000dEaD';
export const DEV = '0x83027AD9d0D5374335086c539dADD1db983441B0';
export const PRICES_IMD = Object.freeze({ entry: 1, skin: 5, royal: 10 });

// ------------------------------------------------------------------ foundry.toml cross-check
export function foundrySettings() {
  const t = readFileSync(rel('foundry.toml'), 'utf8');
  const get = (k) => (t.match(new RegExp(`^${k}\\s*=\\s*"?([^"\\n]+)"?`, 'm')) || [])[1]?.trim();
  return { solc: get('solc'), optimizer: get('optimizer'), optimizer_runs: get('optimizer_runs'), evm_version: get('evm_version'), bytecode_hash: get('bytecode_hash'), cbor_metadata: get('cbor_metadata') };
}
export function assertSettingsMatchFoundry() {
  const f = foundrySettings();
  const want = { solc: SOLC.version, optimizer: 'true', optimizer_runs: '200', evm_version: 'cancun', bytecode_hash: 'none', cbor_metadata: 'false' };
  for (const [k, v] of Object.entries(want)) if (f[k] !== v) throw new Error(`foundry.toml ${k}=${f[k]} differs from pinned ${v}`);
}

// ------------------------------------------------------------------ hashing
export const fileSha256 = (p) => sha256Hex(readFileSync(rel(p)));
export const fileKeccak = (p) => keccak256(readFileSync(rel(p)));
export const hexKeccak = (hex) => keccak256(Buffer.from(hex.replace(/^0x/, ''), 'hex'));

/** Rules hash recomputed from the actual engine and dependency bytes on disk. */
export function currentRulesHash() {
  const m = JSON.parse(readFileSync(rel('game/rules-manifest.json'), 'utf8'));
  const dependencies = {};
  for (const p of Object.keys(m.dependencies)) dependencies[p] = fileSha256(p);
  const engineSha256 = fileSha256('game/engine.mjs');
  return { rulesVersion: m.rulesVersion, engineSha256, dependencies, rulesHash: computeRulesHash({ rulesVersion: m.rulesVersion, engineSha256, dependencies }), manifestRulesHash: m.rulesHash };
}
export function sourceRulesHash() {
  const m = readFileSync(rel('src/RunVerifier.sol'), 'utf8').match(/bytes32 public constant RULES_HASH = (0x[0-9a-fA-F]{64});/);
  if (!m) throw new Error('RULES_HASH constant not found in src/RunVerifier.sol');
  return m[1].toLowerCase();
}

// ------------------------------------------------------------------ compiler
function solcSha(p) { return '0x' + createHash('sha256').update(readFileSync(p)).digest('hex'); }
/** Finds the pinned solc: $SOLC, then a cached download, then (opt-in) downloads with sha256 pin. */
export function findSolc({ download = true } = {}) {
  const cached = rel('.cache/solc/solc-0.8.26');
  const home = process.env.HOME || '';
  // Every candidate is accepted only if `--version` reports the exact pinned long version.
  const candidates = [
    process.env.SOLC, cached,
    home && path.join(home, '.svm', SOLC.version, `solc-${SOLC.version}`),
    home && path.join(home, '.foundry', 'svm', SOLC.version, `solc-${SOLC.version}`),
    home && path.join(home, '.solc-select', 'artifacts', `solc-${SOLC.version}`, `solc-${SOLC.version}`),
    ...String(process.env.PATH || '').split(path.delimiter).filter(Boolean).flatMap((d) => [path.join(d, `solc-${SOLC.version}`), path.join(d, 'solc')]),
  ].filter(Boolean);
  for (const c of candidates) {
    if (!existsSync(c)) continue;
    const r = spawnSync(c, ['--version'], { encoding: 'utf8' });
    if (r.status === 0 && r.stdout.includes(SOLC.longVersion)) return { path: c, sha256: solcSha(c) };
  }
  if (!download || process.platform !== 'linux' || process.arch !== 'x64') return null;
  mkdirSync(path.dirname(cached), { recursive: true });
  const r = spawnSync('curl', ['-sSfL', '--connect-timeout', '20', '--max-time', '180', '-o', cached + '.part', SOLC.linuxAmd64.url], { encoding: 'utf8' });
  if (r.status !== 0 || !existsSync(cached + '.part')) return null;
  if (solcSha(cached + '.part') !== SOLC.linuxAmd64.sha256) throw new Error('downloaded solc sha256 mismatch: refusing to use it');
  writeFileSync(cached, readFileSync(cached + '.part'));
  chmodSync(cached, 0o755);
  return { path: cached, sha256: solcSha(cached) };
}

export function compile(solcPath) {
  const sources = {};
  for (const s of SOURCES) sources[s] = { content: readFileSync(rel(s), 'utf8') };
  const input = { language: 'Solidity', sources, settings: SETTINGS };
  const r = spawnSync(solcPath, ['--standard-json', '--base-path', ROOT], { input: JSON.stringify(input), encoding: 'utf8', maxBuffer: 64 << 20 });
  if (r.status !== 0) throw new Error(`solc failed: ${r.stderr}`);
  const out = JSON.parse(r.stdout);
  const errors = (out.errors || []).filter((e) => e.severity === 'error');
  if (errors.length) throw new Error(errors.map((e) => e.formattedMessage).join('\n'));
  return { input, out };
}

const CONSTRUCTOR_DOC = {
  RunVerifier: [],
  RunArcade: [
    { name: 'verifier', type: 'address', source: 'deployments.RunVerifier (deployed first, same chain)' },
    { name: 'admissionAuthority', type: 'address', source: 'roles.admissionAuthority' },
    { name: 'scoreAuthority', type: 'address', source: 'roles.scoreAuthority' },
    { name: 'replayVerifier', type: 'address', source: 'roles.replayVerifier' },
    { name: 'token', type: 'address', source: 'token (chain 1: pinned IMD only)' },
  ],
};

/** Builds the deterministic artifact objects for both contracts. */
export function buildArtifacts(solc) {
  const { input, out } = compile(solc.path);
  const sourceHashes = Object.fromEntries(SOURCES.map((s) => [s, { sha256: fileSha256(s), keccak256: fileKeccak(s) }]));
  const standardJsonInputSha256 = sha256Hex(Buffer.from(JSON.stringify(input)));
  const res = {};
  for (const [name, file] of [['RunVerifier', 'src/RunVerifier.sol'], ['RunArcade', 'src/RunArcade.sol']]) {
    const c = out.contracts[file][name];
    const creation = '0x' + c.evm.bytecode.object;
    const runtime = '0x' + c.evm.deployedBytecode.object;
    const immutableReferences = c.evm.deployedBytecode.immutableReferences || {};
    const ctor = c.abi.find((x) => x.type === 'constructor');
    res[name] = {
      schema: 'peperun.deployment-artifact/1',
      contractName: name,
      sourceFile: file,
      compiler: { solc: SOLC.longVersion, solcBinarySha256: SOLC.linuxAmd64.sha256, settings: { optimizer: SETTINGS.optimizer, evmVersion: SETTINGS.evmVersion, metadata: SETTINGS.metadata, viaIR: false } },
      standardJsonInputSha256,
      sourceHashes,
      constructor: { inputs: (ctor?.inputs || []).map((i) => ({ name: i.name, type: i.type, internalType: i.internalType })), documentation: CONSTRUCTOR_DOC[name], payable: ctor?.stateMutability === 'payable' },
      abi: c.abi,
      methodIdentifiers: c.evm.methodIdentifiers,
      creationBytecode: creation,
      creationBytecodeKeccak256: hexKeccak(creation),
      runtimeBytecode: runtime,
      runtimeBytecodeKeccak256: hexKeccak(runtime),
      immutableReferences,
      note: name === 'RunArcade' ? 'Runtime bytecode on chain differs from runtimeBytecode only at immutableReferences offsets (IMD, VERIFIER, RULES_HASH, roles, UNIT, GENESIS_EPOCH).' : 'No immutables: on-chain runtime must equal runtimeBytecode exactly.',
    };
  }
  return { artifacts: res, standardJsonInput: input };
}

// ------------------------------------------------------------------ ABI encoding
export const isAddress = (v) => typeof v === 'string' && /^0x[0-9a-fA-F]{40}$/.test(v);
export function encodeAddress(a) {
  if (!isAddress(a)) throw new Error(`not an address: ${a}`);
  return a.slice(2).toLowerCase().padStart(64, '0');
}
export function encodeConstructorArgs(addresses) { return '0x' + addresses.map(encodeAddress).join(''); }

/** EIP-55 checksum (keccak of lowercase hex). */
export function toChecksum(a) {
  if (!isAddress(a)) throw new Error(`not an address: ${a}`);
  const lower = a.slice(2).toLowerCase();
  const h = keccakText(lower).slice(2);
  return '0x' + [...lower].map((ch, i) => (parseInt(h[i], 16) >= 8 ? ch.toUpperCase() : ch)).join('');
}
export const isChecksummed = (a) => isAddress(a) && a === toChecksum(a);

/** CREATE address = keccak(rlp([sender, nonce]))[12:]. */
export function createAddress(sender, nonce) {
  const rlpBytes = (b) => (b.length === 1 && b[0] < 0x80 ? b : Buffer.concat([Buffer.from([0x80 + b.length]), b]));
  let n = BigInt(nonce); const nb = [];
  while (n > 0n) { nb.unshift(Number(n & 0xffn)); n >>= 8n; }
  const items = Buffer.concat([rlpBytes(Buffer.from(sender.slice(2), 'hex')), rlpBytes(Buffer.from(nb))]);
  const list = Buffer.concat([Buffer.from([0xc0 + items.length]), items]);
  return toChecksum('0x' + keccak256(list).slice(-40));
}

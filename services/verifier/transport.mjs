// Authenticated peer transport (HTTP/HTTPS + HMAC-SHA256 request AND response authentication).
// Each peer pair shares one 32-byte secret provisioned out of band; peer identity is the configured id the
// secret belongs to, never a header the caller chose. Absent configuration -> null / UNAVAILABLE, never a stub.
import { createHmac, createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import { createServer as createHttpServer } from 'node:http';
import { createServer as createHttpsServer } from 'node:https';
import { canonicalJSON, fail, isHex, unavailable } from './util.mjs';

export const MAX_BODY_BYTES = 65536;
export const MAX_RESPONSE_BYTES = 4 * 1024 * 1024;
export const CLOCK_SKEW_MS = 30000;
const ID = /^[a-z0-9][a-z0-9.-]{0,62}$/;
const bodyHash = b => createHash('sha256').update(b).digest('hex');
const mac = (secret, parts) => createHmac('sha256', Buffer.from(secret.slice(2), 'hex')).update(parts.join('\n')).digest('hex');
const safeEq = (a, b) => typeof a === 'string' && typeof b === 'string' && a.length === b.length && timingSafeEqual(Buffer.from(a), Buffer.from(b));
const checkSecret = s => { if (!isHex(s, 32) || /^0x(.)\1{63}$/.test(s)) fail('CONFIG_INVALID', 'peer secret must be 32 random bytes'); return s.toLowerCase(); };

/** Server side: handler({method,path,headers,body}) -> {status, headers, body}. routes: [{method, path: RegExp, peers: [ids]|'public', run}] */
export function createPeerHandler({ selfId, peers, routes, clock = Date.now }) {
  if (!ID.test(selfId ?? '')) fail('CONFIG_INVALID', 'selfId');
  const secrets = new Map(Object.entries(peers ?? {}).map(([id, s]) => { if (!ID.test(id) || id === selfId) fail('CONFIG_INVALID', 'peer id'); return [id, checkSecret(s)]; }));
  const seen = new Map(); // nonce -> expiry, bounded by the clock skew window
  const reply = (status, value, peer, nonce) => {
    const body = JSON.stringify(value), ts = String(clock()), headers = { 'content-type': 'application/json', 'x-peer-id': selfId, 'x-peer-ts': ts };
    if (peer) headers['x-peer-sig'] = mac(secrets.get(peer), ['response', String(status), ts, nonce, bodyHash(body)]);
    return { status, headers, body };
  };
  return async function handle({ method, path, headers = {}, body = '' }) {
    const route = routes.find(r => r.method === method && r.path.test(path.split('?')[0]));
    if (!route) return reply(404, { error: { code: 'NOT_FOUND', message: 'no route' } });
    if (Buffer.byteLength(body) > MAX_BODY_BYTES) return reply(413, { error: { code: 'PAYLOAD_TOO_LARGE', message: 'body' } });
    let peer = null;
    const h = Object.fromEntries(Object.entries(headers).map(([k, v]) => [k.toLowerCase(), String(v)]));
    if (route.peers !== 'public') {
      peer = h['x-peer-id']; const ts = Number(h['x-peer-ts']), nonce = h['x-peer-nonce'] ?? '';
      const now = clock();
      if (!secrets.has(peer) || !route.peers.includes(peer) || !/^[0-9a-f]{32}$/.test(nonce) || !Number.isSafeInteger(ts) || Math.abs(now - ts) > CLOCK_SKEW_MS
        || !safeEq(h['x-peer-sig'], mac(secrets.get(peer), ['request', method, path, String(ts), nonce, bodyHash(body)])))
        return reply(401, { error: { code: 'UNAUTHENTICATED', message: 'peer authentication failed' } });
      for (const [k, exp] of seen) if (exp < now) seen.delete(k);
      if (seen.has(peer + nonce) || seen.size > 100000) return reply(401, { error: { code: 'UNAUTHENTICATED', message: 'replayed request' } });
      seen.set(peer + nonce, now + CLOCK_SKEW_MS);
      try {
        const m = route.path.exec(path.split('?')[0]);
        const value = await route.run({ peer, params: m.slice(1), body: body ? JSON.parse(body) : null });
        return reply(200, value, peer, nonce);
      } catch (e) {
        return reply(e.code === 'NOT_FOUND' ? 404 : 409, { error: { code: String(e.code ?? 'INTERNAL').slice(0, 64), message: String(e.code ?? 'request refused').slice(0, 128) } }, peer, nonce);
      }
    }
    try { return reply(200, await route.run({ peer: null, params: route.path.exec(path.split('?')[0]).slice(1), body: null })); }
    catch (e) { return reply(e.code === 'NOT_FOUND' ? 404 : 409, { error: { code: String(e.code ?? 'INTERNAL').slice(0, 64), message: 'request refused' } }); }
  };
}

/** Bind a handler to node:http(s). TLS {key, cert} is required unless the bind host is loopback. */
export function listen(handle, { host, port, tls } = {}) {
  if (!tls && !['127.0.0.1', '::1', 'localhost'].includes(host)) fail('CONFIG_INVALID', 'TLS is required for a non-loopback bind');
  const onRequest = (req, res) => {
    const chunks = []; let size = 0;
    req.on('data', c => { size += c.length; if (size > MAX_BODY_BYTES) { res.writeHead(413).end(); req.destroy(); } else chunks.push(c); });
    req.on('end', async () => {
      const out = await handle({ method: req.method, path: req.url, headers: req.headers, body: Buffer.concat(chunks).toString('utf8') });
      res.writeHead(out.status, out.headers).end(out.body);
    });
  };
  const server = tls ? createHttpsServer({ key: tls.key, cert: tls.cert, ca: tls.ca }, onRequest) : createHttpServer(onRequest);
  return new Promise((resolve, reject) => { server.once('error', reject); server.listen(port, host, () => resolve(server)); });
}

/** Client side: authenticates the request and requires an authenticated response from the expected peer. */
export function createPeerClient({ baseUrl, selfId, peerId, secret, fetchImpl = globalThis.fetch, timeoutMs = 5000, clock = Date.now, allowInsecureHttp = false }) {
  if (!baseUrl || !secret || !peerId || !selfId) return null;
  const u = new URL(baseUrl);
  if (u.protocol !== 'https:' && !(allowInsecureHttp && ['127.0.0.1', '[::1]', 'localhost'].includes(u.hostname))) fail('CONFIG_INVALID', 'peer endpoints must use https');
  if (u.username || u.password) fail('CONFIG_INVALID', 'credentials in URL');
  if (!ID.test(selfId) || !ID.test(peerId)) fail('CONFIG_INVALID', 'peer id');
  const key = checkSecret(secret), prefix = u.pathname.replace(/\/$/, '');
  return Object.freeze({
    peerId,
    async request(method, path, value) {
      const body = value === undefined ? '' : canonicalJSON(value, MAX_BODY_BYTES);
      const ts = String(clock()), nonce = randomBytes(16).toString('hex'), fullPath = prefix + path;
      const headers = { 'content-type': 'application/json', 'x-peer-id': selfId, 'x-peer-ts': ts, 'x-peer-nonce': nonce,
        'x-peer-sig': mac(key, ['request', method, fullPath, ts, nonce, bodyHash(body)]) };
      let res;
      try { res = await fetchImpl(new URL(fullPath, u.origin).toString(), { method, headers, body: body || undefined, signal: AbortSignal.timeout(timeoutMs), redirect: 'error' }); }
      catch { fail('UNAVAILABLE', `${peerId} unreachable`); }
      const text = await res.text();
      if (Buffer.byteLength(text) > MAX_RESPONSE_BYTES) fail('UNAVAILABLE', 'response too large');
      const get = k => res.headers.get(k);
      if (get('x-peer-id') !== peerId || !safeEq(get('x-peer-sig'), mac(key, ['response', String(res.status), get('x-peer-ts') ?? '', nonce, bodyHash(text)])))
        fail('PEER_UNAUTHENTICATED', `response not authenticated by ${peerId}`);
      const parsed = JSON.parse(text);
      if (res.status !== 200) fail(parsed?.error?.code ?? 'UNAVAILABLE', `${peerId}: ${parsed?.error?.message ?? res.status}`);
      return parsed;
    },
  });
}

/** Public (unauthenticated) evidence read of another service, e.g. the replay verifier's published attestation. */
export function createPublicClient({ baseUrl, fetchImpl = globalThis.fetch, timeoutMs = 5000 }) {
  if (!baseUrl) return null;
  const u = new URL(baseUrl);
  if (u.protocol !== 'https:') fail('CONFIG_INVALID', 'public evidence endpoint must use https');
  return Object.freeze({ async get(path) {
    let res; try { res = await fetchImpl(new URL(u.pathname.replace(/\/$/, '') + path, u.origin).toString(), { signal: AbortSignal.timeout(timeoutMs), redirect: 'error' }); }
    catch { fail('UNAVAILABLE', 'evidence endpoint unreachable'); }
    const text = await res.text(); if (Buffer.byteLength(text) > MAX_RESPONSE_BYTES) fail('UNAVAILABLE');
    return JSON.parse(text);
  } });
}

// ----------------------------------------------------------------- concrete adapters over a peer client

/** Runtime-side witness object (health/open/append/seal) talking to the verifier's witness endpoint. */
export function createWitnessClient(peer) {
  if (!peer) return { async health() { unavailable('witness endpoint'); }, async append() { unavailable('witness endpoint'); }, async seal() { unavailable('witness endpoint'); } };
  return Object.freeze({
    async health() { return (await peer.request('GET', '/v1/witness/health')).ok === true; },
    async open(request) { return peer.request('POST', '/v1/witness/open', request); },
    async append(request) { return peer.request('POST', '/v1/witness/append', request); },
    async seal(request) { return peer.request('POST', '/v1/witness/seal', request); },
  });
}
/** Score-authority read of the replay verifier's sealed witness record. */
export const createWitnessRecordClient = peer => peer && Object.freeze({ async record(id) {
  try { return await peer.request('GET', `/v1/witness/sessions/${id}`); } catch (e) { if (e.code === 'NOT_FOUND') return null; throw e; }
} });
/** Runtime evidence export over the runtime API (path served by services/api); credential is the verifier's runtime credential. */
export function createRuntimeEvidenceClient(peer) {
  if (!peer) return null;
  return Object.freeze({
    async reveal(id) { return peer.request('GET', `/v1/verifier/sessions/${id}/evidence`); },
    async index(page) { return peer.request('POST', '/v1/verifier/terminal', page); },
  });
}
/** In-process adapter for a PaidRuntime instance (same host deployments and tests). */
export const runtimeFromPaidRuntime = (rt, credential) => Object.freeze({
  async reveal(id) { return rt.revealForVerifier(id, credential); },
  async index(page) { return rt.terminalIndex(credential, page); },
});
/** Remote KMS/HSM signing endpoint for exactly one key. Returns the 65-byte r||s||v signature. */
export function createRemoteSigner(peer, keyId) {
  if (!peer || !keyId) return null;
  return async digest => { if (!isHex(digest, 32)) fail('INVALID_DIGEST'); return (await peer.request('POST', '/v1/sign', { keyId, digest })).signature; };
}

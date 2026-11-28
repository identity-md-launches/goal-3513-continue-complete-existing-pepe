import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { JsonRpcClient } from '../rpc.mjs';

async function serve(handler) {
  const server = createServer(async (req, res) => {
    let body = ''; for await (const c of req) body += c;
    handler(JSON.parse(body), res);
  });
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  return { url: `http://127.0.0.1:${server.address().port}/key-SECRET`, close: () => new Promise(r => server.close(r)) };
}
const reply = (res, obj, status = 200) => { res.writeHead(status, { 'content-type': 'application/json' }); res.end(typeof obj === 'string' ? obj : JSON.stringify(obj)); };

test('JSON-RPC client: results, errors, envelopes, size and timeout bounds, no URL leakage', async () => {
  let mode = 'ok';
  const s = await serve((req, res) => {
    if (mode === 'ok') return reply(res, { jsonrpc: '2.0', id: req.id, result: '0x1' });
    if (mode === 'error') return reply(res, { jsonrpc: '2.0', id: req.id, error: { code: -32005, message: 'limit exceeded' } });
    if (mode === 'badid') return reply(res, { jsonrpc: '2.0', id: req.id + 1, result: '0x1' });
    if (mode === 'html') return reply(res, '<html>');
    if (mode === 'http') return reply(res, {}, 503);
    if (mode === 'big') return reply(res, { jsonrpc: '2.0', id: req.id, result: 'x'.repeat(5000) });
    if (mode === 'slow') return setTimeout(() => reply(res, { jsonrpc: '2.0', id: req.id, result: '0x1' }), 500);
  });
  try {
    assert.throws(() => new JsonRpcClient({ name: 'a', url: s.url }), { code: 'CONFIG_INVALID' }, 'https required');
    const c = new JsonRpcClient({ name: 'alpha', url: s.url, allowInsecureHttp: true, maxResponseBytes: 1000, timeoutMs: 200 });
    assert.equal(await c.request('eth_chainId'), '0x1');
    for (const [m, code] of [['error', 'RPC_ERROR'], ['badid', 'RPC_BAD_RESPONSE'], ['html', 'RPC_BAD_RESPONSE'], ['http', 'RPC_UNAVAILABLE'], ['big', 'RPC_RESPONSE_TOO_LARGE'], ['slow', 'RPC_UNAVAILABLE']]) {
      mode = m;
      await assert.rejects(c.request('eth_chainId'), (e) => { assert.equal(e.code, code, m); assert.ok(!String(e.message).includes('SECRET'), 'url never in errors'); return true; });
    }
  } finally { await s.close(); }
});

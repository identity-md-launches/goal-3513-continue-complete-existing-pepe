import { createServer } from 'node:http';
import { parseArgs } from 'node:util';
import { cli, ROOT } from './common.mjs';
import { createStaticHandler } from './static-server.mjs';

cli(async () => {
  const { values } = parseArgs({ options: {
    host: { type: 'string', default: '127.0.0.1' },
    port: { type: 'string', default: '8080' }, help: { type: 'boolean', short: 'h' },
  } });
  if (values.help) {
    console.log('Usage: npm run serve -- [--host 127.0.0.1] [--port 8080]\nServes the repository root; open /web/ or /dist/.');
    return;
  }
  const port = Number(values.port);
  if (!/^\d+$/.test(values.port) || !Number.isSafeInteger(port) || port < 0 || port > 65535) {
    throw new Error('--port must be an integer between 0 and 65535');
  }
  const server = createServer(await createStaticHandler(ROOT));
  server.on('error', (error) => { console.error(`Server error: ${error.message}`); process.exitCode = 1; });
  server.listen(port, values.host, () => {
    const address = server.address();
    const host = address.family === 'IPv6' ? `[${address.address}]` : address.address;
    console.log(`PEPE RUN: http://${host}:${address.port}/web/ (built site: /dist/)`);
  });
  for (const signal of ['SIGINT', 'SIGTERM']) process.once(signal, () => server.close());
});

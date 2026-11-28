import { createReadStream } from 'node:fs';
import { realpath, stat } from 'node:fs/promises';
import { extname, isAbsolute, join, relative, resolve } from 'node:path';
import { pipeline } from 'node:stream/promises';
import { posix } from './common.mjs';

const types = {
  '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8', '.txt': 'text/plain; charset=utf-8',
  '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg',
  '.webp': 'image/webp', '.gif': 'image/gif', '.ico': 'image/x-icon', '.avif': 'image/avif',
  '.ogg': 'audio/ogg', '.opus': 'audio/ogg', '.wav': 'audio/wav', '.mp3': 'audio/mpeg',
  '.m4a': 'audio/mp4', '.aac': 'audio/aac', '.flac': 'audio/flac',
  '.mp4': 'video/mp4', '.webm': 'video/webm', '.woff': 'font/woff', '.woff2': 'font/woff2',
  '.ttf': 'font/ttf', '.otf': 'font/otf', '.wasm': 'application/wasm',
};

function forbidden(path) {
  const parts = posix(path).split('/');
  return parts.some((part) => part.startsWith('.') || part === 'node_modules') ||
    parts.some((part, i) => part === 'test' && parts[i + 1] === 'scratch') ||
    /\.(?:db|sqlite3?)(?:-(?:wal|shm|journal))?$/i.test(path);
}

export async function createStaticHandler(directory) {
  const root = await realpath(directory);
  async function localFile(path) {
    const actual = await realpath(path);
    const rel = relative(root, actual);
    if (rel === '..' || rel.startsWith('../') || rel.startsWith('..\\') || isAbsolute(rel) || forbidden(rel)) {
      throw Object.assign(new Error('Forbidden'), { code: 'FORBIDDEN' });
    }
    return { path: actual, info: await stat(actual) };
  }
  return async (req, res) => {
    function reply(status, message, headers = {}) {
      res.writeHead(status, { 'Content-Type': 'text/plain; charset=utf-8', ...headers });
      res.end(req.method === 'HEAD' ? undefined : `${message}\n`);
    }
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cache-Control', 'no-cache');
    if (req.method !== 'GET' && req.method !== 'HEAD') return reply(405, 'Method not allowed', { Allow: 'GET, HEAD' });
    const [rawPath, ...queryParts] = req.url.split('?');
    const query = queryParts.length ? '?' + queryParts.join('?') : '';
    let pathname;
    try { pathname = decodeURIComponent(rawPath); } catch { return reply(400, 'Malformed URL'); }
    if (!pathname.startsWith('/') || pathname.startsWith('//') || /[\\\x00-\x1f\x7f]/.test(pathname)) {
      return reply(400, 'Invalid path');
    }
    if (forbidden(pathname.slice(1))) return reply(403, 'Forbidden');
    if (pathname === '/') return reply(302, 'Open /web/', { Location: '/web/' + query });
    try {
      let file = await localFile(resolve(root, '.' + pathname));
      if (file.info.isDirectory()) {
        if (!pathname.endsWith('/')) return reply(308, 'Directory redirect', { Location: rawPath + '/' + query });
        file = await localFile(join(file.path, 'index.html'));
      }
      if (!file.info.isFile()) return reply(404, 'Not found');
      const size = file.info.size;
      let start = 0, end = size - 1, status = 200;
      if (req.headers.range && req.method === 'GET') {
        const match = /^bytes=(\d*)-(\d*)$/.exec(req.headers.range);
        if (match && (match[1] || match[2])) {
          if (match[1]) {
            start = Number(match[1]);
            end = match[2] ? Math.min(Number(match[2]), size - 1) : size - 1;
          } else start = Math.max(0, size - Number(match[2]));
          if (!Number.isSafeInteger(start) || !Number.isSafeInteger(end) || start > end || start >= size) {
            return reply(416, 'Range not satisfiable', { 'Content-Range': `bytes */${size}` });
          }
          status = 206;
          res.setHeader('Content-Range', `bytes ${start}-${end}/${size}`);
        }
      }
      res.writeHead(status, {
        'Content-Type': types[extname(file.path).toLowerCase()] ?? 'application/octet-stream',
        'Content-Length': Math.max(0, end - start + 1), 'Accept-Ranges': 'bytes',
      });
      if (req.method === 'HEAD' || size === 0) return res.end();
      await pipeline(createReadStream(file.path, { start, end }), res);
    } catch (error) {
      if (res.headersSent) { res.destroy(); return; }
      if (error.code === 'FORBIDDEN') reply(403, 'Forbidden');
      else if (['ENOENT', 'ENOTDIR'].includes(error.code)) reply(404, 'Not found');
      else reply(500, 'Unable to read file');
    }
  };
}

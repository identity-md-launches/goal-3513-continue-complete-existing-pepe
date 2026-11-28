import { createHash } from 'node:crypto';
import { copyFile, lstat, mkdir, mkdtemp, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { dirname, extname, join } from 'node:path';
import { cli, compare, filesIn, ROOT } from './common.mjs';

// Publish browser files only; component tests, generators and backend code stay in source.
const assets = new Set(['.png', '.svg', '.jpg', '.jpeg', '.webp', '.gif', '.ico', '.avif',
  '.json', '.ogg', '.wav', '.mp3', '.m4a', '.aac', '.flac', '.opus', '.mp4', '.webm',
  '.woff', '.woff2', '.ttf', '.otf']);
const webTypes = new Set([...assets, '.html', '.css', '.js', '.mjs', '.wasm']);
const privateInput = (path) => path.split('/').some((part) =>
  part.startsWith('.') || ['test', 'tests', 'node_modules'].includes(part)) ||
  /(?:\.test\.(?:mjs|js|cjs)$|(?:^|\/)check(?:[-_].+)?\.(?:mjs|js|cjs|py|sh)$)/.test(path);

cli(async () => {
  const web = (await filesIn('web', { exclude: privateInput, rejectLinks: true }))
    .filter((path) => webTypes.has(extname(path).toLowerCase()));
  const media = (await filesIn('media', { exclude: privateInput, rejectLinks: true }))
    .filter((path) => assets.has(extname(path).toLowerCase()));
  const engine = 'game/engine.mjs';
  if (!web.includes('web/index.html')) throw new Error('Missing web/index.html');
  if (!(await lstat(join(ROOT, 'game'))).isDirectory()) throw new Error('game must be a regular directory');
  if (!(await lstat(join(ROOT, engine))).isFile()) throw new Error(`${engine} must be a regular file`);
  const html = await readFile(join(ROOT, 'web/index.html'), 'utf8');
  if (!/<head(?:\s[^>]*)?>/i.test(html) || /<base\b/i.test(html)) {
    throw new Error('web/index.html must have a <head> and no <base> for the root entry point');
  }
  // A root page and the unchanged web/ page both use the existing relative asset paths.
  const rootHTML = html.replace(/<head(?:\s[^>]*)?>/i, '$&\n  <base href="./web/">');
  const inputs = [...web, ...media, engine].sort(compare);
  const scratch = join(ROOT, 'test/scratch');
  await mkdir(scratch, { recursive: true });
  const staging = await mkdtemp(join(scratch, 'site-build-'));
  try {
    for (const file of inputs) {
      const target = join(staging, file);
      await mkdir(dirname(target), { recursive: true });
      await copyFile(join(ROOT, file), target);
    }
    await writeFile(join(staging, 'index.html'), rootHTML);
    const manifest = [];
    for (const file of ['index.html', ...inputs].sort(compare)) {
      const hash = createHash('sha256').update(await readFile(join(staging, file))).digest('hex');
      manifest.push(`${hash}  ${file}`);
    }
    const sums = manifest.join('\n') + '\n';
    await writeFile(join(staging, 'SHA256SUMS'), sums);
    await rm(join(ROOT, 'dist'), { recursive: true, force: true });
    await rename(staging, join(ROOT, 'dist'));
    console.log(sums.trimEnd());
    console.log(`PASS site: ${manifest.length} files in dist/; manifest: dist/SHA256SUMS (excludes itself)`);
  } finally {
    await rm(staging, { recursive: true, force: true });
  }
});

import { mkdtemp, mkdir, writeFile, rm } from 'node:fs/promises';
import { createServer, request } from 'node:http';
import { tmpdir } from 'node:os';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { dev, preview } from 'astro';
import { expect, test, vi } from 'vitest';

const hash = 'a'.repeat(64);
const viewerPath = `/assets/_public/card-v1/${hash}/96.webp`;
const storedPath = `/_astro/card-v1/${hash}/96.webp`;
const requestBytes = (url, options) =>
  new Promise((resolve, reject) => {
    const req = request(url, { ...options, agent: false }, async (response) => {
      try {
        const body = await Array.fromAsync(response);
        resolve({
          status: response.statusCode,
          headers: response.headers,
          body: Buffer.concat(body),
        });
      } catch (error) {
        reject(error);
      }
    });
    req.on('error', reject);
    req.end();
  });

test('actual Astro dev and preview serve canonical cards locally and retain the asset proxy', async () => {
  const root = await mkdtemp(join(tmpdir(), 'abservice-card-proxy-'));
  const body = Buffer.from('synthetic-card-body');
  const upstream = createServer((request, response) => {
    response.setHeader('content-type', 'application/json');
    response.end(JSON.stringify({ url: request.url, cookie: request.headers.cookie }));
  });
  await new Promise((resolve) => upstream.listen(0, '127.0.0.1', resolve));
  vi.stubEnv('DEV_ASSET_ORIGIN', `http://127.0.0.1:${upstream.address().port}`);
  vi.stubEnv('ASTRO_TELEMETRY_DISABLED', '1');
  try {
    for (const directory of ['public', 'dist']) {
      await mkdir(join(root, directory, '_astro/card-v1', hash), { recursive: true });
      await writeFile(join(root, directory, storedPath), body);
    }
    await mkdir(join(root, 'src/pages'), { recursive: true });
    await writeFile(join(root, 'src/pages/index.astro'), '<html><body>fixture</body></html>');
    await writeFile(join(root, 'dist/index.html'), '<html><body>fixture</body></html>');
    const config = {
      root,
      configFile: relative(root, fileURLToPath(new URL('../astro.config.mjs', import.meta.url))),
      server: { host: '127.0.0.1', port: 0 },
      logLevel: 'error',
    };
    for (const start of [dev, preview]) {
      const server = await start(config);
      try {
        const port = server.address?.port ?? server.port;
        const base = `http://127.0.0.1:${port}`;
        const card = await requestBytes(`${base}${viewerPath}?probe=1`, {
          headers: { connection: 'close' },
        });
        expect(card.status).toBe(200);
        expect(card.headers['content-type']).toMatch(/image\/webp/);
        expect(card.body).toEqual(body);
        const head = await requestBytes(`${base}${viewerPath}`, {
          method: 'HEAD',
          headers: { connection: 'close' },
        });
        expect(head.status).toBe(200);
        expect(head.body.toString()).toBe('');
        for (const path of [
          '/assets/covers/example.webp?size=96',
          viewerPath.replace('96.webp', '100.webp'),
        ]) {
          const response = await requestBytes(`${base}${path}`, {
            headers: { cookie: 'fixture=1', connection: 'close' },
          });
          expect(response.status).toBe(200);
          expect(JSON.parse(response.body)).toEqual({ url: path, cookie: 'fixture=1' });
        }
      } finally {
        await server.stop();
      }
    }
  } finally {
    vi.unstubAllEnvs();
    await new Promise((resolve) => upstream.close(resolve));
    await rm(root, { recursive: true, force: true });
  }
}, 60000);

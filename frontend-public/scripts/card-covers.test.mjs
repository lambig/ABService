import { readFileSync } from 'node:fs';
import { mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import sharp from 'sharp';
import { afterEach, expect, test, vi } from 'vitest';

import { cardCover } from '../src/lib/api/card-cover.ts';
import { assetUrl, buildCardCovers, cardCoverOptions, readBounded } from './card-covers.mjs';

vi.mock('node:fs', async (importOriginal) => {
  const original = await importOriginal();
  return { ...original, readFileSync: vi.fn(original.readFileSync) };
});

const withRoot = async (action) => {
  const root = await mkdtemp(join(tmpdir(), 'card-covers-'));
  try {
    return await action(root);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
};
const image = (background) =>
  sharp({ create: { width: 640, height: 320, channels: 3, background } })
    .png()
    .toBuffer();
const albums = (sources, totalPages = 1) =>
  Response.json({ items: sources.map((coverImageUrl) => ({ coverImageUrl })), totalPages });
const options = (root, fetcher) => ({
  root,
  fetcher,
  apiBaseUrl: 'https://api.example.test',
  assetOrigin: 'https://site.example.test',
});
afterEach(() => vi.restoreAllMocks());

test('all pages share one fetch per source, one variant set per content, and square WebP at every density', () =>
  withRoot(async (root) => {
    const bytes = await image('red');
    const fetcher = vi.fn(async (url, init) => {
      expect(init.redirect).toBe('error');
      expect(init.signal).toBeInstanceOf(AbortSignal);
      const path = new URL(url);
      return path.pathname === '/api/v1/albums'
        ? path.searchParams.get('page') === '0'
          ? albums(['/assets/one.png', null], 2)
          : albums(['/assets/one.png', '/assets/copy.png'], 2)
        : new Response(bytes);
    });
    const manifest = await buildCardCovers(options(root, fetcher));
    expect(fetcher).toHaveBeenCalledTimes(4);
    expect(manifest['/assets/one.png']).toBe(manifest['/assets/copy.png']);
    expect(await readdir(join(root, 'public/_astro/card-v1'))).toHaveLength(1);
    for (const size of [96, 192, 288, 512]) {
      const metadata = await sharp(
        await readFile(join(root, 'public', manifest['/assets/one.png'], `${size}.webp`)),
      ).metadata();
      expect(metadata).toMatchObject({ format: 'webp', width: size, height: size });
    }
    vi.spyOn(process, 'cwd').mockReturnValue(root);
    const attributes = cardCover('/assets/one.png', new Request('https://example.test/albums'));
    const contentHash = manifest['/assets/one.png'].split('/').at(-1);
    const displayPrefix = `/assets/_public/card-v1/${contentHash}`;
    expect(attributes).toEqual({
      width: 96,
      height: 96,
      src: `${displayPrefix}/96.webp`,
      srcset: [96, 192, 288]
        .map((size, index) => `${displayPrefix}/${size}.webp ${index + 1}x`)
        .join(', '),
    });
    expect(() =>
      cardCover('/assets/missing.png', new Request('https://example.test/albums')),
    ).toThrow(/not prepared/);
  }));

test('replacement changes the URL and failed regeneration cannot reuse the previous manifest', () =>
  withRoot(async (root) => {
    const build = async (bytes) =>
      buildCardCovers(
        options(root, async (url) =>
          new URL(url).pathname === '/api/v1/albums'
            ? albums(['/assets/one.png'])
            : new Response(bytes),
        ),
      );
    const first = await build(await image('red'));
    expect(await build(await image('red'))).toEqual(first);
    const replaced = await build(await image('blue'));
    expect(replaced['/assets/one.png']).not.toBe(first['/assets/one.png']);
    await expect(build(Buffer.from('not an image'))).rejects.toThrow();
    await expect(readFile(join(root, '.astro/card-covers.json'))).rejects.toThrow(/ENOENT/);
    vi.spyOn(process, 'cwd').mockReturnValue(root);
    expect(() => cardCover('/assets/one.png', new Request('https://example.test/albums'))).toThrow(
      /ENOENT/,
    );
  }));

test.each([
  'https://other.example.test/assets/one.png',
  '//other.example.test/assets/one.png',
  '/other/one.png',
  '/assets/../secret',
  '/assets/%2e%2e/secret',
  '/assets/a?key=x',
  '/assets/a#fragment',
  '/assets//a',
  '/assets/a/',
])('rejects non-asset or ambiguous source %s', (source) => {
  expect(() => assetUrl(source, 'https://site.example.test', '/assets')).toThrow();
});

test('local storage origin retains its bucket path', () => {
  expect(assetUrl('/assets/image.png', 'http://127.0.0.1:9000/test-bucket/', '/assets')).toBe(
    'http://127.0.0.1:9000/test-bucket/assets/image.png',
  );
});

test.each([
  ['HTTP failure', () => Promise.resolve(new Response('failure', { status: 503 }))],
  ['redirect failure', () => Promise.reject(new TypeError('fetch failed: redirect'))],
  ['timeout', () => Promise.reject(new DOMException('Timed out', 'TimeoutError'))],
])('%s clears a previous manifest and fails the build', (_label, response) =>
  withRoot(async (root) => {
    await buildCardCovers(options(root, async () => albums([])));
    const fetcher = vi
      .fn()
      .mockResolvedValueOnce(albums(['/assets/one.png']))
      .mockImplementation(response);
    await expect(buildCardCovers(options(root, fetcher))).rejects.toThrow();
    await expect(readFile(join(root, '.astro/card-covers.json'))).rejects.toThrow(/ENOENT/);
  }),
);

test('both declared and streamed oversized responses cancel the body', async () => {
  const declaredCancel = vi.fn();
  const declared = new Response(new ReadableStream({ cancel: declaredCancel }), {
    headers: { 'content-length': '9' },
  });
  await expect(readBounded(declared, 8)).rejects.toThrow(/byte limit/);
  expect(declaredCancel).toHaveBeenCalledOnce();
  const streamedCancel = vi.fn();
  const streamed = new Response(
    new ReadableStream({
      start(controller) {
        controller.enqueue(new Uint8Array(9));
      },
      cancel: streamedCancel,
    }),
  );
  await expect(readBounded(streamed, 8)).rejects.toThrow(/byte limit/);
  expect(streamedCancel).toHaveBeenCalledOnce();
});

test('a malformed manifest never supplies arbitrary URLs to card markup', () =>
  withRoot(async (root) => {
    await buildCardCovers(options(root, async () => albums([])));
    vi.spyOn(process, 'cwd').mockReturnValue(root);
    await writeFile(
      join(root, '.astro/card-covers.json'),
      JSON.stringify({ '/assets/one.png': 'https://other.example.test/one' }),
    );
    expect(() => cardCover('/assets/one.png', new Request('https://example.test/albums'))).toThrow(
      /not prepared/,
    );
  }));

test.each(['missing', 'stale'])(
  'release build ignores %s canonical assets before DNS cutover',
  (canonicalState) =>
    withRoot(async (root) => {
      const current = await image('blue');
      const stale = await image('red');
      const env = {
        API_BASE_URL: 'https://target.example.test',
        BUILD_ASSET_ORIGIN: 'https://target.example.test',
        PUBLIC_SITE_URL: 'https://canonical.example.test',
        DEV_ASSET_ORIGIN: 'http://localhost:9000/example-assets',
      };
      const fetcher = vi.fn(async (url) => {
        const parsed = new URL(url);
        return parsed.pathname === '/api/v1/albums'
          ? albums(['/assets/one.png'])
          : parsed.origin === env.BUILD_ASSET_ORIGIN
            ? new Response(current)
            : canonicalState === 'stale'
              ? new Response(stale)
              : new Response(null, { status: 404 });
      });
      const manifest = await buildCardCovers({ root, ...cardCoverOptions(env), fetcher });
      expect(fetcher.mock.calls.map(([url]) => new URL(url).origin)).toEqual([
        env.API_BASE_URL,
        env.BUILD_ASSET_ORIGIN,
      ]);
      const selected = await readFile(join(root, 'public', manifest['/assets/one.png'], '96.webp'));
      expect(selected).toEqual(
        await sharp(current).resize(96, 96, { fit: 'cover' }).webp({ quality: 82 }).toBuffer(),
      );
    }),
);

test('development keeps the MinIO bucket prefix independently of the backend origin', () =>
  withRoot(async (root) => {
    const bytes = await image('green');
    const fetcher = vi.fn(async (url) =>
      new URL(url).pathname === '/api/v1/albums'
        ? albums(['/assets/one.png'])
        : new Response(bytes),
    );
    await buildCardCovers({
      root,
      ...cardCoverOptions({
        API_BASE_URL: 'http://localhost:18080',
        DEV_ASSET_ORIGIN: 'http://localhost:19000/example-assets',
        PUBLIC_SITE_URL: 'https://canonical.example.test',
      }),
      fetcher,
    });
    expect(fetcher.mock.calls.map(([url]) => new URL(url).origin + new URL(url).pathname)).toEqual([
      'http://localhost:18080/api/v1/albums',
      'http://localhost:19000/example-assets/assets/one.png',
    ]);
  }));

test('one page reads its cover manifest once and a new request sees regenerated covers', () =>
  withRoot(async (root) => {
    await buildCardCovers(options(root, async () => albums([])));
    vi.spyOn(process, 'cwd').mockReturnValue(root);
    const path = join(root, '.astro/card-covers.json');
    const before = `/_astro/card-v1/${'a'.repeat(64)}`;
    const after = `/_astro/card-v1/${'b'.repeat(64)}`;
    await writeFile(path, JSON.stringify({ '/assets/one.png': before }));
    const first = new Request('https://example.test/albums');
    vi.mocked(readFileSync).mockClear();
    const cards = Array.from({ length: 100 }, () => cardCover('/assets/one.png', first));
    expect(new Set(cards.map((card) => card.src))).toEqual(
      new Set([`/assets/_public/card-v1/${'a'.repeat(64)}/96.webp`]),
    );
    expect(readFileSync).toHaveBeenCalledTimes(1);

    await writeFile(path, JSON.stringify({ '/assets/one.png': after }));
    const next = new Request(first.url);
    expect(cardCover('/assets/one.png', next).src).toBe(
      `/assets/_public/card-v1/${'b'.repeat(64)}/96.webp`,
    );
    expect(cardCover('/assets/one.png', first).src).toBe(
      `/assets/_public/card-v1/${'a'.repeat(64)}/96.webp`,
    );
    expect(readFileSync).toHaveBeenCalledTimes(2);
    expect(() => cardCover('/assets/missing.png', first)).toThrow(/not prepared/);

    await rm(path);
    expect(() => cardCover('/assets/one.png', new Request(first.url))).toThrow(/ENOENT/);
  }));

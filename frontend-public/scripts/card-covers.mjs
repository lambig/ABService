import { createHash } from 'node:crypto';
import { access, mkdir, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

import sharp from 'sharp';

/** Release builds fetch assets from the selected build target, independently of canonical DNS. */
export const cardCoverOptions = (env) => ({
  apiBaseUrl: env.API_BASE_URL ?? 'http://localhost:8080',
  assetOrigin:
    env.BUILD_ASSET_ORIGIN ??
    env.DEV_ASSET_ORIGIN ??
    env.PUBLIC_SITE_URL ??
    'http://127.0.0.1:9000/abservice-assets',
  assetBasePath: env.PUBLIC_ASSET_BASE_PATH ?? '/assets',
});

const SIZES = [96, 192, 288];
const VERSION = 'card-v1';
const MAX_IMAGE_BYTES = 50 * 1024 * 1024;
const MAX_API_BYTES = 8 * 1024 * 1024;
const TIMEOUT_MS = 30_000;
const RECIPE = JSON.stringify({
  version: VERSION,
  sizes: SIZES,
  quality: 82,
  codecs: sharp.versions,
});

const requireValue = (condition, message) => (condition ? undefined : fail(message));
const fail = (message) => {
  throw new Error(message);
};

/** A slow or oversized response must stop the build without retaining a partial body. */
export const readBounded = async (response, maxBytes) => {
  const reader = response.body?.getReader();
  const read = async (chunks, size) => {
    const next = await reader.read();
    const total = size + (next.value?.byteLength ?? 0);
    requireValue(total <= maxBytes, 'Card cover response exceeds byte limit');
    return next.done ? Buffer.concat(chunks, size) : read([...chunks, next.value], total);
  };
  try {
    requireValue(response.ok, `Card cover request failed: HTTP ${response.status}`);
    requireValue(
      Number(response.headers.get('content-length') ?? 0) <= maxBytes,
      'Card cover response exceeds byte limit',
    );
    requireValue(reader !== undefined, 'Card cover response has no body');
    return await read([], 0);
  } catch (error) {
    await reader?.cancel().catch(() => undefined);
    throw error;
  } finally {
    reader?.releaseLock();
  }
};

/** Only published assets under the configured path may be fetched; redirects are never followed. */
export const assetUrl = (source, origin, basePath) => {
  requireValue(typeof source === 'string', 'Invalid card cover source');
  requireValue(/^\/[a-zA-Z0-9/_-]+$/.test(basePath), 'Invalid asset base path');
  requireValue(source.startsWith(`${basePath}/`), 'Card cover source is outside the asset path');
  requireValue(/^\/[a-zA-Z0-9/_.-]+$/.test(source), 'Invalid card cover source path');
  requireValue(
    source
      .slice(1)
      .split('/')
      .every((part) => part !== '.' && part !== '..' && part !== ''),
    'Invalid card cover source segments',
  );
  const url = new URL(`${origin.replace(/\/$/u, '')}${source}`);
  requireValue(
    ['http:', 'https:'].includes(url.protocol) &&
      url.username === '' &&
      url.password === '' &&
      url.search === '' &&
      url.hash === '',
    'Invalid card cover origin',
  );
  return url.href;
};

const sequence = (values, action) =>
  values.reduce(
    async (previous, value) => [...(await previous), await action(value)],
    Promise.resolve([]),
  );

/** Complete the manifest only after every unique cover has all three variants. */
export const buildCardCovers = async ({
  root,
  apiBaseUrl,
  assetOrigin,
  assetBasePath = '/assets',
  fetcher = fetch,
}) => {
  const manifest = join(root, '.astro/card-covers.json');
  const output = join(root, `public/_astro/${VERSION}`);
  await rm(manifest, { force: true });
  await rm(output, { recursive: true, force: true });
  const request = async (url, limit) =>
    readBounded(
      await fetcher(url, {
        redirect: 'error',
        signal: AbortSignal.timeout(TIMEOUT_MS),
      }),
      limit,
    );
  const page = async (number) => {
    const response = JSON.parse(
      (
        await request(
          new URL(
            `/api/v1/albums?page=${number}&size=100&sort=releaseDate&direction=desc`,
            apiBaseUrl,
          ),
          MAX_API_BYTES,
        )
      ).toString('utf8'),
    );
    requireValue(
      Array.isArray(response.items) &&
        Number.isSafeInteger(response.totalPages) &&
        response.totalPages >= 0 &&
        response.totalPages <= 10_000,
      'Invalid public album page for card covers',
    );
    requireValue(
      response.items.every(
        (item) =>
          item !== null &&
          typeof item === 'object' &&
          (item.coverImageUrl === null ? true : typeof item.coverImageUrl === 'string'),
      ),
      'Invalid public album cover',
    );
    return response;
  };
  const first = await page(0);
  const rest = await sequence(
    Array.from({ length: Math.max(0, first.totalPages - 1) }, (_, index) => index + 1),
    page,
  );
  const sources = [
    ...new Set(
      [first, ...rest]
        .flatMap((entry) => entry.items.map((item) => item.coverImageUrl))
        .filter((source) => source !== null),
    ),
  ];
  const entries = await sequence(sources, async (source) => {
    const bytes = await request(assetUrl(source, assetOrigin, assetBasePath), MAX_IMAGE_BYTES);
    const hash = createHash('sha256').update(RECIPE).update(bytes).digest('hex');
    const directory = join(output, hash);
    const present = await access(directory).then(
      () => true,
      () => false,
    );
    await (present
      ? Promise.resolve()
      : (async () => {
          const { data, info } = await sharp(bytes, {
            limitInputPixels: 64_000_000,
            failOn: 'warning',
          })
            .rotate()
            .timeout({ seconds: 30 })
            .raw()
            .toBuffer({ resolveWithObject: true });
          await mkdir(directory, { recursive: true });
          await sequence(SIZES, async (size) => {
            const image = await sharp(data, {
              raw: { width: info.width, height: info.height, channels: info.channels },
            })
              .resize(size, size, { fit: 'cover', position: 'centre' })
              .webp({ quality: 82 })
              .timeout({ seconds: 30 })
              .toBuffer();
            await writeFile(join(directory, `${size}.webp`), image);
          });
        })());
    return [source, `/_astro/${VERSION}/${hash}`];
  });
  await mkdir(join(root, '.astro'), { recursive: true });
  await writeFile(manifest, JSON.stringify(Object.fromEntries(entries)));
  return Object.fromEntries(entries);
};

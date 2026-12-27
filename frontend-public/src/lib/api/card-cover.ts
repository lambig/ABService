import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const missingCover = (): never => {
  throw new Error('Card cover is not prepared; regenerate covers before rendering');
};

/* A page shares one snapshot; a new development request must read regenerated covers. */
const manifestsByRequest = new WeakMap<Request, object>();
const readManifest = (): object => {
  const parsed: unknown = JSON.parse(
    readFileSync(join(process.cwd(), '.astro/card-covers.json'), 'utf8'),
  );
  return typeof parsed === 'object' && parsed !== null ? parsed : missingCover();
};

/** Missing derivatives fail rendering instead of silently loading the original image. */
const coverPrefix = (source: string, request: Request) => {
  const manifest = manifestsByRequest.get(request) ?? readManifest();
  manifestsByRequest.set(request, manifest);
  const prefix: unknown = Object.hasOwn(manifest, source)
    ? Reflect.get(manifest, source)
    : undefined;
  const validPrefix =
    typeof prefix === 'string' && /^\/_astro\/card-v1\/[a-f0-9]{64}$/u.test(prefix)
      ? prefix
      : missingCover();
  return validPrefix.replace(/^\/_astro/u, '/assets/_public');
};

export const featuredCardCover = (source: string, request: Request) => {
  const prefix = coverPrefix(source, request);
  return { mobile: `${prefix}/288.webp`, desktop: `${prefix}/512.webp` };
};

export const cardCover = (source: string, request: Request) => {
  const assetPrefix = coverPrefix(source, request);
  return {
    src: `${assetPrefix}/96.webp`,
    srcset: `${assetPrefix}/96.webp 1x, ${assetPrefix}/192.webp 2x, ${assetPrefix}/288.webp 3x`,
    width: 96,
    height: 96,
  };
};

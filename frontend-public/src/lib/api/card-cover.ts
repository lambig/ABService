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
export const cardCover = (source: string, request: Request, featured = false) => {
  const manifest = manifestsByRequest.get(request) ?? readManifest();
  manifestsByRequest.set(request, manifest);
  const prefix: unknown = Object.hasOwn(manifest, source)
    ? Reflect.get(manifest, source)
    : undefined;
  const validPrefix =
    typeof prefix === 'string' && /^\/_astro\/card-v1\/[a-f0-9]{64}$/u.test(prefix)
      ? prefix
      : missingCover();
  const assetPrefix = validPrefix.replace(/^\/_astro/u, '/assets/_public');
  /** 大きいカードにも既存の派生画像を使い、原寸画像の読み込みを避ける。 */
  return featured
    ? {
        src: `${assetPrefix}/192.webp`,
        srcset: `${assetPrefix}/192.webp 1x, ${assetPrefix}/288.webp 2x`,
        width: 160,
        height: 160,
      }
    : {
        src: `${assetPrefix}/96.webp`,
        srcset: `${assetPrefix}/96.webp 1x, ${assetPrefix}/192.webp 2x, ${assetPrefix}/288.webp 3x`,
        width: 96,
        height: 96,
      };
};

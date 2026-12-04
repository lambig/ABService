import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const missingCover = (): never => {
  throw new Error('Card cover is not prepared; regenerate covers before rendering');
};

/** Missing derivatives fail rendering instead of silently loading the original image. */
export const cardCover = (source: string) => {
  const manifest: unknown = JSON.parse(
    readFileSync(join(process.cwd(), '.astro/card-covers.json'), 'utf8'),
  );
  const prefix: unknown =
    typeof manifest === 'object' && manifest !== null && Object.hasOwn(manifest, source)
      ? Reflect.get(manifest, source)
      : undefined;
  const validPrefix =
    typeof prefix === 'string' && /^\/_astro\/card-v1\/[a-f0-9]{64}$/u.test(prefix)
      ? prefix
      : missingCover();
  return {
    src: `${validPrefix}/96.webp`,
    srcset: `${validPrefix}/96.webp 1x, ${validPrefix}/192.webp 2x, ${validPrefix}/288.webp 3x`,
    width: 96,
    height: 96,
  };
};

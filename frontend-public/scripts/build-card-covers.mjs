import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';

import { buildCardCovers } from './card-covers.mjs';

const apiBaseUrl = process.env.API_BASE_URL ?? 'http://localhost:8080';

/** Both workspace apps and npm run dev start the API concurrently with the frontend. */
const waitForApi = async (deadline) => {
  const ready = await fetch(new URL('/q/health/ready', apiBaseUrl), {
    signal: AbortSignal.timeout(2500),
  }).then(
    async (response) => {
      await response.body?.cancel();
      return response.ok;
    },
    () => false,
  );
  return ready
    ? undefined
    : Date.now() < deadline
      ? delay(500).then(() => waitForApi(deadline))
      : Promise.reject(new Error('Backend did not become ready before card cover preparation'));
};

await (process.argv.includes('--wait-for-api')
  ? waitForApi(Date.now() + 180_000)
  : Promise.resolve());
await buildCardCovers({
  root: fileURLToPath(new URL('../', import.meta.url)),
  apiBaseUrl,
  assetOrigin:
    process.env.DEV_ASSET_ORIGIN ??
    process.env.PUBLIC_SITE_URL ??
    'http://127.0.0.1:9000/abservice-assets',
  assetBasePath: process.env.PUBLIC_ASSET_BASE_PATH ?? '/assets',
});

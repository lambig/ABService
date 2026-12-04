import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';

import { buildCardCovers, cardCoverOptions } from './card-covers.mjs';

const options = cardCoverOptions(process.env);

/** Both workspace apps and npm run dev start the API concurrently with the frontend. */
const waitForApi = async (deadline) => {
  const ready = await fetch(new URL('/q/health/ready', options.apiBaseUrl), {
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
  ...options,
});

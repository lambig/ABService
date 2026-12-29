import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import { setTimeout as wait } from 'node:timers/promises';
import { promisify } from 'node:util';
import { GenerationChanged, publicationTarget } from '../public-content.mjs';
import { validateManifest } from '../frontend.mjs';

export const actions = (repo, token, request = fetch) => {
  assert.match(repo, /^[\w.-]+\/[\w.-]+$/);
  const call = async (path, body) => {
    const response = await request(`https://api.github.com/repos/${repo}/actions/${path}`, {
      method: body ? 'POST' : 'GET', redirect: 'error', signal: AbortSignal.timeout(20000),
      headers: { 'X-GitHub-Api-Version': '2026-03-10', Accept: 'application/vnd.github+json',
        Authorization: 'Bearer ' + (await token()).trim(), 'Content-Type': 'application/json' },
      body: body && JSON.stringify(body),
    });
    assert.equal(response.status, 200, 'Actions request failed');
    return response.json();
  };
  return {
    dispatch: async () => {
      const { workflow_run_id: id } = await call('workflows/public-change.yml/dispatches', { ref: 'main' });
      assert.ok(Number.isSafeInteger(id) && id > 0);
      return id;
    },
    finished: async id => (await call('runs/' + id)).status === 'completed',
  };
};

// Notifications only wake this loop. The committed DB state and the last
// completed manifest survive lost notifications, restarts and ambiguous POSTs.
export const relay = ({ needed, dispatch, finished, sleep = wait, log = console.log }) => {
  let running;
  let dirty;
  let run;
  const drain = async () => {
    let previous;
    let attempts = 0;
    let failures = 0;
    let recheck = false;
    for (;;) {
      dirty = false;
      try {
        if (run) {
          const completed = await finished(run);
          failures = 0;
          if (!completed) {
            await sleep(15000);
            continue;
          }
          run = undefined;
          recheck = true;
        }
        const target = await needed();
        if (!target) {
          if (dirty) continue;
          return;
        }
        if (target !== previous) {
          previous = target;
          attempts = 0;
        }
        failures = 0;
        if (attempts >= 5) {
          log('Public change still outstanding; inspect delivery and restart the listener');
          return;
        }
        if (recheck && attempts) {
          recheck = false;
          await sleep(1000 * 2 ** attempts);
          continue;
        }
        recheck = false;
        attempts++;
        try {
          run = await dispatch();
          log(`Requested public rebuild, run ${run}`);
        } catch {
          log('Public change request not confirmed; checking delivery');
        }
        if (!run && attempts < 5) await sleep(1000 * 2 ** attempts);
      } catch (error) {
        if (error instanceof GenerationChanged) {
          failures = 0;
          continue;
        }
        // Never log credentials, API bodies or CLI diagnostics.
        if (++failures >= 5) {
          log('Cannot confirm public delivery; inspect pending state and restart the listener');
          return;
        }
        log('Public change check failed; retrying');
        await sleep(1000 * 2 ** failures);
      }
    }
  };
  return () => {
    dirty = true;
    running ??= drain().finally(() => { running = undefined; });
    return running;
  };
};

export const production = env => {
  const bucket = env.FRONTEND_RELEASE_BUCKET;
  assert.match(bucket, /^[a-z0-9][a-z0-9.-]{1,61}[a-z0-9]$/);
  const api = new URL(env.API_BASE_URL);
  assert.equal(api.protocol, 'https:');
  assert.equal(api.origin, env.API_BASE_URL);
  const aws = async (...args) => JSON.parse((await promisify(execFile)('aws', args,
    { timeout: 30000, maxBuffer: 16 * 1024 * 1024 })).stdout);
  return relay({
    ...actions(env.OPERATIONS_REPOSITORY, () => readFile(env.DISPATCH_TOKEN_FILE, 'utf8')),
    needed: async () => {
      const pending = await aws('s3api', 'list-objects-v2', '--bucket', bucket, '--prefix', 'pending.json',
        '--no-paginate', '--output', 'json');
      assert.equal(pending.KeyCount, 0, 'Delivery in progress or awaiting recovery');
      const active = validateManifest(await aws('s3', 'cp', `s3://${bucket}/current.json`, '-', '--only-show-errors'));
      assert.ok(active.public.content, 'Missing initial baseline');
      return publicationTarget(api.origin, active.public);
    },
  });
};

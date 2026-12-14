import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { appendFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { candidateApi, verifyReleaseIdentity } from './candidate.mjs';
import { planHotfix } from './hotfix-plan.mjs';
import { checkHotfix } from './hotfix-ci.mjs';
import { createDelivery } from './frontend.mjs';

export function requireHotfixCI(observation, { attempt, earlyApproved }) {
  assert.ok(Number.isSafeInteger(attempt) && attempt > 0);
  assert.equal(observation.attempt, attempt, 'CI attempt changed; reassess the evidence');
  assert.equal(typeof earlyApproved, 'boolean');
  assert.deepEqual(observation.failures, [], 'Known CI failure blocks a hotfix');
  for (const field of ['affectedStatus', 'remainingStatus', 'gateStatus', 'fullStatus']) {
    assert.ok(['pending', 'passed'].includes(observation[field]), 'CI failure or unknown state');
  }
  assert.equal(observation.affectedStatus, 'passed', 'Affected checks must pass before release');
  if (!earlyApproved) assert.equal(observation.fullStatus, 'passed', 'Full CI required without explicit early approval');
  if (observation.fullStatus === 'passed') {
    assert.equal(observation.remainingStatus, 'passed');
    assert.equal(observation.gateStatus, 'passed');
    assert.deepEqual(observation.missing, []);
  }
  return observation.fullStatus === 'passed' ? 'full-ci-passed' : 'early-approved';
}

// The private caller validates regression/urgency evidence and supplies explicit
// operator approval. Recompute CI and candidate identity under the release lock.
export async function verifyHotfixRelease(input, { read, isOnMain, plan = planHotfix, check = checkHotfix }) {
  assert.match(input.base ?? '', /^[a-f0-9]{40}$/);
  assert.notEqual(input.base, input.commit);
  assert.match(input.target ?? '', /^[a-z][a-z0-9-]{0,39}$/);
  await verifyReleaseIdentity(input, read, isOnMain);
  const selection = plan({ repository: input.source, base: input.base, candidate: input.commit });
  const observation = await check({ source: input.source, repository: input.repository, plan: selection, runId: input.runId }, read);
  const status = requireHotfixCI(observation, input);
  // CI reads can take time; reject a branch/tag that moved during observation.
  await verifyReleaseIdentity(input, read, isOnMain);
  return { version: 1, repository: input.repository, codeSha: input.commit, branch: input.branch,
    tag: input.tag, ciRunId: input.runId, ciAttempt: input.attempt, base: input.base,
    target: input.target, status, plan: selection, observation };
}

export function requireFrontendBase(active, base) {
  assert.match(base ?? '', /^[a-f0-9]{40}$/);
  assert.ok(active, 'Hotfix requires an existing frontend release');
  for (const site of ['public', 'admin']) assert.equal(active[site]?.codeSha, base,
    'Running frontend changed; regenerate hotfix evidence');
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    assert.equal(process.env.GITHUB_REF, 'refs/heads/main');
    assert.equal(process.env.GITHUB_EVENT_NAME, 'workflow_dispatch');
    assert.equal(process.env.BACKEND_DEPLOY_TARGET, 'cohost-amd64', 'Hotfix runtime verification requires cohost');
    if (process.argv[2] === 'frontend') {
      const delivery = createDelivery({ publicBucket: process.env.FRONTEND_PUBLIC_BUCKET,
        adminBucket: process.env.FRONTEND_ADMIN_BUCKET, releaseBucket: process.env.FRONTEND_RELEASE_BUCKET,
        distributionId: process.env.CLOUDFRONT_DISTRIBUTION_ID });
      // preflight rejects pending/unreadable state, then validates the live manifest.
      requireFrontendBase(delivery.preflight(), process.env.HOTFIX_BASE);
    } else {
      assert.equal(process.argv.length, 2);
      assert.ok(['true', 'false'].includes(process.env.HOTFIX_EARLY_APPROVED));
      const api = candidateApi(process.env);
      const input = { repository: api.repository, source: '.', commit: process.env.COMMIT_SHA,
        branch: process.env.RELEASE_BRANCH, tag: process.env.RELEASE_TAG, runId: process.env.CI_RUN_ID,
        base: process.env.HOTFIX_BASE, target: process.env.HOTFIX_TARGET,
        attempt: Number(process.env.HOTFIX_CI_ATTEMPT), earlyApproved: process.env.HOTFIX_EARLY_APPROVED === 'true' };
      const read = async path => {
        const response = await fetch(`https://api.github.com/repos/${api.repository}/${path}`, {
          headers: api.headers, redirect: 'error', signal: AbortSignal.timeout(15000),
        });
        assert.ok(response.ok, 'Candidate API read failed');
        return response.json();
      };
      const record = await verifyHotfixRelease(input, { read, isOnMain: commit => {
        execFileSync('git', ['--no-replace-objects', 'merge-base', '--is-ancestor', commit, 'origin/main'], { stdio: 'pipe' });
        return true;
      } });
      writeFileSync('candidate.json', JSON.stringify(record, null, 2));
      appendFileSync(process.env.GITHUB_STEP_SUMMARY,
        `## Hotfix candidate\n\n${record.codeSha}; CI ${record.ciRunId}, attempt ${record.ciAttempt}: ${record.status}. Runtime recheck and release execution are still required.\n`);
    }
  } catch {
    console.error('Hotfix preflight failed; no release is permitted. Inspect private evidence.');
    process.exitCode = 1;
  }
}

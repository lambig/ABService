import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { requireHotfixCI, requireFrontendBase, verifyHotfixRelease } from './hotfix-release.mjs';

const observation = () => ({ attempt: 1, affectedStatus: 'passed', remainingStatus: 'pending',
  gateStatus: 'pending', fullStatus: 'pending', failures: [], missing: ['remaining'] });
test('early release requires explicit approval and passed affected checks; any known failure blocks it', () => {
  assert.equal(requireHotfixCI(observation(), { attempt: 1, earlyApproved: true }), 'early-approved');
  assert.throws(() => requireHotfixCI(observation(), { attempt: 1, earlyApproved: false }));
  assert.throws(() => requireHotfixCI(observation(), { attempt: 2, earlyApproved: true }));
  for (const field of ['affectedStatus', 'remainingStatus', 'gateStatus', 'fullStatus']) {
    assert.throws(() => requireHotfixCI({ ...observation(), [field]: 'failed' }, { attempt: 1, earlyApproved: true }));
  }
  assert.throws(() => requireHotfixCI({ ...observation(), affectedStatus: 'pending' }, { attempt: 1, earlyApproved: true }));
  assert.throws(() => requireHotfixCI({ ...observation(), failures: ['late failure'] }, { attempt: 1, earlyApproved: true }));
  assert.equal(requireHotfixCI({ ...observation(), remainingStatus: 'passed', gateStatus: 'passed', fullStatus: 'passed', missing: [] },
    { attempt: 1, earlyApproved: false }), 'full-ci-passed');
});

test('hotfix still verifies release branch, annotated tag and main ancestry before CI', async () => {
  const commit = 'b'.repeat(40);
  const input = { repository: 'owner/source', source: '.', commit, base: 'a'.repeat(40), target: 'fixture',
    branch: 'release/1.12', tag: 'v1.12.1', runId: '123', attempt: 1, earlyApproved: true };
  const refs = { 'git/ref/heads/release/1.12': { object: { type: 'commit', sha: commit } },
    'git/ref/tags/v1.12.1': { object: { type: 'tag', sha: 'c'.repeat(40) } },
    ['git/tags/' + 'c'.repeat(40)]: { object: { type: 'commit', sha: commit } } };
  let checked = 0;
  const deps = { read: async path => structuredClone(refs[path]), isOnMain: () => true,
    plan: value => { assert.equal(value.base, input.base); assert.equal(value.candidate, commit); return { fixed: true }; },
    check: async value => { checked++; assert.equal(value.runId, '123'); return observation(); } };
  assert.equal((await verifyHotfixRelease(input, deps)).codeSha, commit);
  for (const patch of [{ branch: 'main' }, { tag: 'v9.0.0' }, { commit: 'd'.repeat(40) }, { base: commit }, { attempt: 2 }]) {
    await assert.rejects(verifyHotfixRelease({ ...input, ...patch }, deps));
  }
  const previous = checked;
  await assert.rejects(verifyHotfixRelease(input, { ...deps, isOnMain: () => false }));
  assert.equal(checked, previous);
  await assert.rejects(verifyHotfixRelease(input, { ...deps, check: async () => {
    refs['git/ref/heads/release/1.12'].object.sha = 'f'.repeat(40);
    return observation();
  } }), /branch moved/);
});

test('both live frontend versions must still match the reviewed base', () => {
  const base = 'a'.repeat(40);
  requireFrontendBase({ public: { codeSha: base }, admin: { codeSha: base } }, base);
  for (const active of [null, {}, { public: { codeSha: base }, admin: { codeSha: 'b'.repeat(40) } }]) {
    assert.throws(() => requireFrontendBase(active, base));
  }
});

test('actual workflow gates CI and runtime inside the shared lock before accepted history or backend mutation', () => {
  const yaml = readFileSync(new URL('../../.github/workflows/deploy.yml', import.meta.url), 'utf8');
  const preflight = yaml.split('  preflight:\n')[1].split('\n  deploy:\n')[0];
  assert.match(yaml, /concurrency:\n  group: deploy-production/);
  assert.match(preflight, /Verify candidate, tag and complete CI before AWS access\n        if: inputs.hotfix_base == ''/);
  const positions = ['run: node infra/release/hotfix-release.mjs\n', 'name: Configure backend observation credentials',
    'run: python3 infra/release/hotfix-runtime.py', 'run: node infra/release/hotfix-release.mjs frontend',
    'node infra/release/frontend.mjs record-candidate'].map(value => preflight.indexOf(value));
  assert.ok(positions.every((value, i) => value >= 0 && (i === 0 || value > positions[i - 1])));
  assert.match(yaml, /--expected-base "\$HOTFIX_BASE" --expected-target "\$HOTFIX_TARGET"/);
  assert.doesNotMatch(yaml.split('  workflow_dispatch:')[1].split('permissions:')[0], /hotfix_early_approved/);
});

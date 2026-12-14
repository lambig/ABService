import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { candidateApi, dailyContractPaths, requiredJobNames, requiredJobs, verifyCandidate } from './candidate.mjs';

test('the listening release contract requires both real OS job names', () => {
  assert.deepEqual(requiredJobs.filter((name) => name.startsWith('Listening frontend')), [
    'Listening frontend (ubuntu-latest)', 'Listening frontend (windows-latest)',
  ]);
  assert.ok(requiredJobs.every((name) => !name.includes('${{')));
});

test('unsupported matrix shapes and unnamed jobs fail closed', () => {
  const workflow = 'name: CI\njobs:\n  check:\n    name: Check (${{ matrix.os }})\n    strategy:\n      fail-fast: false\n      matrix:\n        os: [ubuntu-latest, windows-latest]\n    runs-on: ${{ matrix.os }}\n';
  assert.deepEqual(requiredJobNames(workflow), ['Check (ubuntu-latest)', 'Check (windows-latest)']);
  assert.deepEqual(requiredJobNames(workflow.replaceAll('\n', '\r\n')), ['Check (ubuntu-latest)', 'Check (windows-latest)']);
  for (const invalid of [
    workflow.replace('        os:', '        arch:'),
    workflow.replace('windows-latest]', 'ubuntu-latest]'),
    workflow.replace('    runs-on:', '        include: []\n    runs-on:'),
    workflow.replace('    runs-on:', '        arch: [x64, arm64]\n    runs-on:'),
    workflow.replace('Check (${{ matrix.os }})', 'Check'),
    workflow.replace('    name: Check (${{ matrix.os }})\n', ''),
  ]) assert.throws(() => requiredJobNames(invalid));
});

test('separate operations caller reads public source CI without forwarding its token', () => {
  const api = candidateApi({ GITHUB_REPOSITORY: 'owner/operations', SOURCE_REPOSITORY: 'owner/source',
    GITHUB_TOKEN: 'deliberately-invalid-test-token' });
  assert.equal(api.repository, 'owner/source');
  assert.equal(Object.hasOwn(api.headers, 'Authorization'), false);
  const same = candidateApi({ GITHUB_REPOSITORY: 'fork/source', GITHUB_TOKEN: 'test-only' });
  assert.equal(same.repository, 'fork/source');
  assert.equal(same.headers.Authorization, 'Bearer test-only');
  assert.throws(() => candidateApi({ GITHUB_REPOSITORY: 'fork/source' }), /Missing GitHub token/);
  assert.throws(() => candidateApi({ SOURCE_REPOSITORY: 'https://invalid.example/repo' }));
});

const commit = 'a'.repeat(40);
const input = { repository: 'owner/repo', commit, branch: 'release/1.10', tag: 'v1.10.0', runId: '123' };
const fixture = () => ({
  'actions/workflows/ci.yml': { id: 42 },
  'actions/runs/123': { workflow_id: 42, path: '.github/workflows/ci.yml', repository: { full_name: 'owner/repo' },
    head_repository: { full_name: 'owner/repo' }, head_sha: commit, head_branch: input.branch,
    event: 'push', status: 'completed', conclusion: 'success', run_attempt: 2 },
  'actions/runs/123/attempts/2/jobs?per_page=100&page=1': { total_count: requiredJobs.length,
    jobs: requiredJobs.map((name) => ({ name, status: 'completed', conclusion: 'success',
      steps: [{ name: 'Run E2E', status: 'completed', conclusion: 'success' }] })) },
  'git/ref/heads/release/1.10': { object: { type: 'commit', sha: commit } },
  'git/ref/tags/v1.10.0': { object: { type: 'commit', sha: commit } },
});
const verify = (responses = fixture(), patch = {}, onMain = true) => verifyCandidate({ ...input, ...patch }, async (path) => {
  assert.ok(Object.hasOwn(responses, path), `Unexpected API path: ${path}`);
  return responses[path];
}, () => onMain);

test('neither a missing nor unsuccessful OS or offline-player leg can pass release validation', async () => {
  for (const name of requiredJobs.filter(name => name.startsWith('Listening frontend') || name.startsWith('Offline player integration'))) {
    for (const outcome of ['missing', 'duplicate', 'skipped', 'failure', 'cancelled']) {
      const responses = fixture();
      const page = responses['actions/runs/123/attempts/2/jobs?per_page=100&page=1'];
      const job = page.jobs.find((item) => item.name === name);
      if (outcome === 'missing') page.jobs = page.jobs.filter((item) => item !== job);
      else if (outcome === 'duplicate') page.jobs.push({ ...job });
      else job.conclusion = outcome;
      page.total_count = page.jobs.length;
      await assert.rejects(verify(responses));
    }
  }
});

test('successful stack acceptance cannot hide omitted Playwright in a release', async () => {
  const responses = fixture();
  responses['actions/runs/123/attempts/2/jobs?per_page=100&page=1'].jobs
    .find((job) => job.name === 'E2E (Playwright / 実スタック)').steps[0].conclusion = 'skipped';
  await assert.rejects(verify(responses), /must execute Playwright/);
});

test('release records pin commit, tag and exact successful CI attempt', async () => {
  assert.deepEqual(await verify(), { version: 1, repository: input.repository, codeSha: commit,
    branch: input.branch, tag: input.tag, ciRunId: '123', ciAttempt: 2 });
  const responses = fixture();
  responses['git/ref/tags/v1.10.0'].object = { type: 'tag', sha: 'b'.repeat(40) };
  responses[`git/tags/${'b'.repeat(40)}`] = { object: { type: 'commit', sha: commit } };
  assert.equal((await verify(responses)).codeSha, commit);
});

for (const [field, value] of [
  ['workflow_id', 43], ['path', '.github/workflows/other.yml'],
  ['repository', { full_name: 'other/repo' }], ['head_repository', { full_name: 'fork/repo' }],
  ['event', 'pull_request'], ['event', 'schedule'], ['head_branch', 'main'],
  ['head_sha', 'b'.repeat(40)], ['status', 'in_progress'], ['conclusion', 'failure'],
  ['conclusion', 'cancelled'], ['run_attempt', 0],
]) test(`rejects untrusted/incomplete CI: ${field}=${JSON.stringify(value)}`, async () => {
  const responses = fixture(); responses['actions/runs/123'][field] = value;
  await assert.rejects(verify(responses));
});

test('manual CI on a pre-migration hotfix candidate is accepted without a release push trigger', async () => {
  const responses = fixture();
  responses['actions/runs/123'].event = 'workflow_dispatch';
  const record = await verify(responses);
  assert.equal(record.codeSha, commit);
  assert.equal(record.branch, input.branch);
  assert.equal(record.ciRunId, '123');
  assert.equal(record.ciAttempt, 2);
});

test('manual CI retains branch, SHA, workflow, repository, job, tag and ancestry requirements', async () => {
  const manual = () => {
    const responses = fixture();
    responses['actions/runs/123'].event = 'workflow_dispatch';
    return responses;
  };
  for (const [field, value] of [
    ['head_branch', 'main'], ['head_branch', 'v1.10.0'], ['head_branch', 'release/1.11'],
    ['head_sha', 'b'.repeat(40)], ['workflow_id', 43], ['path', '.github/workflows/other.yml'],
    ['repository', { full_name: 'other/repo' }], ['head_repository', { full_name: 'fork/repo' }],
    ['status', 'in_progress'], ['conclusion', 'failure'], ['run_attempt', 0],
  ]) {
    const responses = manual(); responses['actions/runs/123'][field] = value;
    await assert.rejects(verify(responses));
  }
  for (const conclusion of ['skipped', 'failure', 'cancelled', null]) {
    const responses = manual();
    responses['actions/runs/123/attempts/2/jobs?per_page=100&page=1'].jobs[1].conclusion = conclusion;
    await assert.rejects(verify(responses));
  }
  const partial = manual();
  partial['actions/runs/123/attempts/2/jobs?per_page=100&page=1'] = {
    total_count: 1, jobs: [{ name: 'CI gate', status: 'completed', conclusion: 'success' }],
  };
  await assert.rejects(verify(partial), /Missing or duplicate CI job/);
  for (const path of ['git/ref/heads/release/1.10', 'git/ref/tags/v1.10.0']) {
    const responses = manual(); responses[path].object.sha = 'b'.repeat(40);
    await assert.rejects(verify(responses));
  }
  await assert.rejects(verify(manual(), {}, false));
});

test('missing, skipped or failed jobs cannot masquerade as complete release CI', async () => {
  for (const result of ['skipped', 'failure', 'cancelled', null]) {
    const responses = fixture();
    responses['actions/runs/123/attempts/2/jobs?per_page=100&page=1'].jobs[1].conclusion = result;
    await assert.rejects(verify(responses));
  }
  const responses = fixture();
  responses['actions/runs/123/attempts/2/jobs?per_page=100&page=1'].jobs = [];
  await assert.rejects(verify(responses));
});

test('all pages of the pinned CI attempt are validated', async () => {
  const responses = fixture();
  responses['actions/runs/123/attempts/2/jobs?per_page=100&page=1'].jobs.pop();
  responses['actions/runs/123/attempts/2/jobs?per_page=100&page=2'] = {
    total_count: 2, jobs: [{ name: 'late failure', status: 'completed', conclusion: 'failure' }],
  };
  await assert.rejects(verify(responses));
});

test('moved/deleted branches and tags fail closed for new releases', async () => {
  for (const path of ['git/ref/heads/release/1.10', 'git/ref/tags/v1.10.0']) {
    const moved = fixture(); moved[path].object.sha = 'b'.repeat(40);
    await assert.rejects(verify(moved));
    const deleted = fixture(); delete deleted[path];
    await assert.rejects(verify(deleted));
  }
  await assert.rejects(verify(fixture(), {}, false));
  await assert.rejects(verifyCandidate(input, async () => { throw new Error('API unavailable'); }, () => true));
});

test('invalid ref, SHA and run inputs are rejected before use', async () => {
  for (const patch of [{ commit: 'main' }, { branch: 'main' }, { branch: 'release/../main' },
    { tag: 'v1.11.0' }, { tag: 'v1.10.0\nforged' }, { tag: 'v1.10.0\n' }, { commit: `${commit}\n` },
    { runId: '../123' }, { repository: '../repo' }]) {
    await assert.rejects(verify(fixture(), patch));
  }
});

test('a successful partial rerun cannot substitute for all release checks', async () => {
  const responses = fixture();
  responses['actions/runs/123/attempts/2/jobs?per_page=100&page=1'] = {
    total_count: 1, jobs: [{ name: 'CI gate', status: 'completed', conclusion: 'success' }],
  };
  await assert.rejects(verify(responses), /Missing or duplicate CI job/);
});

const dailyFixture = () => {
  const responses = fixture();
  Object.assign(responses['actions/runs/123'], { event: 'schedule', head_branch: 'main' });
  for (const path of dailyContractPaths) responses[`contents/${path}?ref=${commit}`] = {
    type: 'file', encoding: 'base64',
    content: readFileSync(new URL(`../../${path}`, import.meta.url)).toString('base64'),
  };
  return responses;
};

test('main daily CI for the exact candidate can replace a repeated full release run', async () => {
  const record = await verify(dailyFixture());
  assert.equal(record.codeSha, commit);
  assert.equal(record.branch, input.branch);
  assert.equal(record.ciRunId, '123');
  assert.equal(record.ciAttempt, 2);
});

test('daily reuse rejects changed conditions, even with the same successful job names', async () => {
  for (const path of dailyContractPaths) {
    const responses = dailyFixture();
    responses[`contents/${path}?ref=${commit}`].content = Buffer.from('different contract').toString('base64');
    await assert.rejects(verify(responses), /Daily CI contract changed/);
  }
  const missing = dailyFixture();
  delete missing[`contents/${dailyContractPaths[0]}?ref=${commit}`];
  await assert.rejects(verify(missing));
});

test('daily success cannot substitute a different candidate, partial attempt or skipped browser', async () => {
  for (const [field, value] of [
    ['head_sha', 'b'.repeat(40)], ['head_branch', input.branch], ['head_branch', 'feature'],
    ['event', 'push'], ['event', 'workflow_dispatch'], ['workflow_id', 43],
    ['repository', { full_name: 'other/repo' }], ['head_repository', { full_name: 'fork/repo' }],
    ['status', 'in_progress'], ['conclusion', 'failure'], ['run_attempt', 0],
  ]) {
    const responses = dailyFixture(); responses['actions/runs/123'][field] = value;
    await assert.rejects(verify(responses));
  }
  const page = 'actions/runs/123/attempts/2/jobs?per_page=100&page=1';
  for (const result of ['skipped', 'failure', 'cancelled']) {
    const responses = dailyFixture(); responses[page].jobs[1].conclusion = result;
    await assert.rejects(verify(responses));
  }
  const partial = dailyFixture();
  partial[page] = { total_count: 1, jobs: [{ name: 'CI gate', status: 'completed', conclusion: 'success' }] };
  await assert.rejects(verify(partial), /Missing or duplicate CI job/);
  const browser = dailyFixture();
  browser[page].jobs.find(job => job.name.startsWith('E2E ')).steps[0].conclusion = 'skipped';
  await assert.rejects(verify(browser), /must execute Playwright/);
  for (const path of ['git/ref/heads/release/1.10', 'git/ref/tags/v1.10.0']) {
    const responses = dailyFixture(); responses[path].object.sha = 'b'.repeat(40);
    await assert.rejects(verify(responses));
  }
  await assert.rejects(verify(dailyFixture(), {}, false));
});

test('the fixed two-shard contract expands both names and rejects changed or dynamic shard shapes', () => {
  const workflow = 'name: CI\njobs:\n  check:\n    name: Player (${{ matrix.shard }}/2)\n    strategy:\n      fail-fast: false\n      matrix:\n        shard: [1, 2]\n';
  assert.deepEqual(requiredJobNames(workflow), ['Player (1/2)', 'Player (2/2)']);
  assert.deepEqual(requiredJobs.filter(name => name.startsWith('Offline player integration')), [
    'Offline player integration (Chromium / SW / OPFS / FLAC) (1/2)',
    'Offline player integration (Chromium / SW / OPFS / FLAC) (2/2)',
  ]);
  for (const invalid of [workflow.replace('[1, 2]', '[1, 1]'), workflow.replace('[1, 2]', '[1, 2, 3]'),
    workflow.replace('matrix.shard', 'matrix.other'), workflow.replace('        shard:', '        include: []\n        shard:')]) {
    assert.throws(() => requiredJobNames(invalid));
  }
});

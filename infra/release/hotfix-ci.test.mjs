import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import test from 'node:test';
import { pathToFileURL } from 'node:url';
import { planHotfix } from './hotfix-plan.mjs';
import { checkHotfix, jobNames, startHotfix } from './hotfix-ci.mjs';

const fixture = (t, changed = 'frontend-public/src/page.ts') => {
  const source = mkdtempSync(join(tmpdir(), 'hotfix-ci-'));
  t.after(() => rmSync(source, { recursive: true, force: true }));
  const git = (...args) => execFileSync('git', ['-C', source, ...args], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
  const put = (file, value) => {
    mkdirSync(dirname(join(source, file)), { recursive: true });
    writeFileSync(join(source, file), typeof value === 'string' ? value : JSON.stringify(value));
  };
  git('init', '-b', 'main');
  git('config', 'user.name', 'Test'); git('config', 'user.email', 'test@example.test');
  git('config', 'commit.gpgsign', 'false');
  const workspaces = ['frontend-public', 'frontend-admin', 'e2e'];
  put('package.json', { workspaces });
  put('package-lock.json', { packages: { '': { workspaces }, ...Object.fromEntries(workspaces.map((name) =>
    ['node_modules/' + name, { link: true, resolved: name }])) } });
  for (const name of workspaces) put(name + '/package.json', { name, abservice: { ciTracks: ['application'] } });
  const paths = ['.github/workflows/ci.yml', 'scripts/ci.mjs', 'scripts/ci-policy.mjs',
    'scripts/browser-policy.mjs', 'scripts/public-e2e-inputs.mjs', 'scripts/source-input.mjs'];
  for (const path of paths) put(path, readFileSync(new URL('../../' + path, import.meta.url), 'utf8'));
  for (const spec of readdirSync(new URL('../../e2e/src/specs/', import.meta.url), { recursive: true })
    .filter((file) => file.endsWith('.spec.ts'))) put('e2e/src/specs/' + spec, '// fixture');
  const commit = () => { git('add', '.'); git('commit', '-m', 'fixture'); return git('rev-parse', 'HEAD'); };
  const base = commit(); put(changed, 'fixture change'); const candidate = commit();
  const plan = planHotfix({ repository: source, base, candidate });
  const input = { repository: 'owner/source', source, plan, runId: '123', branch: 'release/1.2.3' };
  const run = { id: 123, workflow_id: 42, path: '.github/workflows/ci.yml', repository: { full_name: input.repository },
    head_repository: { full_name: input.repository }, head_sha: candidate, head_branch: input.branch,
    event: 'workflow_dispatch', run_attempt: 1, status: 'in_progress', conclusion: null };
  const names = Object.values(jobNames).flat();
  const jobs = names.map((name, index) => ({ id: index + 1, run_id: 123, run_attempt: 1,
    head_sha: candidate, name, status: 'queued', conclusion: null }));
  const responses = {
    'actions/workflows/ci.yml': { id: 42 }, 'actions/runs/123': run,
    ['git/ref/heads/' + input.branch]: { object: { type: 'commit', sha: candidate } },
    'actions/runs/123/attempts/1/jobs?per_page=100&page=1': { total_count: jobs.length, jobs },
  };
  for (const path of paths) responses['contents/' + path + '?ref=' + candidate] = {
    type: 'file', encoding: 'base64', content: Buffer.from(readFileSync(join(source, path))).toString('base64'),
  };
  const read = async (path) => { assert.ok(Object.hasOwn(responses, path), 'Unexpected path: ' + path); return structuredClone(responses[path]); };
  const pass = (name) => Object.assign(jobs.find((job) => job.name === name), {
    status: 'completed', conclusion: 'success',
    steps: [{ name: 'Run E2E', status: 'completed', conclusion: 'success' }],
  });
  const affected = () => ['changes', ...plan.affectedJobs].flatMap((id) => jobNames[id]).forEach(pass);
  return { input, run, jobs, responses, read, pass, affected, check: () => checkHotfix(input, read) };
};

test('dispatch pins branch SHA and returns its exact run receipt, without sending base or private plan', async (t) => {
  const f = fixture(t); const writes = [];
  const record = await startHotfix(f.input, f.read, async (...args) => {
    writes.push(args); return { workflow_run_id: 123 };
  });
  assert.deepEqual(writes, [['actions/workflows/ci.yml/dispatches', { ref: 'release/1.2.3' }]]);
  assert.equal(record.runId, '123'); assert.equal(record.candidate, f.input.plan.candidate);
  f.responses['git/ref/heads/' + f.input.branch].object.sha = 'a'.repeat(40);
  await assert.rejects(startHotfix(f.input, f.read, () => assert.fail('must not dispatch')), /Branch moved/);
});

test('missing dispatch receipt is never replaced by the latest run', async (t) => {
  const f = fixture(t);
  await assert.rejects(startHotfix(f.input, f.read, async () => ({})), /receipt missing/);
});

test('affected checks finish while remaining checks keep running on the same candidate', async (t) => {
  const f = fixture(t); f.affected();
  const observed = await f.check();
  assert.deepEqual(f.input.plan.affectedJobs, ['frontend-check', 'e2e']);
  assert.equal(observed.affectedStatus, 'passed');
  assert.equal(observed.remainingStatus, 'pending');
  assert.equal(observed.gateStatus, 'pending');
  assert.equal(observed.fullStatus, 'pending');
  assert.equal(observed.candidate, f.input.plan.candidate);
  assert.equal(observed.attempt, 1);
  assert.equal(Object.hasOwn(observed, 'releaseAllowed'), false);
  f.jobs.forEach((job) => f.pass(job.name)); Object.assign(f.run, { status: 'completed', conclusion: 'success' });
  const final = await f.check();
  assert.equal(final.fullStatus, 'passed'); assert.equal(final.gateStatus, 'passed');
});

test('remaining failure is visible even when the affected checks passed', async (t) => {
  const f = fixture(t); f.affected();
  Object.assign(f.jobs.find((job) => job.name === jobNames['backend-check'][0]), { status: 'completed', conclusion: 'failure' });
  const observed = await f.check();
  assert.equal(observed.affectedStatus, 'passed'); assert.equal(observed.fullStatus, 'failed');
  assert.deepEqual(observed.failures, jobNames['backend-check']);
});

test('every matrix leg and shared selection must succeed; no skip is successful', async (t) => {
  const f = fixture(t, 'unknown/input'); f.affected();
  for (const name of [...jobNames.changes, ...jobNames['listening-check']]) {
    for (const conclusion of ['skipped', 'failure', 'cancelled', 'neutral', 'timed_out']) {
      Object.assign(f.jobs.find((job) => job.name === name), { conclusion });
      assert.equal((await f.check()).affectedStatus, 'failed', name + ':' + conclusion);
    }
    f.pass(name);
  }
});

test('success without Playwright execution is rejected as a failed check', async (t) => {
  const f = fixture(t); f.affected();
  f.jobs.find((job) => job.name === jobNames.e2e[0]).steps[0].conclusion = 'skipped';
  assert.equal((await f.check()).affectedStatus, 'failed');
});

test('unstarted remaining jobs do not hide affected success; incomplete completed attempts fail closed', async (t) => {
  const f = fixture(t); f.affected();
  const page = f.responses['actions/runs/123/attempts/1/jobs?per_page=100&page=1'];
  page.jobs = page.jobs.filter((job) => job.name !== jobNames['listening-check'][1]); page.total_count--;
  assert.equal((await f.check()).affectedStatus, 'passed');
  Object.assign(f.run, { status: 'completed', conclusion: 'success' });
  await assert.rejects(f.check(), /Incomplete attempt/);
});

test('candidate SHA, event, fork, workflow and every job identity are checked', async (t) => {
  const f = fixture(t);
  for (const [field, value] of [
    ['head_sha', 'a'.repeat(40)], ['event', 'pull_request'], ['event', 'schedule'], ['event', 'push'],
    ['workflow_id', 999], ['path', '.github/workflows/other.yml'],
    ['repository', { full_name: 'other/repo' }], ['head_repository', { full_name: 'fork/source' }], ['run_attempt', 0],
  ]) {
    const before = f.run[field]; f.run[field] = value;
    if (field === 'event' && value === 'push') f.run.head_branch = 'main';
    await assert.rejects(f.check(), field);
    f.run[field] = before; f.run.head_branch = f.input.branch;
  }
  for (const [field, value] of [['head_sha', 'b'.repeat(40)], ['run_id', 999], ['run_attempt', 2], ['name', 'unknown']]) {
    const before = f.jobs[0][field]; f.jobs[0][field] = value;
    await assert.rejects(f.check(), field); f.jobs[0][field] = before;
  }
});

test('modified plans and candidate-executed CI contract cannot weaken the check', async (t) => {
  const f = fixture(t); const plan = structuredClone(f.input.plan);
  f.input.plan.affectedJobs = []; await assert.rejects(f.check(), /Plan differs/); f.input.plan = plan;
  for (const path of Object.keys(f.responses).filter((path) => path.startsWith('contents/'))) {
    const previous = f.responses[path].content; f.responses[path].content = Buffer.from('changed').toString('base64');
    await assert.rejects(f.check(), /contract differs/); f.responses[path].content = previous;
  }
});

test('duplicate jobs, pagination gaps and reruns during observation are rejected', async (t) => {
  const f = fixture(t);
  const page = f.responses['actions/runs/123/attempts/1/jobs?per_page=100&page=1'];
  page.jobs.push({ ...page.jobs[0] }); page.total_count++;
  await assert.rejects(f.check(), /Duplicate CI job/);
  page.jobs.pop(); page.total_count--;
  const original = [...page.jobs]; page.jobs = original.slice(0, 2);
  f.responses['actions/runs/123/attempts/1/jobs?per_page=100&page=2'] = { total_count: original.length, jobs: original.slice(2) };
  assert.equal((await f.check()).fullStatus, 'pending');
  f.responses['actions/runs/123/attempts/1/jobs?per_page=100&page=2'].jobs = [];
  await assert.rejects(f.check(), /Incomplete CI job listing/);
  page.jobs = original;
  let reads = 0;
  await assert.rejects(checkHotfix(f.input, async (path) => {
    const result = await f.read(path);
    if (path === 'actions/runs/123' && ++reads === 2) result.run_attempt++;
    return result;
  }), /attempt changed/);
});

test('a moved branch after dispatch cannot attach the new candidate results to the old plan', async (t) => {
  const f = fixture(t); f.run.head_sha = 'b'.repeat(40);
  await assert.rejects(f.check(), /planned candidate/);
});

test('partial reruns cannot borrow success or report early completion with omitted jobs', async (t) => {
  const f = fixture(t); f.affected(); f.run.run_attempt = 2;
  const names = ['changes', ...f.input.plan.affectedJobs].flatMap((id) => jobNames[id]);
  const selected = f.jobs.filter((job) => names.includes(job.name)).map((job) => ({ ...job, run_attempt: 2 }));
  f.responses['actions/runs/123/attempts/2/jobs?per_page=100&page=1'] = { total_count: selected.length, jobs: selected };
  assert.equal((await f.check()).affectedStatus, 'pending');
  Object.assign(f.run, { status: 'completed', conclusion: 'success' });
  await assert.rejects(f.check(), /Incomplete attempt/);
});

test('CRLF controller checkouts preserve the plan and verify LF or CRLF candidate contracts', async (t) => {
  const f = fixture(t); f.jobs.forEach((job) => f.pass(job.name));
  Object.assign(f.run, { status: 'completed', conclusion: 'success' });
  const controller = mkdtempSync(join(tmpdir(), 'hotfix-controller-crlf-'));
  t.after(() => rmSync(controller, { recursive: true, force: true }));
  const files = ['infra/release/hotfix-ci.mjs', 'infra/release/hotfix-plan.mjs', 'infra/release/candidate.mjs',
    '.github/workflows/ci.yml', 'scripts/ci.mjs', 'scripts/ci-policy.mjs',
    'scripts/browser-policy.mjs', 'scripts/public-e2e-inputs.mjs', 'scripts/source-input.mjs'];
  for (const file of files) {
    const target = join(controller, file); mkdirSync(dirname(target), { recursive: true });
    writeFileSync(target, readFileSync(new URL('../../' + file, import.meta.url), 'utf8')
      .replaceAll('\r\n', '\n').replaceAll('\n', '\r\n'));
  }
  const code = [
    "import {readFileSync} from 'node:fs';",
    'const {checkHotfix}=await import(' + JSON.stringify(pathToFileURL(join(controller, 'infra/release/hotfix-ci.mjs')).href) + ');',
    "const {input,responses}=JSON.parse(readFileSync(0,'utf8'));",
    'console.log(JSON.stringify(await checkHotfix(input,async(path)=>responses[path])));',
  ].join('\n');
  for (const crlfCandidate of [false, true]) {
    if (crlfCandidate) for (const [path, value] of Object.entries(f.responses)) {
      if (path.startsWith('contents/')) value.content = Buffer.from(
        Buffer.from(value.content, 'base64').toString().replaceAll('\r\n', '\n').replaceAll('\n', '\r\n')).toString('base64');
    }
    const result = JSON.parse(execFileSync(process.execPath, ['--input-type=module', '-e', code], {
      input: JSON.stringify({ input: f.input, responses: f.responses }), encoding: 'utf8',
    }));
    assert.equal(result.fullStatus, 'passed');
    assert.deepEqual(result.policy, f.input.plan.policy);
    assert.equal(result.controllerHash, (await f.check()).controllerHash);
  }
});

import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { planHotfix } from './hotfix-plan.mjs';
import { requiredJobNames } from './candidate.mjs';
import { jobs } from '../../scripts/ci-policy.mjs';

const workflow = readFileSync(new URL('../../.github/workflows/ci.yml', import.meta.url), 'utf8').replaceAll('\r\n', '\n');
export const jobNames = Object.fromEntries([...workflow.split('\njobs:\n')[1]
  .matchAll(/^  ([\w-]+):\n([\s\S]*?)(?=^  [\w-]+:|$(?![\s\S]))/gm)]
  .map(([block, id]) => [id, requiredJobNames('\njobs:\n' + block)]));
assert.deepEqual(Object.keys(jobNames).sort(), ['changes', 'ci-gate', ...Object.keys(jobs)].sort());
const allNames = Object.values(jobNames).flat();
assert.equal(new Set(allNames).size, allNames.length);
const digest = (text) => createHash('sha256').update(text.toString().replaceAll('\r\n', '\n')).digest('hex');
const controllerHash = digest(readFileSync(fileURLToPath(import.meta.url)));

const validate = ({ repository, source, plan }) => {
  assert.match(repository ?? '', /^[\w.-]+\/[\w.-]+$/);
  assert.deepEqual(plan, planHotfix({ repository: source, base: plan?.base, candidate: plan?.candidate }),
    'Plan differs from the current controller and candidate; regenerate it');
};

// These are the candidate-executed workflow/selection inputs. The planner itself
// runs only in the reviewed controller, so older candidates need not contain it.
const contract = async (plan, read) => {
  for (const [path, expected] of Object.entries(plan.policy)) {
    if (path === 'infra/release/hotfix-plan.mjs') continue;
    const file = await read('contents/' + path + '?ref=' + plan.candidate);
    assert.equal(file.type, 'file', 'Missing candidate CI contract: ' + path);
    assert.equal(file.encoding, 'base64');
    assert.equal(typeof file.content, 'string');
    assert.equal(digest(Buffer.from(file.content, 'base64')), expected,
      'Candidate CI contract differs from controller: ' + path);
  }
};

const metadata = (run, repository, plan, workflowId) => {
  assert.equal(run.workflow_id, workflowId, 'Not the CI workflow');
  assert.equal(run.path, '.github/workflows/ci.yml');
  assert.equal(run.repository?.full_name, repository);
  assert.equal(run.head_repository?.full_name, repository, 'Fork CI is not evidence');
  assert.equal(run.head_sha, plan.candidate, 'CI did not execute the planned candidate');
  assert.ok(run.event === 'workflow_dispatch'
    || (run.event === 'push' && run.head_branch?.startsWith('release/')), 'Use full candidate CI');
  assert.ok(['queued', 'in_progress', 'waiting', 'pending', 'requested', 'completed'].includes(run.status));
  if (run.status !== 'completed') assert.equal(run.conclusion, null);
  assert.ok(Number.isSafeInteger(run.run_attempt) && run.run_attempt > 0);
};

// The dispatch endpoint returns the new run ID in API version 2026-03-10.
// Dispatch only the branch; no production base, private plan or operating evidence is sent.
export const startHotfix = async (input, read, dispatch) => {
  validate(input);
  const { repository, plan, branch } = input;
  assert.match(branch ?? '', /^[\w./-]+$/);
  const ref = await read('git/ref/heads/' + branch);
  assert.equal(ref.object?.type, 'commit');
  assert.equal(ref.object.sha, plan.candidate, 'Branch moved; do not dispatch a different candidate');
  await contract(plan, read);
  const workflowInfo = await read('actions/workflows/ci.yml');
  const response = await dispatch('actions/workflows/ci.yml/dispatches', { ref: branch });
  assert.ok(Number.isSafeInteger(response.workflow_run_id) && response.workflow_run_id > 0,
    'Dispatch receipt missing; inspect Actions before retrying');
  // Persist the receipt even if the branch moved during dispatch. check rejects
  // a different head; callers must never silently select another run.
  return { version: 1, kind: 'hotfix-ci-run', repository, branch, base: plan.base,
    candidate: plan.candidate, runId: String(response.workflow_run_id), workflowId: workflowInfo.id };
};

export const checkHotfix = async (input, read) => {
  validate(input);
  const { repository, plan, runId } = input;
  assert.match(runId ?? '', /^[1-9][0-9]*$/);
  const workflowInfo = await read('actions/workflows/ci.yml');
  const run = await read('actions/runs/' + runId);
  metadata(run, repository, plan, workflowInfo.id);
  await contract(plan, read);
  const observed = [];
  let total;
  for (let page = 1; ; page += 1) {
    const result = await read('actions/runs/' + runId + '/attempts/' + run.run_attempt + '/jobs?per_page=100&page=' + page);
    assert.ok(Array.isArray(result.jobs));
    assert.ok(Number.isSafeInteger(result.total_count) && result.total_count >= 0);
    total ??= result.total_count;
    assert.equal(result.total_count, total, 'Job listing changed; retry the observation');
    observed.push(...result.jobs);
    assert.ok(observed.length <= total);
    if (observed.length === total) break;
    assert.ok(result.jobs.length > 0 && page < 100, 'Incomplete CI job listing');
  }
  const byName = new Map();
  for (const job of observed) {
    assert.equal(job.run_id, Number(runId));
    assert.equal(job.run_attempt, run.run_attempt, 'Mixed CI attempts');
    assert.equal(job.head_sha, plan.candidate);
    assert.ok(allNames.includes(job.name), 'Unexpected CI job: ' + job.name);
    assert.ok(!byName.has(job.name), 'Duplicate CI job: ' + job.name);
    assert.ok(Number.isSafeInteger(job.id) && job.id > 0);
    assert.ok(['queued', 'in_progress', 'waiting', 'pending', 'completed'].includes(job.status));
    if (job.status !== 'completed') assert.equal(job.conclusion, null);
    byName.set(job.name, job);
  }
  assert.equal(new Set(observed.map((job) => job.id)).size, observed.length, 'Duplicate job ID');
  const missing = allNames.filter((name) => !byName.has(name));
  if (run.status === 'completed') assert.deepEqual(missing, [], 'Incomplete attempt; rerun all CI jobs');
  const success = (name) => {
    const job = byName.get(name);
    if (job?.status !== 'completed' || job.conclusion !== 'success') return false;
    return name !== jobNames.e2e[0] || job.steps?.some((step) => step.name === 'Run E2E'
      && step.status === 'completed' && step.conclusion === 'success');
  };
  const failures = observed.filter((job) => job.status === 'completed' && !success(job.name)).map((job) => job.name);
  const affectedNames = ['changes', ...plan.affectedJobs].flatMap((id) => jobNames[id]);
  const remainingNames = plan.remainingJobs.flatMap((id) => jobNames[id]);
  const status = (names) => names.some((name) => failures.includes(name)) ? 'failed'
    : (run.run_attempt === 1 || missing.length === 0) && names.every(success) ? 'passed' : 'pending';
  const affectedStatus = status(affectedNames);
  const fullStatus = failures.length > 0 || (run.status === 'completed' && run.conclusion !== 'success')
    ? 'failed' : run.status === 'completed' && run.conclusion === 'success' && allNames.every(success) ? 'passed' : 'pending';
  // Pin one stable attempt; a rerun cannot inherit an earlier attempt's successes.
  const current = await read('actions/runs/' + runId);
  metadata(current, repository, plan, workflowInfo.id);
  assert.equal(current.run_attempt, run.run_attempt, 'CI attempt changed; retry the observation');
  assert.equal(current.status, run.status, 'CI state changed; retry the observation');
  assert.equal(current.conclusion, run.conclusion, 'CI conclusion changed; retry the observation');
  return {
    version: 1, kind: 'hotfix-ci-observation', repository, base: plan.base, candidate: plan.candidate,
    runId, attempt: run.run_attempt, observedAt: new Date().toISOString(), controllerHash,
    policy: plan.policy, affectedStatus, remainingStatus: status(remainingNames), fullStatus,
    failures, missing, affectedNames, remainingNames, gateStatus: status(jobNames['ci-gate']),
    jobs: observed.map(({ id, name, status, conclusion, started_at, completed_at }) =>
      ({ id, name, status, conclusion, started_at, completed_at })),
  };
};

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const [command, source, repository, planFile, target] = process.argv.slice(2);
  assert.equal(process.argv.length, 7, 'Use hotfix-ci.mjs start|check <source-checkout> <owner/repo> <private-plan.json> <branch|run-id>');
  assert.ok(['start', 'check'].includes(command));
  const headers = { 'Content-Type': 'application/json', Accept: 'application/vnd.github+json', 'X-GitHub-Api-Version': '2026-03-10' };
  // Token is explicitly supplied for this source repository; never discover or
  // forward the private operations repository's ambient GITHUB_TOKEN.
  if (process.env.SOURCE_GITHUB_TOKEN) headers.Authorization = 'Bearer ' + process.env.SOURCE_GITHUB_TOKEN;
  if (command === 'start') assert.ok(process.env.SOURCE_GITHUB_TOKEN, 'SOURCE_GITHUB_TOKEN with source Actions write is required');
  const api = async (path, body) => {
    const response = await fetch('https://api.github.com/repos/' + repository + '/' + path, {
      method: body ? 'POST' : 'GET', headers, redirect: 'error', signal: AbortSignal.timeout(15000),
      ...(body ? { body: JSON.stringify(body) } : {}),
    });
    assert.ok(response.ok, 'GitHub request failed (' + response.status + '); do not automatically retry dispatch');
    return response.json();
  };
  const plan = JSON.parse(readFileSync(planFile, 'utf8'));
  const input = { source, repository, plan, ...(command === 'start' ? { branch: target } : { runId: target }) };
  const result = command === 'start' ? await startHotfix(input, api, api) : await checkHotfix(input, api);
  console.log(JSON.stringify(result, null, 2));
}

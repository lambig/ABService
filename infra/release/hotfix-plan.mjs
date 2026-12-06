import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { posix, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { jobs, selectCI } from '../../scripts/ci-policy.mjs';

// The reviewed controller selects checks; candidate files are data, never imported or executed.
const policyFiles = [
  'infra/release/hotfix-plan.mjs', '.github/workflows/ci.yml', 'scripts/ci.mjs', 'scripts/ci-policy.mjs',
  'scripts/browser-policy.mjs', 'scripts/public-e2e-inputs.mjs',
];
const policy = Object.fromEntries(policyFiles.map((file) => [file, createHash('sha256')
  .update(readFileSync(new URL('../../' + file, import.meta.url), 'utf8').replaceAll('\r\n', '\n')).digest('hex')]));
const sha = (value) => assert.match(value ?? '', /^[a-f0-9]{40}$/, 'Use a full lowercase commit SHA');

export const planHotfix = ({ repository, base, candidate }) => {
  sha(base); sha(candidate);
  const git = (...args) => execFileSync('git', ['--no-replace-objects', '-C', repository, ...args], {
    encoding: 'utf8', maxBuffer: 32 * 1024 * 1024, stdio: ['ignore', 'pipe', 'pipe'],
  });
  assert.equal(git('rev-parse', '--is-shallow-repository').trim(), 'false', 'Fetch complete history before planning');
  for (const commit of [base, candidate]) assert.equal(git('cat-file', '-t', commit).trim(), 'commit');
  git('merge-base', '--is-ancestor', base, candidate);
  // Compare the two trees directly. PR merge-base/main changes are not the production delta.
  const files = git('diff', '--no-ext-diff', '--no-textconv', '--name-only', '--no-renames', '--ignore-submodules=none', '-z', base, candidate, '--')
    .split('\0').filter(Boolean);
  assert.ok(files.length > 0, 'The candidate has no changes from the supplied base');
  const tree = new Map(git('ls-tree', '-r', '-z', '--full-tree', candidate).split('\0').filter(Boolean).map((entry) => {
    const match = entry.match(/^(\d{6}) (blob|commit) ([a-f0-9]{40})\t([\s\S]+)$/);
    assert.ok(match, 'Unsupported Git tree entry');
    return [match[4], { mode: match[1], type: match[2], oid: match[3] }];
  }));
  const json = (file) => {
    const entry = tree.get(file);
    assert.ok(entry?.type === 'blob' && ['100644', '100755'].includes(entry.mode), 'Missing regular JSON file: ' + file);
    return JSON.parse(git('cat-file', 'blob', entry.oid));
  };
  const root = json('package.json');
  const lock = json('package-lock.json');
  // Support the repository's literal paths and one-level workspace globs only.
  // New membership syntax must be handled explicitly instead of silently losing a workspace.
  assert.ok(Array.isArray(root.workspaces) && root.workspaces.length > 0, 'Missing workspace list');
  assert.ok(root.workspaces.every((pattern) => typeof pattern === 'string'
    && /^[\w-]+(?:\/[\w-]+)*(?:\/\*)?$/.test(pattern)), 'Unsupported workspace pattern');
  assert.deepEqual(lock.packages?.['']?.workspaces, root.workspaces, 'Workspace lock is out of sync');
  const locations = [...tree.keys()].filter((file) => file.endsWith('/package.json'))
    .map((file) => posix.dirname(file)).filter((location) => root.workspaces.some((pattern) =>
      pattern.endsWith('/*') ? posix.dirname(location) === pattern.slice(0, -2) : location === pattern)).sort();
  assert.ok(root.workspaces.every((pattern) => locations.some((location) =>
    pattern.endsWith('/*') ? posix.dirname(location) === pattern.slice(0, -2) : location === pattern)),
  'Missing candidate workspace');
  const workspaces = locations.map((location) => {
    const manifest = json(location + '/package.json');
    assert.equal(typeof manifest.name, 'string');
    assert.ok(manifest.name.length > 0);
    for (const field of ['scripts', 'dependencies', 'devDependencies', 'peerDependencies', 'optionalDependencies']) {
      const values = manifest[field];
      assert.ok(values === undefined || (values !== null && typeof values === 'object' && !Array.isArray(values)
        && Object.values(values).every((value) => typeof value === 'string')), 'Invalid workspace metadata: ' + location + '/' + field);
    }
    const link = lock.packages['node_modules/' + manifest.name];
    assert.ok(link?.link === true && link.resolved === location, 'Missing workspace link: ' + location);
    return { ...manifest, location };
  });
  assert.equal(new Set(workspaces.map((workspace) => workspace.name)).size, workspaces.length, 'Duplicate workspace name');
  // PR semantics run affected runtime/browser paths; main-push semantics intentionally omit some.
  const selection = selectCI({ event: 'pull_request', ref: '', files, workspaces,
    exists: (file) => tree.has(file),
    e2eSpecs: [...tree.keys()].filter((file) => file.startsWith('e2e/src/specs/') && file.endsWith('.spec.ts')) });
  const affected = Object.entries(jobs).filter(([, key]) => selection[key]).map(([job]) => job);
  const remaining = Object.entries(jobs).filter(([, key]) => !selection[key]).map(([job]) => job);
  return {
    version: 1, kind: 'hotfix-check-plan', base, candidate, policy, files,
    affectedJobs: affected, remainingJobs: remaining,
    browserPlan: JSON.parse(selection.browser_plan), jobReasons: JSON.parse(selection.job_reasons),
  };
};

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  assert.equal(process.argv.length, 5, 'Use hotfix-plan.mjs <local-source-repository> <base-full-SHA> <candidate-full-SHA>');
  console.log(JSON.stringify(planHotfix({ repository: process.argv[2], base: process.argv[3], candidate: process.argv[4] }), null, 2));
}

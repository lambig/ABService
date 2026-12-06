import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { browserSuites } from './browser-policy.mjs';

const root = fileURLToPath(new URL('..', import.meta.url));
export const browserArgs = (id, plan) => {
  const suite = browserSuites[id];
  assert.ok(suite, 'Unknown browser suite');
  const mode = plan[id];
  if (mode === 'all') return [];
  assert.ok(Array.isArray(mode) && mode.length > 0, 'No browser scenarios selected');
  return mode.map((file) => {
    assert.ok(file.startsWith(`${suite.location}/${suite.specs}/`) && file.endsWith('.spec.ts')
      && !file.includes('..') && !/[\r\n\\]/.test(file), 'Invalid scenario path');
    return `${file.slice(suite.location.length + 1).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`;
  });
};
export const checkListedScenarios = (selected, report) => {
  const found = new Set();
  const walk = (suites) => suites.forEach((suite) => {
    if (suite.specs?.length) found.add(suite.file.replaceAll('\\', '/'));
    walk(suite.suites ?? []);
  });
  assert.ok(!report.errors?.length, 'Playwright could not collect scenarios');
  walk(report.suites ?? []);
  selected.forEach((file) => assert.ok([...found].some((path) => file.endsWith(path)), `Scenario not collected: ${file}`));
};

export const shardArguments = (id, shard) => {
  if (shard === undefined) return [];
  assert.equal(id, 'offline-player', 'Only offline-player supports isolated CI shards');
  assert.ok(['1/2', '2/2'].includes(shard), 'Expected one of the two offline-player shards');
  return ['--shard=' + shard];
};
export const collectedCount = (report) => {
  assert.ok(!report.errors?.length, 'Playwright could not collect scenarios');
  const count = (suites) => suites.reduce((total, suite) => total
    + (suite.specs ?? []).reduce((n, spec) => n + spec.tests.length, 0)
    + count(suite.suites ?? []), 0);
  return count(report.suites ?? []);
};
export const shardHasTests = (complete, shard) => {
  assert.ok(collectedCount(complete) > 0, 'The selected suite must collect tests before sharding');
  return collectedCount(shard) > 0;
};

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const id = process.argv[2];
  const plan = JSON.parse(process.env.BROWSER_PLAN);
  const args = browserArgs(id, plan);
  const cwd = resolve(root, browserSuites[id].location);
  const cli = createRequire(resolve(cwd, 'package.json')).resolve('@playwright/test/cli');
  const shard = shardArguments(id, process.env.BROWSER_SHARD);
  const list = (filters) => JSON.parse(execFileSync(process.execPath,
    [cli, 'test', '--list', '--reporter=json', ...filters], { cwd, encoding: 'utf8' }));
  let selection;
  const record = (execution) => {
    if (!selection) return;
    const output = resolve(cwd, 'test-results');
    mkdirSync(output, { recursive: true });
    writeFileSync(resolve(output, 'ci-shard.json'), JSON.stringify({ ...selection, execution }, null, 2) + '\n');
  };
  if (shard.length || plan[id] !== 'all') {
    const report = list(args);
    if (plan[id] !== 'all') checkListedScenarios(plan[id], report);
    if (shard.length) {
      const partition = list([...args, ...shard]);
      const hasTests = shardHasTests(report, partition);
      selection = {
        shard: process.env.BROWSER_SHARD, selectedTests: collectedCount(report), assignedTests: collectedCount(partition),
      };
      if (!hasTests) {
        record('empty');
        console.log('Selected scenarios are assigned to the other offline-player shard.');
        process.exit(0);
      }
    }
  }
  // Preserve the application's three ordered projects and per-project worker counts.
  const command = id === 'e2e' ? [resolve(cwd, 'scripts/run-e2e.mjs'), ...args] : [cli, 'test', ...args, ...shard];
  execFileSync(process.execPath, command, { cwd, stdio: 'inherit' });
  record('passed');
}

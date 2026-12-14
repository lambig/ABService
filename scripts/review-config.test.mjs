import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { parseDocument } from 'yaml';
import { selectCI } from './ci-policy.mjs';
import { workflowDeadlines, scriptDeadlines } from './review-config.mjs';

test('both actual monitoring build entries enforce the same deadline; omissions fail before a build starts', () => {
  const yaml = readFileSync(new URL('../.github/workflows/ci.yml', import.meta.url), 'utf8');
  const python = readFileSync(new URL('../infra/monitoring/transport/test_transport.py', import.meta.url), 'utf8');
  assert.deepEqual(workflowDeadlines(yaml), []);
  assert.deepEqual(scriptDeadlines(python), []);
  for (const value of ['timeout-minutes: 0', 'timeout-minutes: 21', 'timeout-minutes: 0.5', '']) {
    const mutated = yaml.replace(/(name: Build monitoring agent[^\n]*\r?\n)\s+timeout-minutes: 20/, `$1        ${value}`);
    assert.notEqual(mutated, yaml);
    if (value === 'timeout-minutes: 0.5') assert.deepEqual(workflowDeadlines(mutated), []);
    else assert.ok(workflowDeadlines(mutated).length > 0);
  }
  for (const value of ['', ', timeout=None', ', timeout=0', ', timeout=1201'])
    assert.ok(scriptDeadlines(python.replace(', timeout=1200', value)).length > 0);
  assert.ok(scriptDeadlines(python.replace('text=True, timeout=timeout, **kwargs', 'text=True, **kwargs')).length > 0);
  assert.deepEqual(scriptDeadlines(python.replace('timeout=1200', 'timeout=600')), []);
});

test('review boundaries and synthetic contracts are reachable from the selected PR jobs', () => {
  const { jobs } = parseDocument(readFileSync(new URL('../.github/workflows/ci.yml', import.meta.url), 'utf8')).toJS();
  const steps = jobs['frontend-check'].steps.map(step => step.run ?? '').join('\n');
  assert.match(steps, /eslint --config scripts\/eslint.config.mjs scripts infra\/release\/hotfix-plan.mjs/);
  assert.match(steps, /node scripts\/review-config.mjs/);
  assert.match(steps, /node --test scripts\/review-config.test.mjs scripts\/research\/public-display.test.mjs/);
  const synthetic = jobs.e2e.steps.find(step => step.run?.includes('--test-name-pattern="frame-tree|a real browser"'));
  assert.equal(synthetic.env.ABSERVICE_DISPLAY_BROWSER, 'true');
  assert.equal(synthetic.if, "needs.changes.outputs.browser_e2e == 'true'");
  const selectionTests = jobs.changes.steps.map(step => step.run ?? '').join('\n');
  assert.match(selectionTests, /scripts\/browser-\*\.test\.mjs/);
  assert.match(selectionTests, /scripts\/source-input.test.mjs/);
  for (const file of ['scripts/research/public-display.mjs', 'scripts/research/url-identity.mjs',
    'scripts/source-input.mjs', 'scripts/build-deadlines.py', 'packages/eslint-config/rules/review-boundaries.js',
    'frontend-public/src/layouts/BaseLayout.astro', 'infra/monitoring/transport/test_transport.py']) {
    const selection = selectCI({ event: 'pull_request', ref: 'refs/pull/1/merge', files: [file], workspaces: [] });
    assert.equal(selection.application, true, file);
    assert.equal(selection.browser_e2e, true, file);
  }
  const upload = jobs.e2e.steps.find(step => step.uses?.startsWith('actions/upload-artifact@') && step.with.name === 'e2e-artifacts');
  assert.equal(upload.if, '${{ !cancelled() }}');
  assert.match(upload.with.path, /e2e\/test-results\//);
  assert.match(upload.with.path, /e2e\/playwright-report\//);
});

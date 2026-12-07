import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { resolve } from 'node:path';
import { parseDocument } from 'yaml';

export function workflowDeadlines(text) {
  const doc = parseDocument(text);
  assert.deepEqual(doc.errors, [], 'Workflow must parse without duplicate keys or syntax errors');
  const workflow = doc.toJS();
  const findings = [];
  let builds = 0;
  for (const [job, value] of Object.entries(workflow.jobs ?? {})) {
    for (const [index, step] of (value.steps ?? []).entries()) {
      if (!step.uses?.startsWith('docker/build-push-action@') || step.with?.context !== 'infra/monitoring/transport') continue;
      builds++;
      if (!(Number.isFinite(step['timeout-minutes']) && step['timeout-minutes'] > 0 && step['timeout-minutes'] <= 20))
        findings.push({ path: `jobs.${job}.steps[${index}]`, message: 'Monitoring builds require an explicit timeout-minutes of at most 20.' });
    }
  }
  if (!builds) findings.push({ path: 'jobs', message: 'Monitoring build entry not inspected; update the contract for the new entry.' });
  return findings;
}

export function scriptDeadlines(text) {
  return JSON.parse(execFileSync(process.platform === 'win32' ? 'python' : 'python3',
    [fileURLToPath(new URL('./build-deadlines.py', import.meta.url))], { input: text, encoding: 'utf8' }));
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const cases = [
    ['.github/workflows/ci.yml', workflowDeadlines],
    ['infra/monitoring/transport/test_transport.py', scriptDeadlines],
  ];
  const findings = cases.flatMap(([file, check]) => check(readFileSync(new URL('../' + file, import.meta.url), 'utf8'))
    .map(finding => ({ file, ...finding })));
  console.log(JSON.stringify({ checked: cases.map(([file]) => file), findings }, null, 2));
  if (findings.length) process.exitCode = 1;
}

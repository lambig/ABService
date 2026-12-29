import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { runInNewContext } from 'node:vm';
import test from 'node:test';
import { deploymentDecision } from './frontend.mjs';

// Evaluate actual workflow guards with event fixtures, not a second policy implementation.
const read = (name) => readFileSync(new URL(`../../.github/workflows/${name}.yml`, import.meta.url), 'utf8');
const deploy = read('deploy');
const frontend = read('deploy-frontend');
const job = (yaml, name) => yaml.split(`\n  ${name}:\n`)[1]?.split(/\n  [\w-]+:\n/)[0];
const guard = (block) => block.match(/    if: >-\n((?:      .*(?:\n|$))+)/)[1].trim();
const evaluate = (expression, context) => runInNewContext(expression.replace(/^\$\{\{\s*|\s*\}\}$/g, ''), {
  cancelled: () => false, format: (pattern, value) => pattern.replace('{0}', value), ...context,
}, { timeout: 1000 });
const normal = () => ({ github: { ref: 'refs/heads/main', event_name: 'workflow_dispatch', repository: 'owner/repo',
  run_id: 101, run_attempt: 2, sha: 'c'.repeat(40), event: { workflow_run: { conclusion: 'success',
    head_branch: 'main', event: 'push', head_repository: { full_name: 'owner/repo' } } } },
  vars: { AWS_DEPLOY_ROLE_ARN: 'backend-role', AWS_FRONTEND_DEPLOY_ROLE_ARN: 'frontend-role' },
  needs: { preflight: { result: 'success', outputs: { attempt: '2', deploy: 'true' } }, deploy: { result: 'success', outputs: { attempt: '2' } } },
  inputs: { action: 'release', normal_release: true, commit_sha: 'b'.repeat(40) } });

test('backend requires successful preflight in this attempt; pending/error/skip cannot reach it', () => {
  const backend = job(deploy, 'deploy');
  assert.match(backend, /needs: preflight/);
  const context = normal();
  assert.equal(evaluate(guard(backend), context), true);
  ['failure', 'cancelled', 'skipped'].forEach((result) => {
    assert.equal(evaluate(guard(backend), { ...context, needs: { preflight: { result, outputs: {} } } }), false, result);
  });
  assert.equal(evaluate(guard(backend), { ...context, needs: { preflight: { result: 'success', outputs: { attempt: '1', deploy: 'true' } } } }), false);
  assert.equal(evaluate(guard(backend), { ...context, cancelled: () => true }), false);
  const preflight = job(deploy, 'preflight');
  assert.match(preflight, /role-to-assume: \$\{\{ vars.AWS_FRONTEND_DEPLOY_ROLE_ARN \}\}/);
  assert.match(preflight, /node infra\/release\/frontend.mjs preflight/);
  assert.match(preflight, /ref: \$\{\{ inputs.controller_sha \|\| github.sha \}\}/);
  assert.match(preflight, /fetch-depth: 0/);
  assert.match(preflight, /RELEASE_SHA: \$\{\{ inputs.commit_sha \}\}/);
});

test('watermark C with a later successful CI for ancestor B skips backend and frontend', () => {
  const b = 'b'.repeat(40); const c = 'c'.repeat(40);
  const decision = deploymentDecision(c, b,
    (ancestor, descendant) => ancestor === b && descendant === c);
  assert.equal(decision.deploy, false);
  const context = normal(); context.needs.preflight.outputs.deploy = String(decision.deploy);
  assert.equal(evaluate(guard(job(deploy, 'deploy')), context), false);
  context.needs.deploy.result = 'skipped';
  assert.equal(evaluate(job(deploy, 'frontend').match(/    if: (.+)/)[1], context), false);
  delete context.needs.preflight.outputs.deploy;
  assert.equal(evaluate(guard(job(deploy, 'deploy')), context), false, 'missing decision must not allow deployment');
});

test('preflight rejects untrusted CI and missing role; manual backend recovery remains possible', () => {
  const expression = guard(job(deploy, 'preflight'));
  assert.equal(evaluate(expression, normal()), true);
  [
    (c) => { c.github.event_name = 'workflow_run'; },
    (c) => { c.github.event_name = 'push'; },
    (c) => { c.inputs.action = 'unknown'; },
    (c) => { c.github.ref = 'refs/heads/feature'; },
    (c) => { c.vars.AWS_FRONTEND_DEPLOY_ROLE_ARN = ''; },
  ].forEach((alter) => { const c = normal(); alter(c); assert.equal(evaluate(expression, c), false); });
  const manual = normal(); manual.inputs.action = 'rollback'; manual.inputs.normal_release = false; manual.needs.preflight.result = 'skipped';
  assert.equal(evaluate(expression, manual), false);
  assert.equal(evaluate(guard(job(deploy, 'deploy')), manual), true);
});

test('normal release holds shared lock through frontend; manual work waits without child deadlock', () => {
  const concurrency = (yaml) => yaml.split('\nconcurrency:\n')[1].split('\njobs:')[0];
  const parent = concurrency(deploy); const child = concurrency(frontend);
  [parent, child].forEach((block) => {
    assert.match(block, /cancel-in-progress: false/);
    assert.match(block, /queue: max/);
  });
  const group = (block) => block.match(/^  group: (.+)$/m)[1];
  assert.equal(group(parent), 'deploy-production');
  assert.equal(evaluate(group(child), normal()), 'deploy-frontend-101');
  const manual = normal(); manual.inputs.action = 'rollback'; manual.inputs.normal_release = false;
  assert.equal(evaluate(group(child), manual), group(parent));
  const childJob = job(deploy, 'frontend');
  assert.match(childJob, /needs: deploy/);
  assert.match(childJob, /uses: .\/.github\/workflows\/deploy-frontend.yml/);
  const expression = childJob.match(/    if: (.+)/)[1];
  assert.equal(evaluate(expression, normal()), true);
  const retry = normal(); retry.needs.deploy.outputs.attempt = '1';
  assert.equal(evaluate(expression, retry), false);
});

test('helper uses deployed SHA for normal calls and dispatch SHA for manual operations', () => {
  const expression = frontend.split('path: delivery\n')[1].match(/ref: (.+)/)[1];
  assert.equal(evaluate(expression, normal()), 'b'.repeat(40));
  const manual = normal(); manual.inputs.action = 'rollback'; manual.inputs.normal_release = false;
  assert.equal(evaluate(expression, manual), 'c'.repeat(40));
});

test('private caller checks out source code, not its own operations commit', () => {
  const c = normal();
  c.github.repository = 'owner/operations';
  c.inputs.source_repository = 'owner/source';
  c.inputs.controller_sha = 'd'.repeat(40);
  const checkouts = (yaml) => [...yaml.matchAll(/uses: actions\/checkout@v4\n([\s\S]*?)(?=\n      - |$)/g)].map(m => m[1]);
  for (const block of [...checkouts(deploy), ...checkouts(frontend)]) {
    assert.equal(evaluate(block.match(/repository: (.+)/)[1], c), 'owner/source');
    const direct = normal();
    assert.equal(evaluate(block.match(/repository: (.+)/)[1], direct), 'owner/repo');
  }
  const controller = job(deploy, 'preflight').match(/ref: (.+)/)[1];
  assert.equal(evaluate(controller, c), 'd'.repeat(40));
  const helper = frontend.split('path: delivery\n')[1].match(/ref: (.+)/)[1];
  assert.equal(evaluate(helper, c), 'b'.repeat(40), 'normal helper remains pinned to deployed candidate');
  c.inputs.normal_release = false;
  assert.equal(evaluate(helper, c), 'd'.repeat(40), 'manual recovery uses reviewed source controller');
  for (const name of ['source_repository', 'controller_sha']) {
    assert.match(job(deploy, 'frontend'), new RegExp(`${name}: \\$\\{\\{ inputs\\.${name} \\|\\| github\\.`));
  }
  assert.match(job(deploy, 'preflight'), /SOURCE_REPOSITORY: \$\{\{ inputs.source_repository \|\| github.repository \}\}/);
  // The private caller must still dispatch from main and satisfy all existing release guards.
  assert.equal(evaluate(guard(job(deploy, 'preflight')), c), true);
  c.github.ref = 'refs/heads/feature';
  assert.equal(evaluate(guard(job(deploy, 'preflight')), c), false);
});

test('older selected source cannot downgrade recovery Node or backend Java denylist', () => {
  const nodeFiles = [...frontend.matchAll(/node-version-file: (.+)/g)].map(match => match[1]);
  assert.deepEqual(nodeFiles, ['delivery/.nvmrc', 'delivery/.nvmrc']);
  const backend = job(deploy, 'deploy');
  const controller = backend.split('- name: Checkout deployment controller\n')[1].split('\n      - ')[0];
  assert.doesNotMatch(controller, /\n        if:/);
  assert.match(controller, /ref: \$\{\{ inputs.controller_sha \|\| github.sha \}\}/);
  const block = backend.split('- name: Block compromised intermediate certificates\n')[1].split('\n      - ')[0];
  assert.match(block, /if: steps.existing.outputs.exists == 'false'/);
  assert.match(block, /run: sh \.release-controller\/backend\/security\/update-java-blocklist.sh "\$JAVA_HOME"/);
  assert.ok(backend.indexOf(block) < backend.indexOf('- name: Set up Gradle'));
  assert.match(backend, /ref: \$\{\{ inputs.commit_sha \}\}/);
});

test('controller refs and source names fail closed before checkout and AWS access', () => {
  const blocks = [...(deploy + frontend).matchAll(/- name: Validate source and controller inputs before checkout\n[\s\S]*?run: \|\n((?:          .*\n)+)/g)];
  assert.equal(blocks.length, 3);
  for (const match of blocks) {
    const script = match[1].replace(/^          /gm, '');
    for (const [repository, sha, pass] of [
      ['', '', true], ['owner/source', 'a'.repeat(40), true],
      ['owner/source', 'main', false], ['owner/source', '', false],
      ['', 'a'.repeat(40), false], ['https://example.test/source', 'a'.repeat(40), false],
    ]) {
      const result = spawnSync(process.env.TEST_BASH || 'bash', ['--noprofile', '--norc', '-e', '-c', script], {
        env: { ...process.env, SOURCE_REPOSITORY: repository, CONTROLLER_SHA: sha, TARGET: 'ec2-arm64' }, encoding: 'utf8',
      });
      assert.equal(result.status === 0, pass, result.error?.message || `${repository} / ${sha}`);
    }
  }
});

test('reusable release and rollback reject missing target before AWS or ECR; direct legacy dispatch remains compatible', () => {
  for (const name of ['preflight', 'deploy']) {
    const block = job(deploy, name);
    const validation = block.split('- name: Validate source and controller inputs before checkout')[1].split('\n      - ')[0];
    assert.match(validation, /TARGET: \$\{\{ vars.BACKEND_DEPLOY_TARGET \}\}/);
    assert.ok(block.indexOf(validation) < block.indexOf('aws-actions/configure-aws-credentials'));
    if (name === 'deploy') assert.ok(block.indexOf(validation) < block.indexOf('aws-actions/amazon-ecr-login'));
    const script = `${validation}\n`.match(/run: \|\n((?:          .*\n)+)/)[1].replace(/^          /gm, '');
    for (const [reusable, target, pass] of [
      [true, '', false], [true, 'unknown', false], [true, 'ec2-arm64', true],
      [true, 'cohost-amd64', true], [false, '', true],
    ]) {
      const result = spawnSync(process.env.TEST_BASH || 'bash', ['--noprofile', '--norc', '-e', '-c', script], {
        env: { ...process.env, SOURCE_REPOSITORY: reusable ? 'owner/source' : '',
          CONTROLLER_SHA: reusable ? 'a'.repeat(40) : '', TARGET: target }, encoding: 'utf8',
      });
      assert.equal(result.status === 0, pass, result.error?.message || `${name}: reusable=${reusable}, target=${target}: ${result.stderr}`);
    }
  }
});

test('every public build uses checked generation metadata; recovery builds both sites at pending target SHA', () => {
  assert.match(frontend, /options: \[rebuild-public, rollback, recover\]/);
  const build = frontend.split('- name: Build the selected code with current public data')[1].split('- name: Publish')[0];
  assert.match(build, /RELEASE_SHA: \$\{\{ steps.source.outputs.code_sha \}\}/);
  assert.match(build, /node ..\/delivery\/infra\/release\/build-public.mjs/);
  assert.doesNotMatch(build, /npm run build:public/);
  assert.match(build, /if \[ "\$ACTION" != rebuild-public \]; then\s+npm run build:admin\s+npm run build:offline-player\s+node ..\/delivery\/infra\/release\/listening-artifacts.mjs packages\/offline-player\/dist listening-release\s+fi/);
  assert.match(frontend, /node delivery\/infra\/release\/frontend.mjs status/);
});

test('main never deploys automatically; release CI is available without AWS access', () => {
  assert.doesNotMatch(deploy.split('permissions:')[0], /workflow_run:|push:/);
  const ci = read('ci');
  assert.equal((ci.match(/branches: \[main, "release\/\*\*"\]/g) ?? []).length, 2);
  const preflight = job(deploy, 'preflight');
  assert.ok(preflight.indexOf('node infra/release/candidate.mjs') < preflight.indexOf('configure-aws-credentials'));
  assert.ok(preflight.indexOf('node infra/release/frontend.mjs record-candidate') < preflight.indexOf('echo "attempt='));
  assert.match(deploy, /actions: read/);
  assert.match(job(deploy, 'frontend'), /normal_release: true/);
  assert.match(frontend, /normal_release:\n        type: boolean\n        default: false/);
});

test('frontend call and standalone recovery require main and explicit actions', () => {
  const expression = guard(job(frontend, 'frontend'));
  assert.equal(evaluate(expression, normal()), true);
  for (const action of ['rebuild-public', 'rollback', 'recover']) {
    const c = normal(); c.inputs = { normal_release: false, action };
    assert.equal(evaluate(expression, c), true);
  }
  const c = normal(); c.inputs = { normal_release: false, action: 'release' };
  assert.equal(evaluate(expression, c), false);
  c.inputs.normal_release = true; c.github.ref = 'refs/heads/release/1.10';
  assert.equal(evaluate(expression, c), false);
});

test('public build assets use the selected target before canonical DNS cutover', () => {
  const c = normal();
  c.vars.PUBLIC_SITE_URL = 'https://canonical.example.test';
  c.vars.FRONTEND_BUILD_API_BASE_URL = 'https://target.example.test';
  const env = job(frontend, 'frontend').split('    env:\n')[1].split('    steps:')[0];
  const value = (name) => evaluate(env.match(new RegExp(`^      ${name}: (.+)$`, 'm'))[1], c);
  assert.equal(value('PUBLIC_SITE_URL'), c.vars.PUBLIC_SITE_URL);
  assert.equal(value('API_BASE_URL'), c.vars.FRONTEND_BUILD_API_BASE_URL);
  assert.equal(value('BUILD_ASSET_ORIGIN'), c.vars.FRONTEND_BUILD_API_BASE_URL);
});

test('frontend rollback never fetches npm; build actions retain the declared npm', () => {
  const steps = job(frontend, 'frontend').split(/\n      - /).slice(1);
  const npmSteps = steps.filter(step => /\bnpm (?:install|ci|run|exec)\b/.test(step));
  assert.ok(npmSteps.some(step => /npm install --global/.test(step)));
  assert.ok(npmSteps.some(step => /npm ci/.test(step)));
  for (const step of npmSteps) {
    const condition = step.match(/^        if: (.+)$/m)?.[1];
    assert.ok(condition, 'every npm operation needs an action guard');
    assert.equal(evaluate(condition, { github: normal().github, env: { ACTION: 'rollback' } }), false);
    for (const action of ['deploy', 'rebuild-public', 'recover']) {
      assert.equal(evaluate(condition, { github: normal().github, env: { ACTION: action } }), true, action);
    }
  }
});

test('Node-only aggregation, infrastructure and release preflight do not fetch npm', () => {
  const ci = read('ci');
  for (const block of [job(ci, 'ci-gate'), job(ci, 'iac-check'), job(deploy, 'preflight')]) {
    assert.ok(block);
    assert.doesNotMatch(block, /npm install --global/);
  }
});

test('event-driven content builds are opt-in, pinned and share the production lock', () => {
  const c = normal();
  assert.doesNotMatch(frontend, /schedule|QUIET_SECONDS/);
  c.inputs = { automatic: true, action: 'rebuild-public', normal_release: false, source_repository: 'owner/source', controller_sha: 'a'.repeat(40) };
  const expression = guard(job(frontend, 'frontend'));
  assert.equal(evaluate(expression, c), false);
  c.vars.PUBLIC_REBUILD_ENABLED = 'true';
  assert.equal(evaluate(expression, c), false);
  c.vars.PUBLIC_REBUILD_CAPTURE = 'true';
  assert.equal(evaluate(expression, c), true);
  for (const change of [{ action: 'recover' }, { action: 'rollback' }, { normal_release: true },
    { source_repository: '' }, { controller_sha: '' }]) {
    assert.equal(evaluate(expression, { ...c, inputs: { ...c.inputs, ...change } }), false);
  }
  assert.equal(evaluate(frontend.match(/^  group: (.+)$/m)[1], c), 'deploy-production');
  const steps = job(frontend, 'frontend').split(/\n      - /).slice(1);
  const check = (label, observe, confirm) => {
    const step = steps.find(s => s.startsWith('name: ' + label));
    return evaluate(step.match(/^        if: (.+)$/m)[1], { ...c, env: { ACTION: 'rebuild-public', AUTOMATIC: 'true' },
      steps: { observe: { outputs: { rebuild: observe } }, confirm: { outputs: { rebuild: confirm } } } });
  };
  assert.equal(check('Select released source', 'false'), false);
  assert.equal(check('Install selected dependencies', 'false'), false);
  assert.equal(check('Recheck the automatic target', 'true'), true);
  for (const label of ['Build the selected code', 'Publish and wait']) {
    assert.equal(check(label, 'false'), false);
    assert.equal(check(label, 'true', 'false'), false);
    assert.equal(check(label, 'true', 'true'), true);
  }
  assert.ok(frontend.indexOf('frontend.mjs confirm') > frontend.indexOf('run: npm ci'));
  assert.ok(frontend.indexOf('frontend.mjs confirm') < frontend.indexOf('build-public.mjs'));
});

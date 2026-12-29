import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync, cpSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { runInNewContext } from 'node:vm';
import { rebuildCandidate, createDelivery, filesUnder, invalidationPaths, validateManifest } from './frontend.mjs';
import { artifactFiles, buildPublic } from './build-public.mjs';
import { readContent } from './public-content.mjs';
import { createHash } from 'node:crypto';
import { listeningFiles, stageListening } from './listening-artifacts.mjs';

const codeSha = 'a'.repeat(40);
const config = { apiBaseUrl: 'https://public.example.test', publicBucket: 'public-site', adminBucket: 'admin-site', releaseBucket: 'release-records', distributionId: 'EXAMPLE123' };
const setup = () => {
  const root = mkdtempSync(join(tmpdir(), 'delivery-test-'));
  const publicRoot = join(root, 'public');
  const adminRoot = join(root, 'admin');
  mkdirSync(join(publicRoot, 'articles', 'old'), { recursive: true });
  mkdirSync(adminRoot);
  writeFileSync(join(publicRoot, 'index.html'), 'home');
  writeFileSync(join(publicRoot, '404.html'), 'missing');
  writeFileSync(join(publicRoot, 'articles', 'old', 'index.html'), 'old');
  writeFileSync(join(adminRoot, 'index.html'), 'admin');
  writeFileSync(join(adminRoot, '404.html'), 'admin missing');
  const objects = new Map();
  const archives = new Map();
  const calls = [];
  let failure = () => false;
  let generation = '11111111-1111-4111-8111-111111111111';
  const aws = (args) => {
    calls.push(args);
    if (failure(args)) throw new Error('injected transfer/invalidation failure');
    const option = (key) => args[args.indexOf(key) + 1];
    const key = option('--key');
    if (args[1] === 'get-object') {
      if (!objects.has(key)) throw Object.assign(new Error('missing'), { stderr: 'An error occurred (NoSuchKey)' });
      writeFileSync(args.at(-2), objects.get(key));
    }
    if (args[1] === 'put-object') objects.set(key, readFileSync(option('--body'), 'utf8'));
    if (args[1] === 'delete-object') objects.delete(key);
    if (args[1] === 'sync' && args[3].startsWith('s3://release-records/')) {
      const target = join(root, `archive-${archives.size}`);
      cpSync(args[2], target, { recursive: true });
      archives.set(args[3], target);
    }
    if (args[1] === 'sync' && args[2].startsWith('s3://release-records/')) cpSync(archives.get(args[2]), args[3], { recursive: true });
    if (args[1] === 'create-invalidation') {
      return JSON.stringify({ Invalidation: { Id: 'I123' } });
    }
    return '{}';
  };
  return { root, publicRoot, adminRoot, objects, archives, calls, aws,
    buildMetadata: (target = codeSha) => ({ version: 1, codeSha: target, generation, files: artifactFiles(publicRoot) }),
    generation: () => generation, update: () => { generation = '22222222-2222-4222-8222-222222222222'; },
    delivery: createDelivery(config, aws, () => generation), failWhen: (predicate) => { failure = predicate; } };
};
const ancestor = (older, newer) => older < newer; // Mock the A -> B -> C -> D history.
const deploy = (context, id = '100-1', target = codeSha) => {
  assert.equal(context.delivery.acceptNormal(target, ancestor).deploy, true);
  return context.delivery.publish({ action: 'deploy', id, codeSha: target,
    publicRoot: context.publicRoot, adminRoot: context.adminRoot, listeningRoot: context.listeningRoot, buildMetadata: context.buildMetadata(target) });
};

const addListening = (context, revision = 'a'.repeat(64)) => {
  const root = join(context.root, `listening-${revision}`);
  const shellPath = `releases/${revision}/index.html`;
  const assetPath = `releases/${revision}/assets/app.js`;
  const html = `<script src="/offline-player/${assetPath}"></script>`;
  mkdirSync(join(root, `releases/${revision}/assets`), { recursive: true });
  writeFileSync(join(root, shellPath), html);
  writeFileSync(join(root, assetPath), `// ${revision}`);
  writeFileSync(join(root, 'index.html'), html);
  const entries = [shellPath, assetPath].map((path) => ({ path,
    sha256: createHash('sha256').update(readFileSync(join(root, path))).digest('hex') }));
  writeFileSync(join(root, 'sw.js'), `const SHELL = ${JSON.stringify({ revision, entries })};\n// worker`);
  context.listeningRoot = root;
  return root;
};

test('production staging includes only verified shell entries, without preview audio or stray files', () => {
  const context = setup(); const source = addListening(context);
  mkdirSync(join(source, 'audio')); writeFileSync(join(source, 'audio', 'private.flac'), 'not a production artifact');
  mkdirSync(join(source, 'assets')); writeFileSync(join(source, 'assets', 'app.js'), 'unversioned duplicate');
  const target = join(context.root, 'staged'); stageListening(source, target);
  assert.deepEqual(filesUnder(target), listeningFiles(source));
  assert.ok(filesUnder(target).every((path) => !path.startsWith('audio/') && !path.startsWith('assets/')));
  assert.throws(() => stageListening(source, target), /empty/);
  writeFileSync(join(source, 'index.html'), 'changed entry point');
  assert.throws(() => listeningFiles(source));
});

test('listening checksum failure blocks all archive/live writes', () => {
  const context = setup(); const root = addListening(context);
  writeFileSync(join(root, `releases/${'a'.repeat(64)}/assets/app.js`), 'corrupt');
  assert.throws(() => deploy(context), /checksum/);
  assert.ok(!context.calls.some((args) => args[0] === 's3'));
});

test('listening releases are archived, immutable shells precede index and worker, and rebuild leaves them alone', () => {
  const context = setup(); addListening(context); const first = deploy(context);
  assert.equal(first.version, 4); assert.equal(first.listening.codeSha, codeSha);
  const live = context.calls.filter((args) => args[3]?.startsWith('s3://admin-site/offline-player/'));
  assert.deepEqual(live.map((args) => args[1]), ['sync', 'cp', 'cp']);
  assert.match(live[0][3], /releases\/$/); assert.ok(!live[0].includes('--delete'));
  assert.match(live[1][3], /index.html$/); assert.match(live[2][3], /sw.js$/);
  assert.ok(live[2].includes('text/javascript')); assert.ok(live[2].includes('no-cache'));
  context.calls.length = 0;
  const rebuilt = context.delivery.publish({ action: 'rebuild-public', id: '101-1', codeSha,
    publicRoot: context.publicRoot, buildMetadata: context.buildMetadata() });
  assert.deepEqual(rebuilt.listening, first.listening);
  assert.ok(!context.calls.some((args) => args.some((arg) => arg.includes('/offline-player/'))));
  addListening(context, 'b'.repeat(64)); deploy(context, '102-1', 'b'.repeat(40));
  assert.deepEqual(context.delivery.rollback({ targetId: '100-1', id: '103-1' }), first);
});

test('failed worker switch blocks normal work and recovery includes listening', () => {
  const context = setup(); addListening(context); const first = deploy(context);
  addListening(context, 'b'.repeat(64));
  context.failWhen((args) => args[1] === 'cp' && args[3]?.endsWith('/sw.js'));
  assert.throws(() => deploy(context, '101-1', 'b'.repeat(40)), /injected/);
  assert.deepEqual(JSON.parse(context.objects.get('current.json')), first);
  assert.ok(context.objects.has('pending.json'));
  assert.throws(() => context.delivery.resolveCode('rebuild-public'), /incomplete/);
  context.failWhen(() => false);
  const recovered = context.delivery.publish({ action: 'recover', id: '102-1', codeSha: 'b'.repeat(40),
    publicRoot: context.publicRoot, adminRoot: context.adminRoot, listeningRoot: context.listeningRoot,
    buildMetadata: context.buildMetadata('b'.repeat(40)) });
  assert.equal(recovered.listening.codeSha, 'b'.repeat(40));
  assert.ok(!context.objects.has('pending.json'));
});

test('rollback to a v2 release removes only the listening prefix and invalidates it', () => {
  const context = setup(); const legacy = { ...deploy(context), version: 2 }; delete legacy.listening;
  context.objects.set('manifests/100-1.json', JSON.stringify(legacy));
  addListening(context); deploy(context, '101-1', 'b'.repeat(40)); context.calls.length = 0;
  const paths = []; const aws = (args) => {
    if (args[1] === 'create-invalidation') paths.push(...JSON.parse(readFileSync(args[args.indexOf('--invalidation-batch') + 1].slice(7), 'utf8')).Paths.Items);
    return context.aws(args);
  };
  createDelivery(config, aws, context.generation).rollback({ targetId: '100-1', id: '102-1' });
  assert.deepEqual(context.calls.filter((args) => args[1] === 'rm').map((args) => args[2]), ['s3://admin-site/offline-player/']);
  assert.ok(paths.includes('/offline-player') && paths.includes('/offline-player/*'));
  assert.equal(JSON.parse(context.objects.get('current.json')).version, 4);
});

test('listening state cannot be silently ignored or belong to a different code generation', () => {
  const context = setup(); addListening(context); const record = deploy(context);
  for (const listening of [undefined, false, 0, '', { ...record.listening, codeSha: 'b'.repeat(40) }]) {
    assert.throws(() => validateManifest({ ...record, listening }));
  }
  assert.throws(() => validateManifest({ ...record, version: 2 }));
});

test('candidate evidence survives separately from delivery state and is not overwritten', () => {
  const context = setup();
  const record = { version: 1, repository: 'owner/repo', codeSha, branch: 'release/1.10',
    tag: 'v1.10.0', ciRunId: '123', ciAttempt: 2 };
  context.delivery.recordCandidate({ ...record, ignored: 'not persisted' }, '100-1', codeSha);
  assert.deepEqual(JSON.parse(context.objects.get('candidates/100-1.json')), record);
  assert.deepEqual([...context.objects.keys()], ['candidates/100-1.json']);
  assert.throws(() => context.delivery.recordCandidate(record, '100-1', codeSha), /already exists/);
  assert.throws(() => context.delivery.recordCandidate(record, '101-1', 'b'.repeat(40)));
  context.failWhen((args) => args[1] === 'put-object');
  assert.throws(() => context.delivery.recordCandidate(record, '101-1', codeSha), /injected/);
  assert.ok(!context.objects.has('candidates/101-1.json'));
});

test('redeployment and rollback use retained artifacts without consulting a deleted release branch', () => {
  const context = setup();
  const first = deploy(context);
  deploy(context, '101-1');
  deploy(context, '102-1', 'b'.repeat(40));
  assert.deepEqual(context.delivery.rollback({ targetId: '100-1', id: '103-1' }), first);
  assert.equal(JSON.parse(context.objects.get('last-normal.json')).codeSha, 'b'.repeat(40));
});

test('both error pages are required before archives or live writes', () => {
  for (const site of ['public', 'admin']) {
    const context = setup();
    rmSync(join(context[`${site}Root`], '404.html'));
    assert.throws(() => deploy(context), new RegExp(`Missing ${site} 404.html`));
    assert.ok(!context.calls.some((args) => args[1] === 'sync'));
    assert.ok(!context.objects.has('pending.json'));
  }
});

test('rollback cannot remove the admin error document by restoring an older archive', () => {
  const context = setup();
  const record = deploy(context);
  record.admin.files = record.admin.files.filter((file) => file.path !== '404.html');
  context.objects.set('manifests/100-1.json', JSON.stringify(record));
  context.calls.length = 0;
  assert.throws(() => context.delivery.rollback({ targetId: '100-1', id: '102-1' }), /Archived admin has no 404.html/);
  assert.ok(!context.calls.some((args) => args[1] === 'sync'));
});

test('preflight accepts first deployment and completed state without writes', () => {
  const context = setup();
  assert.equal(context.delivery.preflight(), null);
  const current = deploy(context);
  context.calls.length = 0;
  assert.deepEqual(context.delivery.preflight(), current);
  assert.ok(context.calls.every((args) => args[1] === 'get-object'));
});

test('preflight refuses pending, access errors and malformed current', () => {
  const context = setup();
  context.objects.set('pending.json', JSON.stringify({ id: '101-1' }));
  assert.throws(() => context.delivery.preflight(), /incomplete/);
  assert.ok(context.calls.every((args) => args[1] === 'get-object'));
  context.objects.delete('pending.json');
  context.objects.set('current.json', '{broken');
  assert.throws(() => context.delivery.preflight(), SyntaxError);
  const denied = createDelivery(config, () => { throw Object.assign(new Error('denied'), { stderr: '(AccessDenied)' }); });
  assert.throws(() => denied.preflight(), /denied/);
});

test('first deploy archives both builds; records current only after invalidation completes', () => {
  const context = setup();
  deploy(context);
  const live = context.calls.filter((args) => args[1] === 'sync' && !args[3].startsWith('s3://release-records/'));
  assert.deepEqual([...new Set(live.map((args) => args[3]))], ['s3://public-site/', 's3://admin-site/admin/']);
  const pending = context.calls.findIndex((args) => args[1] === 'put-object' && args.includes('pending.json'));
  assert.ok(pending < context.calls.indexOf(live[0]));
  const current = context.calls.findIndex((args) => args[1] === 'put-object' && args.includes('current.json'));
  assert.ok(context.calls.findIndex((args) => args[1] === 'wait') < current);
  assert.ok(!context.objects.has('pending.json'));
  assert.equal(JSON.parse(context.objects.get('current.json')).public.codeSha, codeSha);
});

test('content rebuild uses deployed SHA, removes withdrawn HTML and does not deploy admin', () => {
  const context = setup();
  const previous = deploy(context);
  assert.equal(context.delivery.resolveCode('rebuild-public', 'b'.repeat(40)), codeSha);
  context.calls.length = 0;
  rmSync(join(context.publicRoot, 'articles'), { recursive: true });
  const result = context.delivery.publish({ action: 'rebuild-public', id: '101-1', codeSha, publicRoot: context.publicRoot,
    buildMetadata: context.buildMetadata() });
  assert.deepEqual(result.admin, previous.admin);
  assert.ok(!context.calls.some((args) => args.some((value) => value.includes('s3://admin-site'))));
  assert.ok(context.calls.some((args) => args.includes('--delete') && args.includes('s3://public-site/')));
  const paths = invalidationPaths([previous.public, result.public], 'public');
  assert.ok(paths.includes('/articles/old/') && paths.includes('/articles/old') && paths.includes('/articles/old/index.html'));
  assert.ok(!paths.some((path) => path === '/*' || path.startsWith('/admin') || path.startsWith('/assets')));
  assert.throws(() => context.delivery.publish({ action: 'rebuild-public', id: '102-1', codeSha: 'b'.repeat(40), publicRoot: context.publicRoot }), /currently deployed/);
});

test('invalidation failure leaves previous SHA and blocks rebuild until artifact rollback', () => {
  const context = setup();
  const original = deploy(context);
  context.failWhen((args) => args[1] === 'wait');
  assert.throws(() => deploy(context, '102-1', 'b'.repeat(40)));
  assert.deepEqual(JSON.parse(context.objects.get('current.json')), original);
  assert.ok(context.objects.has('pending.json'));
  assert.throws(() => context.delivery.resolveCode('rebuild-public'), /incomplete/);
  context.failWhen(() => false);
  context.delivery.rollback({ targetId: '100-1', id: '103-1' });
  assert.deepEqual(JSON.parse(context.objects.get('current.json')), original);
  assert.ok(!context.objects.has('pending.json'));
});

test('copy failure never advances current and rollback checks archive bytes before any live write', () => {
  const context = setup();
  const original = deploy(context);
  context.failWhen((args) => args[1] === 'sync' && args.includes('s3://admin-site/admin/'));
  assert.throws(() => deploy(context, '104-1'));
  assert.deepEqual(JSON.parse(context.objects.get('current.json')), original);
  context.failWhen(() => false);
  writeFileSync(join(context.archives.get('s3://release-records/releases/100-1/public/'), 'index.html'), 'corrupt');
  context.calls.length = 0;
  assert.throws(() => context.delivery.rollback({ targetId: '100-1', id: '105-1' }), /checksum/);
  assert.ok(!context.calls.some((args) => args[1] === 'sync' && args[3].startsWith('s3://')));
});

test('missing build, missing initial release, reused ID and overlapping live buckets are rejected', () => {
  const context = setup();
  assert.throws(() => context.delivery.resolveCode('rebuild-public'), /No published/);
  rmSync(join(context.adminRoot, 'index.html'));
  assert.throws(() => deploy(context));
  assert.ok(!context.calls.some((args) => args[1] === 'sync' || (args[1] === 'put-object' && !args.includes('last-normal.json'))));
  writeFileSync(join(context.adminRoot, 'index.html'), 'admin');
  deploy(context);
  assert.throws(() => deploy(context), /already exists/);
  assert.throws(() => createDelivery({ ...config, releaseBucket: config.publicBucket }), /must differ/);
});

test('access errors are not treated as first deploy; unsafe archive paths are rejected', () => {
  const delivery = createDelivery(config, () => { throw Object.assign(new Error('denied'), { stderr: '(AccessDenied)' }); });
  assert.throws(() => delivery.resolveCode('deploy', codeSha), /denied/);
  const context = setup();
  const record = deploy(context);
  record.public.files[0].path = '../outside';
  assert.throws(() => validateManifest(record));
  assert.deepEqual(filesUnder(context.adminRoot), ['404.html', 'index.html']);
});

// Feed decisions from real release-state transitions into the actual workflow guards.
const normalJobs = (decision, { action = 'release', preflight = 'success', backendResult = 'success',
  preflightAttempt = '1', backendAttempt = '1' } = {}) => {
  const workflow = readFileSync(new URL('../../.github/workflows/deploy.yml', import.meta.url), 'utf8');
  const block = (name) => workflow.split(`\n  ${name}:\n`)[1].split(/\n  [\w-]+:\n/)[0];
  const context = { cancelled: () => false,
    inputs: { action },
    github: { ref: 'refs/heads/main', event_name: 'workflow_dispatch', repository: 'owner/repo', run_attempt: '1',
      event: { workflow_run: { conclusion: 'success', head_branch: 'main', event: 'push', head_repository: { full_name: 'owner/repo' } } } },
    vars: { AWS_DEPLOY_ROLE_ARN: 'backend-role' },
    needs: { preflight: { result: preflight, outputs: { deploy: String(decision.deploy), attempt: preflightAttempt } },
      deploy: { result: 'skipped', outputs: { attempt: backendAttempt } } } };
  const evaluate = (expression) => runInNewContext(expression.replace(/^\$\{\{\s*|\s*\}\}$/g, ''), context);
  const backend = evaluate(block('deploy').match(/    if: >-\n((?:      .*(?:\n|$))+)/)[1].trim());
  context.needs.deploy.result = backend ? backendResult : 'skipped';
  return { backend, frontend: evaluate(block('frontend').match(/    if: (.+)/)[1]) };
};

test('backend failure, skipped validation and earlier attempts cannot release frontend; rollback stays backend-only', () => {
  for (const preflight of ['failure', 'cancelled', 'skipped']) {
    assert.deepEqual(normalJobs({ deploy: true }, { preflight }), { backend: false, frontend: false });
  }
  assert.deepEqual(normalJobs({ deploy: true }, { preflightAttempt: '0' }), { backend: false, frontend: false });
  for (const backendResult of ['failure', 'cancelled', 'skipped']) {
    assert.deepEqual(normalJobs({ deploy: true }, { backendResult }), { backend: true, frontend: false });
  }
  assert.deepEqual(normalJobs({ deploy: true }, { backendAttempt: '0' }), { backend: true, frontend: false });
  assert.deepEqual(normalJobs({ deploy: true }, { action: 'rollback', preflight: 'skipped' }),
    { backend: true, frontend: false });
});

test('normal C then frontend rollback A retains watermark C: late B skips both jobs, D advances', () => {
  const context = setup();
  const c = 'c'.repeat(40); const b = 'b'.repeat(40); const d = 'd'.repeat(40);
  const original = deploy(context);
  deploy(context, '101-1', c);
  const watermark = context.objects.get('last-normal.json');
  context.delivery.rollback({ targetId: '100-1', id: '102-1' });
  assert.deepEqual(JSON.parse(context.objects.get('current.json')), original);
  assert.equal(context.objects.get('last-normal.json'), watermark);
  // Rebuilding the rolled-back public must not lower the watermark either.
  context.delivery.publish({ action: 'rebuild-public', id: '103-1', codeSha, publicRoot: context.publicRoot,
    buildMetadata: context.buildMetadata() });
  assert.equal(context.objects.get('last-normal.json'), watermark);
  const before = new Map(context.objects);
  context.calls.length = 0;
  const stale = context.delivery.acceptNormal(b, ancestor);
  assert.deepEqual(normalJobs(stale), { backend: false, frontend: false });
  assert.deepEqual(context.objects, before);
  assert.ok(context.calls.every((args) => args[1] === 'get-object'));
  const forward = context.delivery.acceptNormal(d, ancestor);
  assert.deepEqual(normalJobs(forward), { backend: true, frontend: true });
  assert.equal(JSON.parse(context.objects.get('last-normal.json')).codeSha, d);
});

test('accepted C survives backend failure before any frontend record; B cannot become an initial deployment', () => {
  const context = setup();
  const c = 'c'.repeat(40); const b = 'b'.repeat(40);
  assert.equal(context.delivery.acceptNormal(c, ancestor).deploy, true);
  assert.equal(context.objects.has('current.json'), false);
  assert.equal(context.objects.has('pending.json'), false);
  const restarted = createDelivery(config, context.aws);
  assert.deepEqual(normalJobs(restarted.acceptNormal(b, ancestor)), { backend: false, frontend: false });
  assert.equal(restarted.acceptNormal(c, ancestor).deploy, true, 'same accepted SHA remains retryable');
});

test('failed frontend C and rollback A preserve C even though current never reached C', () => {
  const context = setup();
  deploy(context);
  const c = 'c'.repeat(40);
  context.failWhen((args) => args[1] === 'wait');
  assert.throws(() => deploy(context, '101-1', c), /injected/);
  assert.equal(JSON.parse(context.objects.get('last-normal.json')).codeSha, c);
  context.failWhen(() => false);
  context.delivery.rollback({ targetId: '100-1', id: '102-1' });
  assert.equal(JSON.parse(context.objects.get('current.json')).public.codeSha, codeSha);
  assert.equal(context.objects.has('pending.json'), false);
  assert.deepEqual(normalJobs(context.delivery.acceptNormal('b'.repeat(40), ancestor)), { backend: false, frontend: false });
});

test('watermark read/write errors block acceptance; missing or corrupt state never falls back to active SHA', () => {
  const context = setup();
  context.failWhen((args) => args[1] === 'put-object' && args.includes('last-normal.json'));
  assert.throws(() => context.delivery.acceptNormal(codeSha, ancestor), /injected/);
  assert.equal(context.objects.size, 0);
  context.failWhen(() => false);
  deploy(context);
  context.failWhen((args) => args[1] === 'get-object' && args.includes('last-normal.json'));
  assert.throws(() => context.delivery.acceptNormal(codeSha, ancestor), /injected/);
  context.failWhen(() => false);
  context.objects.delete('last-normal.json');
  assert.throws(() => context.delivery.acceptNormal('b'.repeat(40), ancestor), /watermark is missing/);
  context.objects.set('last-normal.json', '{broken');
  assert.throws(() => context.delivery.acceptNormal(codeSha, ancestor), SyntaxError);
  context.objects.set('last-normal.json', JSON.stringify({ version: 2, codeSha }));
  assert.throws(() => context.delivery.acceptNormal(codeSha, ancestor), /Invalid normal/);
  context.objects.set('last-normal.json', JSON.stringify({ version: 1, codeSha: 'invalid' }));
  assert.throws(() => context.delivery.acceptNormal(codeSha, ancestor));
});

test('normal build and publish require accepted SHA, and inconsistent active generations fail closed', () => {
  const context = setup();
  assert.throws(() => context.delivery.resolveCode('deploy', codeSha), /accepted watermark/);
  assert.throws(() => context.delivery.publish({ action: 'deploy', id: '100-1', codeSha,
    publicRoot: context.publicRoot, adminRoot: context.adminRoot }), /accepted watermark/);
  const record = deploy(context);
  assert.throws(() => context.delivery.resolveCode('deploy', 'b'.repeat(40)), /accepted watermark/);
  const inconsistent = { ...record, admin: { ...record.admin, codeSha: 'b'.repeat(40) } };
  context.objects.set('current.json', JSON.stringify(inconsistent));
  assert.throws(() => context.delivery.acceptNormal('c'.repeat(40), ancestor), /generations differ/);
  context.objects.set('current.json', JSON.stringify(record));
  context.objects.set('last-normal.json', JSON.stringify({ version: 1, codeSha: '0'.repeat(40) }));
  assert.throws(() => context.delivery.acceptNormal('c'.repeat(40), ancestor), /outside normal/);
});

const rebuild = (context, id = '101-1', metadata = context.buildMetadata()) => context.delivery.publish({
  action: 'rebuild-public', id, codeSha, publicRoot: context.publicRoot, buildMetadata: metadata,
});
const liveWrites = (context) => context.calls.filter((args) => args[1] === 'sync' && /^s3:\/\/(public-site|admin-site)\//.test(args[3]));

test('saved generation and delivered generation differ after editing, then converge after rebuild', () => {
  const context = setup();
  assert.deepEqual(context.delivery.status(), { savedGeneration: context.generation(), deliveredGeneration: null,
    codeSha: null, pending: false, needsRebuild: true });
  const current = deploy(context);
  assert.equal(context.delivery.status().needsRebuild, false);
  context.update();
  const status = context.delivery.status();
  assert.equal(status.deliveredGeneration, current.public.generation);
  assert.equal(status.savedGeneration, context.generation());
  assert.equal(status.needsRebuild, true);
  const result = rebuild(context);
  assert.equal(result.public.generation, context.generation());
  assert.equal(context.delivery.status().needsRebuild, false);
});

test('edit after SSG rejects obsolete files before archives or live writes; no pending is created', () => {
  const context = setup(); deploy(context);
  const metadata = context.buildMetadata(); context.update(); context.calls.length = 0;
  assert.throws(() => rebuild(context, '101-1', metadata), /changed since SSG/);
  assert.equal(context.objects.has('pending.json'), false);
  assert.equal(context.calls.some((args) => args[1] === 'sync'), false);
});

test('missing metadata, altered bytes and wrong source SHA cannot claim a checked generation', () => {
  const context = setup(); deploy(context);
  const metadata = context.buildMetadata();
  writeFileSync(join(context.publicRoot, 'index.html'), 'tampered');
  assert.throws(() => rebuild(context, '101-1', metadata), /artifacts differ/);
  assert.throws(() => rebuild(context, '101-1', { ...context.buildMetadata(), codeSha: 'b'.repeat(40) }), /Build code differs/);
  assert.throws(() => rebuild(context, '101-1', {}), /Missing public build/);
  assert.equal(context.objects.has('pending.json'), false);
});

test('edit during archive fails the final pre-copy check without changing current or live buckets', () => {
  const context = setup(); const current = deploy(context); context.calls.length = 0;
  context.failWhen((args) => {
    if (args[1] === 'sync' && args[3].startsWith('s3://release-records/')) context.update();
    return false;
  });
  assert.throws(() => rebuild(context), /Public data changed/);
  assert.equal(liveWrites(context).length, 0);
  assert.equal(context.objects.has('pending.json'), false);
  assert.deepEqual(JSON.parse(context.objects.get('current.json')), current);
});

test('edit during delivery leaves pending, rejects obsolete rollback and recovers with current data', () => {
  const context = setup(); const current = deploy(context);
  writeFileSync(join(context.publicRoot, 'new.html'), 'new page');
  context.failWhen((args) => { if (args[1] === 'wait') context.update(); return false; });
  assert.throws(() => rebuild(context), /Public data changed/);
  assert.deepEqual(JSON.parse(context.objects.get('current.json')), current);
  assert.equal(context.delivery.status().pending, true);
  assert.equal(context.delivery.status().needsRebuild, true);
  assert.throws(() => context.delivery.resolveCode('rebuild-public'), /incomplete/);
  context.calls.length = 0;
  assert.throws(() => context.delivery.rollback({ targetId: '100-1', id: '102-1' }), /obsolete/);
  assert.equal(liveWrites(context).length, 0);
  assert.equal(context.delivery.resolveCode('recover'), codeSha);
  context.failWhen(() => false);
  rmSync(join(context.publicRoot, 'new.html')); rmSync(join(context.publicRoot, 'articles'), { recursive: true });
  const invalidations = [];
  context.failWhen((args) => {
    if (args[1] === 'create-invalidation') invalidations.push(...JSON.parse(readFileSync(args[args.indexOf('--invalidation-batch') + 1].slice(7))).Paths.Items);
    return false;
  });
  context.delivery.publish({ action: 'recover', id: '103-1', codeSha, publicRoot: context.publicRoot,
    adminRoot: context.adminRoot, buildMetadata: context.buildMetadata() });
  assert.ok(invalidations.includes('/new.html') && invalidations.includes('/articles/old/'));
  assert.equal(context.objects.has('pending.json'), false);
  assert.equal(context.delivery.status().needsRebuild, false);
});

test('initial incomplete deployment can be rebuilt after data changes without an older current record', () => {
  const context = setup(); context.failWhen((args) => args[1] === 'wait');
  assert.throws(() => deploy(context), /injected/);
  context.update(); context.failWhen(() => false);
  assert.equal(context.objects.has('current.json'), false);
  assert.equal(context.delivery.resolveCode('recover'), codeSha);
  context.delivery.publish({ action: 'recover', id: '101-1', codeSha, publicRoot: context.publicRoot,
    adminRoot: context.adminRoot, buildMetadata: context.buildMetadata() });
  assert.equal(context.delivery.status().needsRebuild, false);
});

test('legacy manifests remain readable for migration but cannot be restored as generation-checked content', () => {
  const context = setup(); const current = deploy(context);
  const legacy = { ...current, version: 1, public: { ...current.public } }; delete legacy.public.generation;
  delete legacy.listening;
  context.objects.set('current.json', JSON.stringify(legacy));
  context.objects.set('manifests/90-1.json', JSON.stringify(legacy));
  assert.equal(context.delivery.status().needsRebuild, true);
  assert.equal(context.delivery.resolveCode('rebuild-public'), codeSha);
  context.calls.length = 0;
  assert.throws(() => context.delivery.rollback({ targetId: '90-1', id: '101-1' }), /Legacy/);
  assert.equal(liveWrites(context).length, 0);
  assert.equal(rebuild(context).version, 4);
});

test('unavailable generation API fails closed before copy and after invalidation', () => {
  const context = setup(); deploy(context);
  const unavailable = createDelivery(config, context.aws, () => { throw new Error('generation API unavailable'); });
  context.calls.length = 0;
  assert.throws(() => unavailable.rollback({ targetId: '100-1', id: '101-1' }), /API unavailable/);
  assert.equal(liveWrites(context).length, 0);
  let online = true;
  const interrupted = createDelivery(config, context.aws, () => {
    assert.ok(online, 'generation API unavailable'); return context.generation();
  });
  context.failWhen((args) => { if (args[1] === 'wait') online = false; return false; });
  assert.throws(() => interrupted.publish({ action: 'rebuild-public', id: '102-1', codeSha,
    publicRoot: context.publicRoot, buildMetadata: context.buildMetadata() }), /API unavailable/);
  assert.equal(context.objects.has('pending.json'), true);
});

test('repeated failed recovery retains all earlier possibly cached paths for final invalidation', () => {
  const context = setup();
  context.failWhen((args) => args[1] === 'wait');
  assert.throws(() => deploy(context));
  rmSync(join(context.publicRoot, 'articles'), { recursive: true });
  writeFileSync(join(context.publicRoot, 'middle.html'), 'middle');
  assert.throws(() => context.delivery.publish({ action: 'recover', id: '101-1', codeSha,
    publicRoot: context.publicRoot, adminRoot: context.adminRoot, buildMetadata: context.buildMetadata() }));
  rmSync(join(context.publicRoot, 'middle.html'));
  const paths = [];
  context.failWhen((args) => {
    if (args[1] === 'create-invalidation') paths.push(...JSON.parse(readFileSync(args[args.indexOf('--invalidation-batch') + 1].slice(7))).Paths.Items);
    return false;
  });
  context.delivery.publish({ action: 'recover', id: '102-1', codeSha,
    publicRoot: context.publicRoot, adminRoot: context.adminRoot, buildMetadata: context.buildMetadata() });
  assert.ok(paths.includes('/articles/old/') && paths.includes('/middle.html'));
});

test('automatic selection requires a baseline and stable generation under the lock', async () => {
  const context = setup();
  const { status, observe } = context.delivery;
  assert.equal(await observe(), null);
  deploy(context);
  assert.equal(await observe(), null);
  context.update();
  await assert.rejects(observe(), /baseline/);
  const candidate = rebuildCandidate(status());
  assert.deepEqual(candidate, { codeSha, generation: context.generation() });
  assert.equal(rebuildCandidate({ ...status(), savedGeneration: '33333333-3333-4333-8333-333333333333' }, candidate), null);
  assert.equal(rebuildCandidate({ ...status(), codeSha: 'b'.repeat(40) }, candidate), null);
  assert.deepEqual(rebuildCandidate(status(), candidate), candidate);
  rebuild(context);
  assert.equal(await observe(), null);
  context.objects.set('pending.json', JSON.stringify({ id: '101-1' }));
  await assert.rejects(observe(), /manual recovery/);
  const before = liveWrites(context).length;
  await assert.rejects(buildPublic({
    codeSha, publicRoot: context.publicRoot, metadataPath: join(context.root, 'build.json'),
    generation: context.generation, expectedGeneration: '33333333-3333-4333-8333-333333333333',
    build: async () => assert.fail('must not start SSG'),
  }), /Another edit/);
  assert.equal(liveWrites(context).length, before);
});

test('the delivery lock checks public content again, including delayed events after a draft', async () => {
  const context = setup();
  const request = async url => Response.json(url.pathname.endsWith('generation')
    ? { generation: context.generation() } : { items: [], page: 0, totalPages: 0 },
  { headers: { 'Cache-Control': 'no-store' } });
  const metadata = context.buildMetadata;
  let content = { hash: 'b'.repeat(64), events: [] };
  context.buildMetadata = target => ({ ...metadata(target), content });
  deploy(context);
  context.update();
  assert.deepEqual(await context.delivery.observe(request), { codeSha, generation: context.generation() });
  content = await readContent(config.apiBaseUrl, request);
  rebuild(context);
  assert.equal(await context.delivery.observe(request), null);
  const afterDraft = createDelivery(config, context.aws, () => '33333333-3333-4333-8333-333333333333');
  assert.equal(await afterDraft.observe(async (url, opts) => url.pathname.endsWith('generation')
    ? Response.json({ generation: '33333333-3333-4333-8333-333333333333' }, { headers: { 'Cache-Control': 'no-store' } })
    : request(url, opts)), null);
});

test('a failed transfer and rollback keep the alias reserved without publishing a withdrawn name', () => {
  const context = setup();
  const { delivery, publicRoot, calls } = context;
  const owner = '00000000-0000-4000-8000-000000000001';
  const other = '00000000-0000-4000-8000-000000000002';
  const initial = deploy(context);
  const publish = (id, album) => delivery.publish({ action: 'rebuild-public', id, codeSha,
    publicRoot, redirects: { albums: album, articles: {} }, buildMetadata: context.buildMetadata() });
  const aliases = { [owner]: 'demo-1' };
  assert.throws(() => publish('101-1', aliases), /Missing redirect/);
  for (const path of [owner, 'demo-1']) {
    const directory = join(publicRoot, 'albums', path);
    mkdirSync(directory, { recursive: true });
    writeFileSync(join(directory, 'index.html'), path === owner ? '<meta content="0;url=/albums/demo-1/">' : 'test');
  }
  context.failWhen(args => args.includes('public-slug=demo-1'));
  assert.throws(() => publish('102-1', aliases), /injected/);
  assert.deepEqual(delivery.routeHistory().albums, aliases);
  context.failWhen(() => false);
  delivery.rollback({ targetId: initial.public.releaseId, id: '103-1' });
  assert.deepEqual(delivery.routeHistory().albums, aliases);
  assert.throws(() => publish('104-1', { [other]: 'demo-1' }), /reassignment/);
  assert.throws(() => publish('105-1', { [owner]: 'changed' }), /reassignment/);
  publish('106-1', aliases);
  const reused = publish('107-1', aliases);
  assert.equal(calls.filter(args => args.includes('public-slug=demo-1')).length, 2);
  assert.equal(reused.version, 4);
  assert.throws(() => validateManifest({ ...reused, routeHistory: undefined }), /Missing route/);
  assert.throws(() => validateManifest({ ...reused, routeHistory: { albums: {}, articles: {} } }));
  delivery.rollback({ targetId: '107-1', id: '107-2' });
  assert.equal(calls.filter(args => args.includes('public-slug=demo-1')).length, 3);
  rmSync(join(publicRoot, 'albums'), { recursive: true });
  const withdrawn = publish('108-1', {});
  assert.deepEqual(withdrawn.routeHistory.albums, aliases);
  assert.deepEqual(withdrawn.public.redirects.albums, {});
  const sync = calls.filter(args => args.includes('--delete')).at(-1);
  assert.ok(!sync.includes('albums/' + owner + '/index.html'));
});

test('a change of listed dates reserves both names and restores only the live redirect', () => {
  const context = setup();
  const { delivery, publicRoot, calls } = context;
  deploy(context);
  const article = '00000000-0000-4000-8000-000000000001';
  const publish = (id, slug) => {
    for (const name of [article, slug]) {
      const directory = join(publicRoot, 'articles', name);
      mkdirSync(directory, { recursive: true });
      writeFileSync(join(directory, 'index.html'), name === article ? '<meta content="0;url=/articles/' + slug + '/">' : 'article');
    }
    return delivery.publish({ action: 'rebuild-public', id, codeSha, publicRoot,
      redirects: { albums: {}, articles: { [article]: slug } }, buildMetadata: context.buildMetadata() });
  };
  const first = '音市-2026-05-01';
  const second = '音市-2026-05-02';
  const before = publish('101-1', first);
  rmSync(join(publicRoot, 'articles', first), { recursive: true });
  const after = publish('102-1', second);
  assert.deepEqual(after.routeHistory.articles, { [article + ':' + first]: first, [article + ':' + second]: second });
  assert.ok(calls.some(args => args.includes('public-slug=' + encodeURIComponent(second))));
  const paths = invalidationPaths([before.public, after.public], 'public');
  for (const slug of [first, second]) assert.ok(paths.includes('/articles/' + encodeURIComponent(slug) + '/'));
  const replacement = '別催事-2026-05-02';
  rmSync(join(publicRoot, 'articles', second), { recursive: true });
  const switched = publish('103-1', replacement);
  assert.deepEqual(delivery.routeHistory().articles, { ...after.routeHistory.articles, [article + ':' + replacement]: replacement });
  const restored = delivery.rollback({ targetId: '101-1', id: '104-1' });
  assert.deepEqual(restored.routeHistory, switched.routeHistory);
  assert.deepEqual(restored.public.redirects.articles, { [article]: first });
});

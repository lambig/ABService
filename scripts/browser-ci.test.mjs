import assert from 'node:assert/strict';
import test from 'node:test';
import { mkdtempSync, readFileSync, writeFileSync, existsSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { browserSelection } from './browser-policy.mjs';
import { runBrowser, browserArgs, checkListedScenarios, shardArguments, shardHasTests } from './browser-ci.mjs';

test('scenario paths become literal CLI filters without shell interpolation', () => {
  assert.deepEqual(browserArgs('player', { player: ['packages/player/e2e/changed.spec.ts'] }), ['e2e/changed\\.spec\\.ts$']);
  assert.deepEqual(browserArgs('player', { player: 'all' }), []);
  for (const file of ['../other.spec.ts', 'packages/player/e2e/../other.spec.ts', 'packages/player/e2e/bad\n.spec.ts']) {
    assert.throws(() => browserArgs('player', { player: [file] }));
  }
  assert.throws(() => browserArgs('player', { player: [] }));
});
test('every selected file must contain a collected scenario; zero matches cannot pass', () => {
  const selected = ['e2e/src/specs/new.spec.ts'];
  checkListedScenarios(selected, { suites: [{ suites: [{ file: 'new.spec.ts', specs: [{}] }] }] });
  assert.throws(() => checkListedScenarios(selected, { suites: [] }), /not collected/);
  assert.throws(() => checkListedScenarios(selected, { suites: [{ file: 'other.spec.ts', specs: [{}] }] }));
  assert.throws(() => checkListedScenarios(selected, { errors: [{}], suites: [] }), /could not collect/);
});

test('only an isolated offline-player shard can accept an empty partition of a nonempty selection', () => {
  const full = { suites: [{ specs: [{ tests: [{}] }] }] };
  const empty = { suites: [] };
  assert.deepEqual(shardArguments('offline-player', '1/2'), ['--shard=1/2']);
  assert.deepEqual(shardArguments('offline-player', '2/2'), ['--shard=2/2']);
  assert.deepEqual(shardArguments('player', undefined), []);
  for (const shard of ['', '0/2', '3/2', '1/3', '1/2 --pass-with-no-tests']) {
    assert.throws(() => shardArguments('offline-player', shard));
  }
  assert.throws(() => shardArguments('player', '1/2'));
  assert.equal(shardHasTests(full, full), true);
  assert.equal(shardHasTests(full, empty), false);
  assert.throws(() => shardHasTests(empty, empty));
  assert.throws(() => shardHasTests(full, { errors: [{}] }));
  assert.throws(() => shardHasTests({ ...full, errors: [{}] }, empty));
});

test('selection reaches the child runner and retains evidence for single, multiple, unknown and empty shards', t => {
  const cwd = mkdtempSync(join(tmpdir(), 'browser-contract-'));
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  const cli = join(cwd, 'fixture.mjs');
  // Only the external test engine is synthetic; selection, collection, execution
  // and shard evidence use the production runner and real child processes.
  writeFileSync(cli, `
    import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
    const input = JSON.parse(readFileSync('input.json'));
    const args = process.argv.slice(2);
    if (args.includes('--list')) {
      const files = args.includes('--shard=2/2') ? [] : input.files;
      console.log(JSON.stringify({ suites: files.map(file => ({ file, specs: [{ tests: [{}] }] })) }));
    } else {
      mkdirSync('test-results', { recursive: true });
      writeFileSync('test-results/result.json', JSON.stringify({ args, status: 'passed' }));
      // A successful test without screenshots still produces its result artifact.
    }
  `);
  const workspace = { name: 'player', location: 'packages/player', scripts: { 'test:browser': 'test' }, abservice: { ciTracks: ['listening'] } };
  for (const files of [
    ['packages/player/e2e/no-image.spec.ts'],
    ['packages/player/e2e/no-image.spec.ts', 'packages/player/e2e/unregistered.spec.ts'],
    ['unclassified/config.json'],
  ]) {
    const plan = browserSelection({ event: 'pull_request', ref: 'refs/pull/1/merge', files, workspaces: [workspace] });
    writeFileSync(join(cwd, 'input.json'), JSON.stringify({ files: plan.player === 'all' ? ['e2e/fallback.spec.ts'] : plan.player.map(file => file.replace('packages/player/', '')) }));
    runBrowser({ id: 'player', plan, cwd, cli });
    const artifact = JSON.parse(readFileSync(join(cwd, 'test-results/result.json')));
    assert.equal(artifact.status, 'passed');
    assert.deepEqual(artifact.args, ['test', ...browserArgs('player', plan)]);
  }
  // Old manifests remain accepted all the way through execution, not only selection.
  const legacy = /* workspace-fixture: legacy - verify downstream fallback for old manifests */ { ...workspace, abservice: undefined };
  const legacyPlan = browserSelection({ event: 'pull_request', ref: 'refs/pull/1/merge', files: ['packages/player/src/new.ts'], workspaces: [legacy] });
  assert.equal(legacyPlan.player, 'all');
  runBrowser({ id: 'player', plan: legacyPlan, cwd, cli });
  assert.deepEqual(JSON.parse(readFileSync(join(cwd, 'test-results/result.json'))).args, ['test']);
  rmSync(join(cwd, 'test-results'), { recursive: true });
  writeFileSync(join(cwd, 'input.json'), JSON.stringify({ files: ['e2e/fallback.spec.ts'] }));
  runBrowser({ id: 'offline-player', plan: { 'offline-player': 'all' }, shard: '2/2', cwd, cli });
  assert.deepEqual(JSON.parse(readFileSync(join(cwd, 'test-results/ci-shard.json'))), { shard: '2/2', selectedTests: 1, assignedTests: 0, execution: 'empty' });
  assert.equal(existsSync(join(cwd, 'test-results/result.json')), false);
  runBrowser({ id: 'offline-player', plan: { 'offline-player': 'all' }, shard: '1/2', cwd, cli });
  assert.equal(JSON.parse(readFileSync(join(cwd, 'test-results/ci-shard.json'))).execution, 'passed');
  writeFileSync(join(cwd, 'input.json'), JSON.stringify({ files: [] }));
  assert.throws(() => runBrowser({ id: 'player', plan: { player: 'all' }, cwd, cli }), /must collect tests/);
});

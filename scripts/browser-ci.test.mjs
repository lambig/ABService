import assert from 'node:assert/strict';
import test from 'node:test';
import { browserArgs, checkListedScenarios, shardArguments, shardHasTests } from './browser-ci.mjs';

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

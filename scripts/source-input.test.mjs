import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { sourceInput } from './source-input.mjs';

test('fixed source operations reject movable refs and keep commit, PR and worktree comparisons distinct', t => {
  const root = mkdtempSync(join(tmpdir(), 'source-input-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const git = (...args) => execFileSync('git', ['-C', root, ...args], { encoding: 'utf8' }).trim();
  git('init', '--quiet', '-b', 'main');
  git('config', 'user.name', 'Fixture'); git('config', 'user.email', 'fixture@example.test');
  git('config', 'commit.gpgsign', 'false'); git('config', 'core.autocrlf', 'false');
  mkdirSync(join(root, 'frontend-public'));
  writeFileSync(join(root, 'frontend-public/page.txt'), 'base\n');
  const commit = () => { git('add', '.'); git('commit', '--quiet', '-m', 'fixture'); return git('rev-parse', 'HEAD'); };
  const base = commit();
  git('checkout', '--quiet', '-b', 'candidate');
  writeFileSync(join(root, 'frontend-public/page.txt'), 'candidate\n');
  const candidate = commit();
  git('checkout', '--quiet', 'main');
  writeFileSync(join(root, 'independent.txt'), 'main only');
  const main = commit();
  const source = sourceInput(root);
  source.assertAncestry(base, candidate);
  assert.deepEqual(source.changedPaths(base, candidate), ['frontend-public/page.txt']);
  assert.deepEqual(source.changedPaths(main, candidate, { mergeBase: true }), ['frontend-public/page.txt']);
  assert.deepEqual(source.changedPaths(main, candidate), ['frontend-public/page.txt', 'independent.txt']);
  git('config', 'diff.external', 'must-not-be-executed');
  git('config', 'diff.ignoreSubmodules', 'all');
  assert.deepEqual(source.changedPaths(base, candidate), ['frontend-public/page.txt']);
  assert.throws(() => source.assertTrackedMatch(candidate, ['frontend-public']));
  for (const ref of ['HEAD', '--help', base.slice(0, 8), `${base}~1`]) {
    assert.throws(() => source.changedPaths(ref, candidate), /full lowercase/);
    assert.throws(() => source.archiveFrontend(ref, join(root, 'unused.tar')), /full lowercase/);
  }
});

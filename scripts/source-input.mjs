import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';

const revision = value => assert.match(value ?? '', /^[a-f0-9]{40}$/, 'Use a full lowercase Git object ID');
const diffOptions = ['--no-ext-diff', '--no-textconv', '--no-renames', '--ignore-submodules=none'];

// Fixed operations keep local Git configuration and worktree contents out of source selection.
export function sourceInput(repository) {
  const git = (...args) => execFileSync('git', ['--no-replace-objects', '-C', repository, ...args], {
    encoding: 'utf8', maxBuffer: 32 * 1024 * 1024, stdio: ['ignore', 'pipe', 'pipe'],
  });
  return {
    assertAncestry(base, candidate) {
      revision(base); revision(candidate);
      assert.equal(git('rev-parse', '--is-shallow-repository').trim(), 'false', 'Fetch complete history before planning');
      for (const commit of [base, candidate]) assert.equal(git('cat-file', '-t', commit).trim(), 'commit');
      git('merge-base', '--is-ancestor', base, candidate);
    },
    changedPaths(base, candidate, { mergeBase = false } = {}) {
      revision(base); revision(candidate);
      return git('diff', ...diffOptions, '--name-only', '-z',
        ...(mergeBase ? [`${base}...${candidate}`] : [base, candidate]), '--').split('\0').filter(Boolean);
    },
    tree(candidate) {
      revision(candidate);
      return git('ls-tree', '-r', '-z', '--full-tree', candidate);
    },
    blob(oid) {
      revision(oid);
      return git('cat-file', 'blob', oid);
    },
    assertTrackedMatch(candidate, paths) {
      revision(candidate);
      assert.ok(paths.length > 0 && paths.every(path => /^[\w./-]+$/.test(path) && !path.startsWith('-')));
      git('diff', ...diffOptions, '--exit-code', candidate, '--', ...paths);
    },
    archiveFrontend(candidate, archive) {
      revision(candidate);
      git('archive', '--format=tar', `--output=${archive}`, `${candidate}:frontend-public`);
    },
  };
}

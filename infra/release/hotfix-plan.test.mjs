import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import { planHotfix } from './hotfix-plan.mjs';
import { jobs } from '../../scripts/ci-policy.mjs';

const cli = fileURLToPath(new URL('./hotfix-plan.mjs', import.meta.url));
const fixture = (t) => {
  const repository = mkdtempSync(join(tmpdir(), 'hotfix-plan-'));
  t.after(() => rmSync(repository, { recursive: true, force: true }));
  const git = (...args) => execFileSync('git', ['-C', repository, ...args], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
  const put = (file, value) => {
    mkdirSync(dirname(join(repository, file)), { recursive: true });
    writeFileSync(join(repository, file), typeof value === 'string' ? value : JSON.stringify(value));
  };
  git('init', '-b', 'main');
  git('config', 'user.name', 'Test');
  git('config', 'user.email', 'test@example.test');
  git('config', 'commit.gpgsign', 'false');
  const workspaces = ['frontend-public', 'frontend-admin', 'e2e', 'packages/*'];
  const members = {
    'frontend-public': { name: 'public', dependencies: { shared: '*' } },
    'frontend-admin': { name: 'admin', dependencies: { shared: '*' } },
    e2e: { name: 'e2e' },
    'packages/markup': { name: 'shared' },
    'packages/offline-player': { name: 'offline', scripts: { 'test:browser': 'never execute' }, dependencies: { shared: '*' } },
  };
  const packages = { '': { workspaces } };
  put('package.json', { workspaces });
  for (const [location, manifest] of Object.entries(members)) {
    put(location + '/package.json', { ...manifest, abservice: { ciTracks: [location === 'packages/offline-player' ? 'listening' : 'application'] } });
    packages['node_modules/' + manifest.name] = { link: true, resolved: location };
  }
  put('package-lock.json', { packages });
  // Keep this candidate inventory fixed so new repository scenarios cannot mask
  // a regression in the planner-to-classifier connection with an 'all' fallback.
  const specs = [
    'albums', 'articles', 'card-covers', 'color-scheme', 'font-loading', 'footer',
    'home', 'markup-parity', 'navigation', 'page-kind', 'responsive',
    'security-headers', 'site-content-output', 'site-marks', 'smoke', 'static-404',
    'article-layout-preview', 'admin-audio-entry', 'admin-album-external-audios',
    'admin-album-form', 'admin-album-recovery', 'admin-album-results', 'admin-album-sections',
    'admin-album-tracks', 'admin-article-form', 'admin-editor-recovery',
    'admin-external-audio-preview', 'admin-markdown-assistance', 'admin-sessions', 'admin-distributions',
    'admin-site-contents', 'admin-album-pagination', 'admin-albums', 'admin-articles',
  ];
  for (const spec of specs) put(`e2e/src/specs/${spec}.spec.ts`, '// fixture only');
  put('frontend-public/src/page.ts', 'old');
  put('backend/runtime.java', 'old');
  const commit = () => { git('add', '.'); git('commit', '-m', 'fixture'); return git('rev-parse', 'HEAD'); };
  const base = commit();
  const plan = (candidate, override = {}) => planHotfix({ repository, base, candidate, ...override });
  return { repository, git, put, commit, base, plan };
};

test('public hotfix uses the supplied production tree, not current main or dirty files', (t) => {
  const f = fixture(t);
  f.put('frontend-public/src/page.ts', 'fix');
  const candidate = f.commit();
  f.put('backend/runtime.java', 'unrelated main');
  f.commit();
  f.put('package.json', 'invalid uncommitted JSON');
  const before = f.git('status', '--porcelain');
  const plan = f.plan(candidate);
  assert.equal(plan.base, f.base);
  assert.equal(plan.candidate, candidate);
  assert.equal(plan.kind, 'hotfix-check-plan');
  assert.deepEqual(plan.files, ['frontend-public/src/page.ts']);
  assert.deepEqual(plan.affectedJobs, ['frontend-check', 'e2e']);
  assert.ok(plan.remainingJobs.includes('backend-check'));
  assert.ok(Array.isArray(plan.browserPlan.e2e));
  assert.equal(plan.browserPlan.e2e.length, 17);
  assert.ok(plan.browserPlan.e2e.includes('e2e/src/specs/article-layout-preview.spec.ts'));
  assert.ok(!plan.browserPlan.e2e.includes('e2e/src/specs/admin-sessions.spec.ts'));
  assert.ok(!plan.browserPlan.e2e.includes('e2e/src/specs/admin-distributions.spec.ts'));
  assert.equal(plan.jobReasons['backend-check'], 'frontend files do not change this job input');
  assert.ok(Object.values(plan.policy).every((hash) => /^[a-f0-9]{64}$/.test(hash)));
  assert.equal(f.git('status', '--porcelain'), before);
  const output = JSON.parse(execFileSync(process.execPath, [cli, f.repository, f.base, candidate], { encoding: 'utf8' }));
  assert.deepEqual(output, plan);
});

test('candidate manifests without ownership keep both workspace tracks', (t) => {
  const f = fixture(t);
  f.put('frontend-public/package.json', { name: 'public', dependencies: { shared: '*' } });
  const base = f.commit();
  f.put('frontend-public/src/page.ts', 'fix');
  const plan = f.plan(f.commit(), { base });
  assert.deepEqual(plan.affectedJobs, ['frontend-check', 'e2e', 'listening-check']);
  assert.ok(plan.remainingJobs.includes('iac-check'));
});

test('an unclassified candidate scenario retains the full browser suite', (t) => {
  const f = fixture(t);
  f.put('e2e/src/specs/new-public-observer.spec.ts', '// candidate inventory gap');
  const base = f.commit();
  f.put('frontend-public/src/page.ts', 'fix');
  const plan = f.plan(f.commit(), { base });
  assert.equal(plan.browserPlan.e2e, 'all');
  assert.ok(plan.affectedJobs.includes('e2e'));
});

test('candidate ownership declarations are validated before returning a hotfix plan', (t) => {
  const f = fixture(t);
  f.put('frontend-public/package.json', { name: 'public', abservice: { ciTracks: ['unknown'] } });
  assert.throws(() => f.plan(f.commit()), /Invalid abservice.ciTracks/);
});

test('deleted paths and both sides of renames remain in the production delta', (t) => {
  const f = fixture(t);
  f.git('mv', 'frontend-public/src/page.ts', 'frontend-public/src/new-page.ts');
  f.git('rm', 'e2e/src/specs/article-layout-preview.spec.ts');
  const plan = f.plan(f.commit());
  assert.deepEqual(plan.files, ['e2e/src/specs/article-layout-preview.spec.ts', 'frontend-public/src/new-page.ts', 'frontend-public/src/page.ts']);
  assert.equal(plan.browserPlan.e2e, 'all');
});

test('candidate dependency graph expands to browser consumers without running candidate code', (t) => {
  const f = fixture(t);
  f.put('scripts/ci-policy.mjs', 'throw new Error("candidate code must not execute")');
  const base = f.commit();
  f.put('packages/markup/render.ts', 'fix');
  const plan = f.plan(f.commit(), { base });
  assert.ok(plan.affectedJobs.includes('backend-check'));
  assert.ok(plan.affectedJobs.includes('offline-player-browser'));
  assert.equal(plan.browserPlan.e2e, 'all');
  assert.equal(plan.browserPlan['offline-player'], 'all');
});

for (const file of ['scripts/ci-policy.mjs', '.github/workflows/ci.yml', 'unknown/config.toml']) {
  test('unclassified or selection/dependency changes retain all checks: ' + file, (t) => {
    const f = fixture(t);
    f.put(file, 'changed');
    const plan = f.plan(f.commit());
    assert.deepEqual(plan.affectedJobs, Object.keys(jobs));
    assert.deepEqual(plan.remainingJobs, []);
    assert.ok(Object.values(plan.browserPlan).every((mode) => mode === 'all'));
  });
}

test('custom generator configuration is read from candidate objects, not the worktree', (t) => {
  const f = fixture(t);
  f.put('frontend-public/redocly.yaml', 'fixture');
  const base = f.commit();
  f.put('frontend-public/src/page.ts', 'fix');
  const candidate = f.commit();
  f.git('checkout', f.base);
  assert.ok(f.plan(candidate, { base }).affectedJobs.includes('api-types-check'));
});

test('invalid references, non-commits, unrelated ancestry and unchanged trees are rejected', (t) => {
  const f = fixture(t);
  assert.throws(() => f.plan(f.base), /no changes/);
  f.put('frontend-public/src/page.ts', 'fix');
  const candidate = f.commit();
  for (const base of ['main', f.base.slice(0, 8), '0'.repeat(40), f.base + '\n', f.git('rev-parse', f.base + '^{tree}')]) {
    assert.throws(() => f.plan(candidate, { base }));
  }
  f.git('checkout', '-b', 'divergent', f.base);
  f.put('backend/runtime.java', 'other');
  const divergent = f.commit();
  assert.throws(() => f.plan(candidate, { base: divergent }));
  assert.throws(() => f.plan(f.base, { base: candidate }));
  f.git('commit', '--allow-empty', '-m', 'same tree');
  assert.throws(() => f.plan(f.git('rev-parse', 'HEAD'), { base: divergent }), /no changes/);
});

test('malformed or unsynchronised candidate membership fails instead of dropping checks', (t) => {
  const f = fixture(t);
  for (const [file, content] of [
    ['package.json', '{'],
    ['package.json', { workspaces: ['packages/**'] }],
    ['package-lock.json', { packages: { '': { workspaces: [] } } }],
    ['frontend-public/package.json', { name: 'unlinked' }],
    ['frontend-public/package.json', { name: 'public', dependencies: ['shared'] }],
  ]) {
    f.git('reset', '--hard', f.base);
    f.put(file, content);
    assert.throws(() => f.plan(f.commit()));
  }
});

test('a shallow repository cannot substitute an incomplete ancestry check', (t) => {
  const f = fixture(t);
  f.put('frontend-public/src/page.ts', 'fix');
  const candidate = f.commit();
  const shallow = join(f.repository, 'shallow');
  f.git('clone', '--depth=1', 'file://' + f.repository.replaceAll('\\', '/'), shallow);
  assert.throws(() => f.plan(candidate, { repository: shallow }), /complete history/);
});

test('root dependency metadata runs every workspace check while IaC remains independent', (t) => {
  const f = fixture(t);
  const root = JSON.parse(readFileSync(join(f.repository, 'package.json'), 'utf8'));
  f.put('package.json', { ...root, version: '2.0.0' });
  const plan = f.plan(f.commit());
  assert.deepEqual(plan.affectedJobs, Object.keys(jobs).filter((job) => job !== 'iac-check'));
  assert.deepEqual(plan.remainingJobs, ['iac-check']);
  assert.ok(Object.values(plan.browserPlan).every((mode) => mode === 'all'));
});

test('missing declared workspace and symlink manifests are rejected', (t) => {
  const f = fixture(t);
  f.git('rm', 'frontend-public/package.json');
  assert.throws(() => f.plan(f.commit()), /Missing candidate workspace/);
  f.git('reset', '--hard', f.base);
  // Git plumbing creates the symlink tree entry without requiring OS symlink permissions.
  const blob = f.git('hash-object', '-w', '--stdin');
  f.git('update-index', '--cacheinfo', '120000,' + blob + ',frontend-public/package.json');
  f.git('commit', '-m', 'symlink fixture');
  assert.throws(() => f.plan(f.git('rev-parse', 'HEAD')), /regular JSON/);
});

test('submodule updates cannot be hidden by local config or dirty .gitmodules', (t) => {
  const f = fixture(t);
  const modules = '[submodule "fixture"]\n\tpath = vendor/fixture\n\turl = https://example.test/fixture.git\n';
  f.put('.gitmodules', modules);
  f.git('add', '.gitmodules');
  f.git('update-index', '--add', '--cacheinfo', '160000,' + f.base + ',vendor/fixture');
  f.git('commit', '-m', 'base gitlink');
  const base = f.git('rev-parse', 'HEAD');
  f.git('update-index', '--cacheinfo', '160000,' + base + ',vendor/fixture');
  f.put('frontend-public/src/page.ts', 'fix');
  f.git('add', 'frontend-public/src/page.ts');
  f.git('commit', '-m', 'candidate gitlink and frontend');
  const candidate = f.git('rev-parse', 'HEAD');
  const check = () => {
    const plan = f.plan(candidate, { base });
    assert.deepEqual(plan.files, ['frontend-public/src/page.ts', 'vendor/fixture']);
    assert.deepEqual(plan.affectedJobs, Object.keys(jobs));
  };
  check();
  f.git('config', 'diff.ignoreSubmodules', 'all');
  check();
  f.git('config', '--unset', 'diff.ignoreSubmodules');
  f.git('config', 'submodule.fixture.ignore', 'all');
  check();
  f.git('config', '--unset', 'submodule.fixture.ignore');
  f.put('.gitmodules', modules + '\tignore = all\n');
  check();
});

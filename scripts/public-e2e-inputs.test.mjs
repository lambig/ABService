import assert from 'node:assert/strict';
import { readdirSync } from 'node:fs';
import test from 'node:test';
import { publicFrontendSpecs } from './public-e2e-inputs.mjs';
import { browserSelection } from './browser-policy.mjs';

const present = readdirSync(new URL('../e2e/src/specs/', import.meta.url), { recursive: true })
  .filter((file) => file.endsWith('.spec.ts')).map((file) => `e2e/src/specs/${file.replaceAll('\\', '/')}`);
const selected = publicFrontendSpecs(present);
const workspaces = [
  { name: 'public', location: 'frontend-public', dependencies: { shared: '*' } },
  { name: 'admin', location: 'frontend-admin', dependencies: { shared: '*' } },
  { name: 'shared', location: 'packages/markup' },
  { name: 'e2e', location: 'e2e' },
];
const select = (files, extra = {}) => browserSelection({ event: 'pull_request',
  ref: 'refs/pull/1/merge', files, workspaces, e2eSpecs: present, ...extra });

test('public edits retain all public observers and the admin/public parity scenario', () => {
  assert.ok(Array.isArray(selected));
  assert.equal(selected.length, 17);
  for (const name of ['font-loading', 'markup-parity', 'site-content-output', 'static-404', 'article-layout-preview']) {
    assert.ok(selected.includes(`e2e/src/specs/${name}.spec.ts`), name);
  }
  assert.ok(!selected.includes('e2e/src/specs/admin-album-form.spec.ts'));
  assert.deepEqual(select(['frontend-public/src/lib/api/http.ts', 'frontend-public/src/lib/api/http.test.ts',
    'docs/DECISIONS.md']).e2e, selected);
});

test('classification gaps and changed shared inputs fall back to the complete E2E suite', () => {
  for (const inventory of [undefined, [], [...present, 'e2e/src/specs/new.spec.ts'], present.slice(1),
    [...present.slice(1), present[1]], present.map((file, i) => i ? file : 'e2e/src/specs/nested/new.spec.ts')]) {
    assert.equal(select(['frontend-public/src/page.astro'], { e2eSpecs: inventory }).e2e, 'all');
  }
  for (const file of ['frontend-admin/src/page.astro', 'packages/markup/src/index.ts',
    'frontend-public/package.json', 'package-lock.json', 'scripts/ci-policy.mjs',
    'e2e/src/support/worker.ts', 'e2e/playwright.config.ts', 'backend/src/main/Endpoint.java']) {
    assert.equal(select(['frontend-public/src/page.astro', file]).e2e, 'all', file);
  }
  for (const event of ['schedule', 'workflow_dispatch']) {
    assert.equal(select(['frontend-public/src/page.astro'], { event }).e2e, 'all');
  }
  assert.equal(select(['frontend-public/src/page.astro'], { event: 'push', ref: 'refs/heads/release/1.12' }).e2e, 'all');
});

test('changed scenarios keep their exact selection and main retains its existing browser policy', () => {
  const file = 'e2e/src/specs/admin-album-form.spec.ts';
  assert.deepEqual(select([file]).e2e, [file]);
  assert.deepEqual(select(['frontend-public/src/page.astro'], { event: 'push', ref: 'refs/heads/main' }).e2e, []);
});

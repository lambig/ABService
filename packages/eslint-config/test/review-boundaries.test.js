import { Linter, ESLint } from 'eslint';
import { fileURLToPath } from 'node:url';
import { describe, expect, test } from 'vitest';
import { reviewPlugin } from '../rules/review-boundaries.js';

const check = (rule, source, options = []) => new Linter().verify(source, [{
  plugins: { review: reviewPlugin }, rules: { [`review/${rule}`]: ['error', ...options] },
}]);

describe('fixed source boundary', () => {
  test.each([
    "import { execFileSync } from 'node:child_process'; execFileSync('git', ['diff']);",
    "import { execFileSync as run } from 'child_process'; run('git', ['archive']);",
    "import { spawn } from 'node:child_process'; spawn(command, []);",
    "import * as child from 'node:child_process'; child.execFileSync('npm', []);",
    "import { execFileSync } from 'node:child_process'; const alias = execFileSync; alias('git', []);",
    "const child = await import('node:child_process');",
    "const child = require('node:child_process');",
    "import { cp as copy } from 'node:fs/promises'; copy(source, target, { recursive: true });",
    "import * as fs from 'node:fs'; fs.cpSync(source, target);",
    "import { copyFileSync } from 'node:fs'; copyFileSync(source, target);",
  ])('rejects uncontrolled commands: %s', source => {
    expect(check('external-command', source, [['npm']])).not.toHaveLength(0);
  });
  test('permits fixed commands and sourceInput operations', () => {
    expect(check('external-command', "import { execFileSync as run } from 'node:child_process'; run('npm', ['--version']);", [['npm']])).toEqual([]);
    expect(check('external-command', "const require = condition => { if (!condition) throw Error(); }; require(true);")).toEqual([]);
    expect(check('external-command', "import { sourceInput } from '../source-input.mjs'; sourceInput(repo).changedPaths(base, head);")).toEqual([]);
  });
});

describe('URL identity boundary', () => {
  test.each([
    'row.url === expected.url', 'row.url !== expected.url.split("#")[0]',
    'page.url() === request.url', 'pageUrl === documentUrl',
    'const left = row.url; const right = expected.url; left === right',
  ])('rejects raw comparison: %s', source => {
    expect(check('url-identity', source)).not.toHaveLength(0);
  });
  test.each([
    'matchesDocumentUrl(row.url, expected.url)', 'samePageUrl(actual.url, expected.url)',
    'sameRequestUrl(previous.url, request.url)', 'url.origin === targetOrigin',
    'import.meta.url === fileUrl',
  ])('permits a selected identity or non-page comparison: %s', source => {
    expect(check('url-identity', source)).toEqual([]);
  });
});

test('site contents use the request-scoped API, including renamed imports', () => {
  for (const source of [
    "import { listSiteContents } from '$lib/api/client';",
    "import { listSiteContents as load } from '../api/client';",
    "import * as api from '$lib/api/client';",
    "const api = await import('$lib/api/client');",
    "export { listSiteContents as get } from '$lib/api/client';",
    "export * from '$lib/api/client';",
  ]) expect(check('site-contents', source)).not.toHaveLength(0);
  expect(check('site-contents', "import { showsArtistName } from '$lib/site/site';")).toEqual([]);
  expect(check('site-contents', "import { cardCover } from '$lib/api/card-cover';")).toEqual([]);
});

test('current workspace ownership cannot silently become a legacy fixture', () => {
  for (const value of ['{}', 'null', 'undefined'])
    expect(check('workspace-ownership', `const fixture = { name: 'x', location: 'packages/x', abservice: ${value} };`)).not.toHaveLength(0);
  expect(check('workspace-ownership', "const fixture = { name: 'x', location: 'packages/x' };")).not.toHaveLength(0);
  expect(check('workspace-ownership', "const fixture = { ...base, abservice: undefined };")).not.toHaveLength(0);
  expect(check('workspace-ownership', "const fixture = { name: 'x', location: 'packages/x', abservice: { ciTracks: ['application'] } };")).toEqual([]);
  expect(check('workspace-ownership', "const fixture = /* workspace-fixture: legacy - verify fallback for old manifests */ { name: 'x', location: 'packages/x' };")).toEqual([]);
  expect(check('workspace-ownership', "const fixture = /* workspace-fixture: legacy */ { name: 'x', location: 'packages/x' };")).not.toHaveLength(0);
});

describe('review regressions through the actual script configuration', () => {
  const cwd = fileURLToPath(new URL('../../../', import.meta.url));
  const eslint = new ESLint({ cwd, overrideConfigFile: 'scripts/eslint.config.mjs' });
  test.each([
    ['external-command', 'scripts/research/build-memory-source.mjs', "import { promises as fs } from 'node:fs'; await fs.cp(source, target, { recursive: true });"],
    ['external-command', 'scripts/research/build-memory-source.mjs', "import { default as fs } from 'node:fs'; fs.cpSync(source, target, { recursive: true });"],
    ['external-command', 'scripts/research/build-memory-source.mjs', "import { createRequire as loader } from 'node:module'; const load = loader(import.meta.url); load('node:fs').cpSync(source, target);"],
    ['url-identity', 'scripts/research/public-display.mjs', 'rows.some(({ url }) => url === expected)'],
    ['url-identity', 'scripts/research/public-display.mjs', "const same = ({ url: actual }, { url: expected }) => actual.split('#', 1)[0] === expected.split('#', 1)[0]"],
    ['url-identity', 'scripts/research/public-display.mjs', 'function same({ metrics: { href: actual } } = {}) { return actual === expected; }'],
    ['url-identity', 'scripts/research/public-display.mjs', "direct.metrics.url.split('#', 1)[0] === linked.metrics.url.split('#', 1)[0]"],
    ['url-identity', 'scripts/research/public-display.mjs', 'const { url: actual } = row; const { url: expected } = sample; actual === expected'],
    ['url-identity', 'scripts/research/public-display.mjs', 'const { metrics: { url: actual } } = row; actual.slice(0, 3) === expected.url.slice(0, 3)'],
    ['workspace-ownership', 'scripts/ci-policy.test.mjs', "const fixture = { name: 'x', location: 'packages/x', abservice: { ciTracks: undefined } };"],
  ])('rejects %s through %s: %s', async (rule, filePath, source) => {
    const result = await eslint.lintText(source, { filePath });
    expect(result.flatMap(file => file.messages.map(message => message.ruleId))).toContain(`review/${rule}`);
  });
  test.each([
    ['scripts/research/build-memory-source.mjs', "import { readFile } from 'node:fs/promises'; await readFile(source);"],
    ['scripts/research/public-display.mjs', 'samePageUrl(row.url, sample.url) === true'],
    ['scripts/research/public-display.mjs', 'const same = ({ url: actual }, { url: expected }) => samePageUrl(actual, expected)'],
    ['scripts/research/public-display.mjs', 'rows.some(({ origin }) => origin === expectedOrigin)'],
    ['scripts/research/public-display.mjs', "row.url.startsWith('https:') === true"],
    ['scripts/research/public-display.mjs', 'url.origin === targetOrigin'],
    ['scripts/research/public-display.mjs', 'const { origin } = pageUrl; origin === targetOrigin'],
    ['scripts/ci-policy.test.mjs', "const fixture = /* workspace-fixture: legacy - test missing nested ownership */ { name: 'x', location: 'packages/x', abservice: { ciTracks: undefined } };"],
  ])('permits intended use through %s: %s', async (filePath, source) => {
    expect((await eslint.lintText(source, { filePath })).flatMap(file => file.messages)).toEqual([]);
  });
});

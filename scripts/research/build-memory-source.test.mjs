import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdir, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { exportFrontend } from './build-memory-source.mjs';

test('the named tree is identical with untracked middleware and generated images present', async () => {
  const root = await mkdtemp(join(tmpdir(), 'build-memory-source-'));
  try {
    const repo = join(root, 'repo');
    await mkdir(join(repo, 'frontend-public/src'), { recursive: true });
    await mkdir(join(repo, 'frontend-public/public'));
    const git = (...args) => execFileSync('git', ['-C', repo, ...args], { encoding: 'utf8' }).trim();
    git('init', '--quiet');
    await writeFile(join(repo, 'frontend-public/src/page.ts'), 'export const title = "Committed";\n');
    await writeFile(join(repo, 'frontend-public/public/robots.txt'), 'User-agent: *\n');
    await writeFile(join(repo, '.gitignore'), 'frontend-public/public/og-default.png\n');
    git('add', '.');
    // A tree object is sufficient; no commit identity or global Git configuration is needed.
    const revision = git('write-tree');
    const clean = join(root, 'clean');
    await exportFrontend(repo, revision, clean);
    await writeFile(join(repo, 'frontend-public/src/middleware.ts'), 'throw new Error("Untracked middleware must not run");\n');
    await writeFile(join(repo, 'frontend-public/public/og-default.png'), 'Generated image sentinel');
    const dirty = join(root, 'dirty');
    await exportFrontend(repo, revision, dirty);
    const files = async directory => (await readdir(directory, { recursive: true, withFileTypes: true }))
      .filter(entry => entry.isFile()).map(entry => join(entry.parentPath, entry.name).slice(directory.length + 1).replaceAll('\\', '/')).sort();
    const names = await files(clean);
    assert.deepEqual(names, ['public/robots.txt', 'src/page.ts']);
    assert.deepEqual(await files(dirty), names);
    for (const name of names) assert.deepEqual(await readFile(join(dirty, name)), await readFile(join(clean, name)));
    assert.match(await readFile(join(repo, 'frontend-public/src/middleware.ts'), 'utf8'), /Untracked middleware/);
    assert.equal(await readFile(join(repo, 'frontend-public/public/og-default.png'), 'utf8'), 'Generated image sentinel');
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

import { execFileSync } from 'node:child_process';
import { mkdir, mkdtemp, rm } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { sourceInput } from '../source-input.mjs';

// Export the named tree, never untracked or generated working-tree files.
export async function exportFrontend(repo, revision, destination) {
  await mkdir(destination);
  const temporary = await mkdtemp(join(dirname(destination), '.source-archive-'));
  try {
    const archive = join(temporary, 'frontend.tar');
    sourceInput(repo).archiveFrontend(revision, archive);
    execFileSync('tar', ['-xf', archive, '-C', destination]);
  } finally {
    await rm(temporary, { recursive: true, force: true });
  }
}

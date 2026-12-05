import { execFileSync } from 'node:child_process';
import { mkdir, mkdtemp, rm } from 'node:fs/promises';
import { dirname, join } from 'node:path';

// Export the named tree, never untracked or generated working-tree files.
export async function exportFrontend(repo, revision, destination) {
  await mkdir(destination);
  const temporary = await mkdtemp(join(dirname(destination), '.source-archive-'));
  try {
    const archive = join(temporary, 'frontend.tar');
    execFileSync('git', ['-C', repo, 'archive', '--format=tar', `--output=${archive}`, `${revision}:frontend-public`]);
    execFileSync('tar', ['-xf', archive, '-C', destination]);
  } finally {
    await rm(temporary, { recursive: true, force: true });
  }
}

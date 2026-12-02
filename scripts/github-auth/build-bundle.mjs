import { cpSync, existsSync, mkdirSync } from 'node:fs';
import { resolve, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';

const source = fileURLToPath(new URL('.', import.meta.url));
const root = fileURLToPath(new URL('../../', import.meta.url));
const destination = resolve(process.argv[2]);
if (existsSync(destination)) throw new Error('Bundle destination must be new.');
mkdirSync(destination, { recursive: true });
for (const name of ['issuer.mjs', 'protocol.mjs', 'policy.mjs', 'package.json', 'package-lock.json']) cpSync(join(source, name), join(destination, name));
cpSync(join(root, '.npmrc'), join(destination, '.npmrc'));
const result = spawnSync('npm', ['ci', '--omit=dev', '--ignore-scripts', '--no-audit', '--no-fund'], {
  cwd: destination, stdio: 'inherit', env: { ...process.env, npm_config_update_notifier: 'false' },
});
if (result.status !== 0) throw new Error('Bundle dependency installation failed.');
// ZIP this directory with issuer.mjs at the archive root. It contains no key/config.

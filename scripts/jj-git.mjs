#!/usr/bin/env node
// JJ 0.47.1 passes --no-verify to Git. Restore the installed pre-push check.
import { spawnSync } from 'node:child_process';
import { dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
const args = process.argv.slice(2);
const pushing = args.includes('push');
const checked = pushing ? args.filter((arg) => arg !== '--no-verify') : args;
const auth = [];
const env = { ...process.env };
if (process.env.AB_AUTH_SOCKET) {
  const { clientConfig } = await import('./github-auth/client.mjs');
  const { repository } = clientConfig();
  const helper = fileURLToPath(new URL('./github-auth/credential-helper.mjs', import.meta.url));
  const quoted = "'" + helper.replaceAll("'", "'\\''") + "'";
  auth.push('-c', `url.https://github.com/${repository}.git.insteadOf=git@github.com:${repository}.git`,
    '-c', `url.https://github.com/${repository}.git.insteadOf=ssh://git@github.com/${repository}.git`,
    '-c', 'credential.helper=', '-c', `credential.helper=!node ${quoted}`, '-c', 'credential.useHttpPath=true');
  // GIT_CURL_VERBOSE=0 still enables HTTP diagnostics. Remove trace inputs instead.
  for (const key of Object.keys(env)) {
    if (key === 'GIT_CURL_VERBOSE' || key.startsWith('GIT_TRACE')) delete env[key];
  }
  env.GIT_TERMINAL_PROMPT = '0';
  env.GCM_INTERACTIVE = 'never';
}
const result = spawnSync('/usr/bin/git', [
  ...auth,
  ...(pushing ? ['-c', `core.hooksPath=${dirname(fileURLToPath(import.meta.url))}`] : []),
  ...checked,
], { stdio: 'inherit', env });
if (result.error) console.error(result.error.message);
process.exitCode = result.status ?? 1;

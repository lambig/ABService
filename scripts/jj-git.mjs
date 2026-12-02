#!/usr/bin/env node
// JJ 0.47.1 passes --no-verify to Git. Restore the installed pre-push check.
import { spawnSync } from 'node:child_process';
import { dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
const args = process.argv.slice(2);
const pushing = args.includes('push');
const checked = pushing ? args.filter((arg) => arg !== '--no-verify') : args;
const auth = [];
if (process.env.AB_AUTH_SOCKET) {
  const { clientConfig } = await import('./github-auth/client.mjs');
  const { repository } = clientConfig();
  const helper = fileURLToPath(new URL('./github-auth/credential-helper.mjs', import.meta.url));
  const quoted = "'" + helper.replaceAll("'", "'\\''") + "'";
  auth.push('-c', `url.https://github.com/${repository}.git.insteadOf=git@github.com:${repository}.git`,
    '-c', `url.https://github.com/${repository}.git.insteadOf=ssh://git@github.com/${repository}.git`,
    '-c', 'credential.helper=', '-c', `credential.helper=!node ${quoted}`, '-c', 'credential.useHttpPath=true');
}
const result = spawnSync('/usr/bin/git', [
  ...auth,
  ...(pushing ? ['-c', `core.hooksPath=${dirname(fileURLToPath(import.meta.url))}`] : []),
  ...checked,
], { stdio: 'inherit', env: { ...process.env, ...(process.env.AB_AUTH_SOCKET ? {
  GIT_TERMINAL_PROMPT: '0', GCM_INTERACTIVE: 'never', GIT_TRACE: '0', GIT_TRACE_CURL: '0',
  GIT_CURL_VERBOSE: '0', GIT_TRACE_PACKET: '0', GIT_TRACE2: '0', GIT_TRACE2_EVENT: '0', GIT_TRACE2_PERF: '0',
} : {}) } });
if (result.error) console.error(result.error.message);
process.exitCode = result.status ?? 1;

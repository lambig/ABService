#!/usr/bin/env node
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { clientConfig, getToken, rejectToken } from './client.mjs';

export function credentialTarget(text, repository) {
  const values = new Map();
  for (const line of text.split('\n')) {
    if (!line) continue;
    const at = line.indexOf('=');
    if (at <= 0 || values.has(line.slice(0, at)) || /\r/.test(line)) throw new Error('CREDENTIAL_TARGET_DENIED');
    values.set(line.slice(0, at), line.slice(at + 1));
  }
  const path = values.get('path');
  if (values.get('protocol') !== 'https' || values.get('host') !== 'github.com' ||
      (path !== repository && path !== `${repository}.git`)) throw new Error('CREDENTIAL_TARGET_DENIED');
  return true;
}
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    const config = clientConfig();
    let input = '';
    for await (const chunk of process.stdin) { input += chunk; if (input.length > 16384) throw new Error(); }
    credentialTarget(input, config.repository);
    const operation = process.argv[2];
    if (operation === 'get') process.stdout.write(`username=x-access-token\npassword=${await getToken(config.gitPurpose, config)}\n\n`);
    else if (operation === 'erase') await rejectToken(config.gitPurpose, config);
    else if (operation !== 'store') throw new Error();
  } catch { console.error('GIT_AUTH_DENIED'); process.exitCode = 1; }
}

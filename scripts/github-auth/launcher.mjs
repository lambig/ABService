import { spawn } from 'node:child_process';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { socketRequest } from './relay.mjs';
import { readTrustedConfig } from './trusted-config.mjs';
import { requireTrialOpen, trialDeadline } from './policy.mjs';

export function classifyFailure(stderr, timedOut = false) {
  if (/SSO.*(?:expired|invalid|not found)|Token has expired|Error loading SSO Token|InvalidGrantException|UnauthorizedException|AccessDenied|InvalidClientTokenId|ExpiredToken|refresh.*failed/i.test(stderr)) return 'AUTH_REQUIRED';
  if (timedOut || /Could not connect to.*endpoint|connect timeout|read timeout|connection.*(?:closed|reset)|EndpointConnection|ServiceUnavailable|Throttl|RequestTimeout|InternalFailure|InternalError|Temporary failure|ECONN|ENOTFOUND/i.test(stderr)) return 'SESSION_TRANSIENT';
  return 'SESSION_SUPPLY_FAILED';
}

export function assumeRole(config) {
  return new Promise((accept, reject) => {
    const child = spawn(config.awsExecutable ?? '/usr/local/bin/aws', ['sts', 'assume-role', '--profile', config.profile, '--role-arn', config.roleArn,
      '--role-session-name', 'development-token-relay', '--duration-seconds', '3600', '--output', 'json', '--no-cli-pager'], {
      env: { ...process.env, AWS_CLI_AUTO_PROMPT: 'off', AWS_PAGER: '' }, stdio: ['ignore', 'pipe', 'pipe'],
    });
    let output = '', diagnostic = '', timedOut = false;
    const timeout = setTimeout(() => { timedOut = true; child.kill('SIGKILL'); }, 30000);
    child.stdout.on('data', (chunk) => { output += chunk; if (output.length > 32768) child.kill('SIGKILL'); });
    child.stderr.on('data', (chunk) => { diagnostic = (diagnostic + chunk).slice(0, 8192); });
    child.on('error', () => { clearTimeout(timeout); reject(new Error('SESSION_SUPPLY_FAILED')); });
    child.on('close', (code) => {
      clearTimeout(timeout);
      try {
        if (code !== 0) throw new Error(classifyFailure(diagnostic, timedOut));
        const { AccessKeyId, SecretAccessKey, SessionToken, Expiration } = JSON.parse(output).Credentials;
        output = '';
        accept({ AccessKeyId, SecretAccessKey, SessionToken, Expiration });
      } catch (error) { reject(new Error(['AUTH_REQUIRED', 'SESSION_TRANSIENT'].includes(error.message) ? error.message : 'SESSION_SUPPLY_FAILED')); }
    });
  });
}
export async function refresh(config, acquire = assumeRole, send = socketRequest, { now = Date.now, sleep = ms => new Promise(done => setTimeout(done, ms)) } = {}) {
  for (let attempt = 0; attempt < 5; attempt++) {
    requireTrialOpen(config, now());
    let credentials;
    try { credentials = await acquire(config); }
    catch (error) {
      if (error.message === 'SESSION_TRANSIENT') {
        if (attempt === 4) throw error;
        await sleep(Math.min(1000 * 2 ** attempt, Math.max(0, trialDeadline(config.trialEndsAt) - now())));
        continue;
      }
      await send(config.adminSocket, { version: 1, action: 'clear' }).catch(() => {});
      throw new Error(error.message === 'AUTH_REQUIRED' ? 'AUTH_REQUIRED' : 'SESSION_SUPPLY_FAILED');
    }
    requireTrialOpen(config, now());
    // Relay rejection (including stop/deadline) is not an SSO failure and is not retried.
    await send(config.adminSocket, { version: 1, action: 'replace', credentials });
    return Date.parse(credentials.Expiration);
  }
}
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    const config = readTrustedConfig(process.argv[2]);
    if (!/^arn:aws:iam::\d{12}:role\/[A-Za-z0-9_+=,.@/-]+$/.test(config.roleArn) || !config.profile || !config.adminSocket?.startsWith('/')) throw new Error('INVALID_CONFIG');
    for (;;) {
      const expiry = await refresh(config);
      await new Promise((done) => setTimeout(done, Math.max(0, Math.min(Math.max(1000, expiry - Date.now() - 300000), trialDeadline(config.trialEndsAt) - Date.now()))));
    }
  } catch (error) { console.error(['AUTH_REQUIRED', 'SESSION_TRANSIENT', 'SESSION_SUPPLY_FAILED', 'TRIAL_EXPIRED'].includes(error.message) ? error.message : 'SESSION_SUPPLY_FAILED'); process.exitCode = 1; }
}

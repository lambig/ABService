import { spawnSync } from 'node:child_process';
import { existsSync, unlinkSync, writeFileSync } from 'node:fs';
import { readTrustedConfig } from './trusted-config.mjs';
import { socketRequest } from './relay.mjs';
import { cleanStop, requireTrialOpen } from './policy.mjs';

const [action, id] = process.argv.slice(2);
if (process.getuid() !== 0 || !['start', 'stop', 'status'].includes(action) || !/^[a-z][a-z0-9-]{0,30}$/.test(id ?? '')) throw new Error('MANAGEMENT_DENIED');
const config = readTrustedConfig(`/etc/abservice/github-auth/management/${id}.json`);
const marker = `/run/abservice-auth/${id}/stopped-cleanly`;
const control = (verb, role) => {
  const result = spawnSync('/usr/bin/systemctl', [verb, `abservice-auth-${role}-${id}.service`], { encoding: 'utf8' });
  if (result.status !== 0) throw new Error(`SERVICE_${verb.toUpperCase()}_FAILED`);
};
try {
  if (action === 'start') {
    requireTrialOpen(config);
    if (config.trialEndsAt) {
      const timer = spawnSync('/usr/bin/systemctl', ['is-active', '--quiet', `abservice-auth-deadline-${id}.timer`]);
      if (timer.status !== 0) throw new Error('TRIAL_TIMER_REQUIRED');
    }
    if (existsSync(marker)) unlinkSync(marker);
    control('start', 'relay');
    control('start', 'launcher');
    let ready = false;
    for (let attempt = 0; attempt < 30; attempt++) {
      const status = await socketRequest(config.adminSocket, { version: 1, action: 'status' }).catch(() => null);
      if (status && !status.stopped && Date.parse(status.sessionExpires) > Date.now() + 30000) { ready = true; break; }
      await new Promise((done) => setTimeout(done, 1000));
    }
    if (!ready) throw new Error('AUTH_REQUIRED');
    console.log('AUTH_READY');
  } else if (action === 'stop') {
    control('stop', 'launcher');
    if (!existsSync(config.adminSocket)) {
      if (existsSync(marker)) { console.log('ALREADY_STOPPED_CLEANLY'); process.exit(0); }
      throw new Error('RELAY_UNAVAILABLE_TOKEN_EXPIRY_UNKNOWN');
    }
    const result = await socketRequest(config.adminSocket, { version: 1, action: 'stop' });
    console.log(JSON.stringify(result));
    if (!cleanStop(result)) throw new Error('REVOCATION_INCOMPLETE_INSTALLATION_STOP_REQUIRED');
    control('stop', 'relay');
    writeFileSync(marker, '', { mode: 0o600 });
  } else console.log(JSON.stringify(await socketRequest(config.adminSocket, { version: 1, action: 'status' })));
} catch (error) { console.error(error.message); process.exitCode = 1; }

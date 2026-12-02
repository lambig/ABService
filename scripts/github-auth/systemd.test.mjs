import assert from 'node:assert/strict';
import test from 'node:test';
import { createHash } from 'node:crypto';
import { cpSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import { trialUnits } from './policy.mjs';

// Explicit host-only fixture: never uses an App, AWS session, or production unit.
test('systemd deadline invokes real manager; uncertain stop retains relay and never writes clean marker', {
  skip: process.getuid?.() !== 0 || process.env.AB_AUTH_SYSTEMD_TEST !== '1', timeout: 30000,
}, async () => {
  const source = fileURLToPath(new URL('.', import.meta.url));
  const version = createHash('sha256').update(`auth-review-fixture-${process.pid}-${Date.now()}`).digest('hex');
  const installed = `/opt/abservice-github-auth/${version}`;
  assert.equal(existsSync(installed), false);
  const run = (args, required = true) => {
    const result = spawnSync('/usr/bin/systemctl', args, { encoding: 'utf8', timeout: 5000 });
    if (required) assert.equal(result.status, 0, result.stderr);
    return result;
  };
  mkdirSync(installed, { recursive: true, mode: 0o755 });
  cpSync(process.execPath, join(installed, 'node'));
  for (const file of ['manager.mjs', 'policy.mjs', 'relay.mjs', 'protocol.mjs', 'sigv4.mjs', 'trusted-config.mjs']) cpSync(join(source, file), join(installed, file));
  writeFileSync(join(installed, 'fixture.mjs'), `
import { createServer } from 'node:net';
const [socket, unknown] = process.argv.slice(2);
createServer(client => {
  let body = '';
  client.on('data', data => {
    body += data;
    if (!body.endsWith('\\n')) return;
    const request = JSON.parse(body);
    if (request.action !== 'stop') throw new Error('fixture only permits stop');
    client.end(JSON.stringify({ok:true,value:{stopped:true,unrevoked:0,unknownIssuances:Number(unknown),latestExpiry:Number(unknown)?new Date(Date.now()+3740000).toISOString():null}})+'\\n');
  });
}).listen(socket);
`);
  try {
    for (const unknown of [0, 1]) {
      const id = `review-${process.pid}-${unknown}`;
      const runtime = `/run/abservice-auth/${id}`;
      const management = `/etc/abservice/github-auth/management/${id}.json`;
      const units = [`abservice-auth-relay-${id}.service`, `abservice-auth-launcher-${id}.service`, `abservice-auth-deadline-${id}.service`, `abservice-auth-deadline-${id}.timer`];
      const files = units.map(unit => `/run/systemd/system/${unit}`);
      for (const path of [runtime, management, ...files]) assert.equal(existsSync(path), false, path);
      mkdirSync(runtime, { recursive: true, mode: 0o755 });
      const socket = join(runtime, 'admin.sock');
      const deadline = new Date(Date.now() + 3500).toISOString();
      writeFileSync(management, JSON.stringify({ adminSocket: socket, version, uid: 0, trialEndsAt: deadline }));
      const generated = trialUnits(id, installed, deadline);
      writeFileSync(files[0], `[Service]\nExecStart=${installed}/node ${installed}/fixture.mjs ${socket} ${unknown}\n`);
      writeFileSync(files[1], '[Service]\nExecStart=/usr/bin/sleep infinity\n');
      writeFileSync(files[2], generated.service);
      writeFileSync(files[3], generated.timer);
      try {
        run(['daemon-reload']);
        run(['start', units[0], units[1]]);
        for (let n = 0; n < 100 && !existsSync(socket); n++) await new Promise(done => setTimeout(done, 20));
        assert.equal(existsSync(socket), true);
        run(['start', units[3]]);
        let finished = false;
        for (let n = 0; n < 100; n++) {
          const state = run(['show', units[2], '-p', 'ActiveState', '-p', 'ExecMainStartTimestampMonotonic', '-p', 'Result']).stdout;
          if (!state.includes('ExecMainStartTimestampMonotonic=0\n') && /ActiveState=(inactive|failed)/.test(state)) { finished = true; break; }
          await new Promise(done => setTimeout(done, 100));
        }
        assert.equal(finished, true, 'deadline service must actually execute');
        assert.equal(existsSync(join(runtime, 'stopped-cleanly')), unknown === 0);
        assert.equal(run(['is-active', '--quiet', units[0]], false).status === 0, unknown === 1);
        assert.notEqual(run(['is-active', '--quiet', units[1]], false).status, 0);
        const restart = spawnSync(join(installed, 'node'), [join(installed, 'manager.mjs'), 'start', id], { encoding: 'utf8' });
        assert.equal(restart.status, 1); assert.match(restart.stderr, /TRIAL_EXPIRED/);
      } finally {
        run(['stop', ...units], false);
        run(['reset-failed', ...units], false);
        for (const file of [...files, management]) rmSync(file, { force: true });
        rmSync(runtime, { recursive: true, force: true });
        // Persistent calendar timers store a last-trigger stamp; remove only this fixture.
        rmSync(`/var/lib/systemd/timers/stamp-${units[3]}`, { force: true });
        run(['daemon-reload']);
      }
    }
  } finally { rmSync(installed, { recursive: true, force: true }); }
});

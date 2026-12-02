import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { chmodSync, chownSync, copyFileSync, mkdirSync, readFileSync, realpathSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { functionUrl } from './sigv4.mjs';
import { hostPolicy, trialUnits } from './policy.mjs';

// Run once from a reviewed source as the host administrator. Runtime services
// execute only the copied, root-owned version and root-owned configuration.
if (process.getuid() !== 0) throw new Error('HOST_ADMIN_REQUIRED');
const config = JSON.parse(readFileSync(resolve(process.argv[2]), 'utf8'));
const { id, adminUser, toolGid, repository, repositoryId, roleArn, profile, awsExecutable } = config;
if (!/^[a-z][a-z0-9-]{0,30}$/.test(id ?? '') || !/^[a-z_][a-z0-9_-]{0,31}$/.test(adminUser ?? '') ||
    !Number.isSafeInteger(toolGid) || toolGid < 0 || !/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(repository ?? '') ||
    !Number.isSafeInteger(repositoryId) || repositoryId < 1 ||
    !/^arn:aws:iam::\d{12}:role\/[A-Za-z0-9_+=,.@/-]+$/.test(roleArn ?? '') ||
    !/^[A-Za-z0-9_-]+$/.test(profile ?? '') || !awsExecutable?.startsWith('/') || /[\r\n]/.test(awsExecutable)) throw new Error('INVALID_HOST_CONFIG');
functionUrl(config.functionUrl);
const policy = hostPolicy(config);
const run = (name, args, optional = false) => {
  const result = spawnSync(name, args, { encoding: 'utf8' });
  if (result.status !== 0 && !optional) throw new Error(`HOST_SETUP_FAILED:${name}`);
  return result;
};
for (const role of ['relay', 'launcher']) {
  const state = run('/usr/bin/systemctl', ['show', '-p', 'ActiveState', '--value', `abservice-auth-${role}-${id}.service`], true).stdout.trim();
  if (!['', 'inactive', 'failed'].includes(state)) throw new Error('STOP_WORKSPACE_BEFORE_INSTALL');
}
const uid = Number(run('/usr/bin/id', ['-u', adminUser]).stdout.trim());
run('/usr/bin/getent', ['group', String(toolGid)]);
const relayUser = 'abrelay-' + createHash('sha256').update(id).digest('hex').slice(0, 16);
if (run('/usr/bin/getent', ['group', 'ab-auth-admin'], true).status !== 0) run('/usr/sbin/groupadd', ['--system', 'ab-auth-admin']);
const adminGid = Number(run('/usr/bin/getent', ['group', 'ab-auth-admin']).stdout.split(':')[2]);
if (run('/usr/bin/id', ['-u', relayUser], true).status !== 0) run('/usr/sbin/useradd', ['--system', '--no-create-home', '--home-dir', '/nonexistent', '--shell', '/usr/sbin/nologin', relayUser]);
const relayUid = Number(run('/usr/bin/id', ['-u', relayUser]).stdout.trim());
const relayGid = Number(run('/usr/bin/id', ['-g', relayUser]).stdout.trim());
const source = dirname(fileURLToPath(import.meta.url));
const files = ['protocol.mjs', 'policy.mjs', 'sigv4.mjs', 'trusted-config.mjs', 'relay.mjs', 'launcher.mjs', 'manager.mjs'];
const hash = createHash('sha256').update(readFileSync(process.execPath));
for (const name of files) hash.update(name).update(readFileSync(join(source, name)));
const version = hash.digest('hex');
const installed = `/opt/abservice-github-auth/${version}`;
// WSL places resolv.conf below /mnt; expose that single read-only file while
// hiding Windows drives and the rest of /mnt from the relay.
const resolver = realpathSync('/etc/resolv.conf');
if (!/^\/[A-Za-z0-9_./-]+$/.test(resolver)) throw new Error('INVALID_RESOLVER_PATH');
const mountIsolation = resolver.startsWith('/mnt/')
  ? `TemporaryFileSystem=/mnt:ro\nBindReadOnlyPaths=${resolver}:${resolver}\nInaccessiblePaths=-/run/WSL -/proc/sys/fs/binfmt_misc`
  : 'InaccessiblePaths=-/mnt -/run/WSL -/proc/sys/fs/binfmt_misc';
const directory = (path, mode = 0o755, owner = 0, group = 0) => {
  mkdirSync(path, { recursive: true, mode }); chownSync(path, owner, group); chmodSync(path, mode);
};
const write = (path, value, mode = 0o644, group = 0) => {
  writeFileSync(path, value); chownSync(path, 0, group); chmodSync(path, mode);
};
directory('/opt/abservice-github-auth'); directory(installed);
for (const name of files) write(join(installed, name), readFileSync(join(source, name)));
copyFileSync(process.execPath, join(installed, 'node')); chownSync(join(installed, 'node'), 0, 0); chmodSync(join(installed, 'node'), 0o755);
directory('/etc/abservice'); directory('/etc/abservice/github-auth');
for (const name of ['workspaces', 'relay', 'launcher', 'management']) directory(`/etc/abservice/github-auth/${name}`);
const runtime = `/run/abservice-auth/${id}`;
const toolSocket = `${runtime}/tools/relay.sock`, adminSocket = `${runtime}/admin/relay.sock`;
write(`/etc/abservice/github-auth/workspaces/${id}.json`, JSON.stringify({ repository, repositoryId, socketDirectory: `${runtime}/tools`, gitPurpose: policy.gitPurpose }));
write(`/etc/abservice/github-auth/relay/${id}.json`, JSON.stringify({ functionUrl: config.functionUrl, repositoryId, purposes: policy.purposes, trialEndsAt: policy.trialEndsAt, toolSocket, adminSocket, toolGid, adminGid }), 0o640, relayGid);
write(`/etc/abservice/github-auth/launcher/${id}.json`, JSON.stringify({ roleArn, profile, awsExecutable, adminSocket, trialEndsAt: policy.trialEndsAt }), 0o640, adminGid);
write(`/etc/abservice/github-auth/management/${id}.json`, JSON.stringify({ adminSocket, version, uid, trialEndsAt: policy.trialEndsAt }));
const tmpfiles = `d /run/abservice-auth 0711 root root -\nd ${runtime} 0711 root root -\nd ${runtime}/tools 0710 ${relayUser} ${toolGid} -\nd ${runtime}/admin 0710 ${relayUser} ${adminGid} -\n`;
write(`/etc/tmpfiles.d/abservice-auth-${id}.conf`, tmpfiles);
run('/usr/bin/systemd-tmpfiles', ['--create', `/etc/tmpfiles.d/abservice-auth-${id}.conf`]);
const relayUnit = `[Unit]
Description=Scoped development token relay (${id})
After=network-online.target systemd-tmpfiles-setup.service
[Service]
Type=simple
User=${relayUser}
Group=${relayGid}
SupplementaryGroups=${toolGid} ${adminGid}
ExecStartPre=/usr/bin/rm -f ${toolSocket} ${adminSocket}
ExecStart=${installed}/node ${installed}/relay.mjs /etc/abservice/github-auth/relay/${id}.json
Restart=no
TimeoutStopSec=40
LimitCORE=0
UMask=0077
NoNewPrivileges=yes
CapabilityBoundingSet=
ProtectSystem=strict
ProtectHome=yes
PrivateTmp=yes
PrivateDevices=yes
ProtectProc=invisible
ProcSubset=pid
RestrictSUIDSGID=yes
ProtectKernelTunables=yes
ProtectKernelModules=yes
ProtectControlGroups=yes
RestrictAddressFamilies=AF_UNIX AF_INET AF_INET6
${mountIsolation}
ReadWritePaths=${runtime}
[Install]
WantedBy=multi-user.target
`;
const launcherUnit = `[Unit]
Description=Host session supplier (${id})
Requires=abservice-auth-relay-${id}.service
After=abservice-auth-relay-${id}.service
[Service]
Type=simple
User=${adminUser}
Group=${adminGid}
ExecStart=${installed}/node ${installed}/launcher.mjs /etc/abservice/github-auth/launcher/${id}.json
Restart=no
LimitCORE=0
UMask=0077
NoNewPrivileges=yes
CapabilityBoundingSet=
ProtectSystem=strict
PrivateTmp=yes
[Install]
WantedBy=multi-user.target
`;
write(`/etc/systemd/system/abservice-auth-relay-${id}.service`, relayUnit);
write(`/etc/systemd/system/abservice-auth-launcher-${id}.service`, launcherUnit);
// This root-owned selector validates the ID; it never evaluates repository code.
write('/usr/local/sbin/abservice-auth-workspace', `#!/bin/sh\nset -eu\ncase "\${2-}" in ''|*[!a-z0-9-]*) exit 2;; esac\nexec ${installed}/node ${installed}/manager.mjs "$@"\n`, 0o755);
if (policy.trialEndsAt) {
  const units = trialUnits(id, installed, policy.trialEndsAt);
  write(`/etc/systemd/system/abservice-auth-deadline-${id}.service`, units.service);
  write(`/etc/systemd/system/abservice-auth-deadline-${id}.timer`, units.timer);
}
run('/usr/bin/systemctl', ['daemon-reload']);
if (policy.trialEndsAt) run('/usr/bin/systemctl', ['enable', '--now', `abservice-auth-deadline-${id}.timer`]);
console.log(JSON.stringify({ installed, id, relayUser, configured: true, started: false }));

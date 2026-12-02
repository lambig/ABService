import assert from 'node:assert/strict';
import test from 'node:test';
import { generateKeyPairSync } from 'node:crypto';
import { mkdtempSync, rmSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { createRelay, serveSocket, socketRequest, startRelay } from './relay.mjs';
import { refresh, classifyFailure, assumeRole } from './launcher.mjs';
import { hostPolicy, cleanStop, trialUnits } from './policy.mjs';
import { createIssuer } from './issuer.mjs';

const epoch = Date.parse('2026-01-01T12:00:00.000Z');
const endpoint = 'https://fixture.lambda-url.ap-northeast-1.on.aws/';
const session = now => ({ AccessKeyId: 'FIXTUREACCESS', SecretAccessKey: 'fixture-not-a-secret', SessionToken: 'fixture-session', Expiration: new Date(now + 3600000).toISOString() });
const issued = (purpose, now) => ({ token: 'fixture.token.' + purpose, purpose, repositoryId: 3, expires_at: new Date(now + 3600000).toISOString() });
const request = { version: 1, purpose: 'git' };

test('lost issuance responses, invalid JSON and server failures remain unknown until expiry', async () => {
  for (const fetcher of [async () => { throw new Error('response lost'); }, async () => ({ ok: true, json: async () => { throw new Error('truncated JSON'); } }), async () => ({ ok: false, status: 403 })]) {
    let clock = epoch;
    const relay = createRelay({ functionUrl: endpoint, repositoryId: 3 }, { fetcher, now: () => clock });
    relay.replace(session(clock));
    await assert.rejects(relay.get(request));
    const stopped = await relay.stop();
    assert.equal(stopped.unrevoked, 0);
    assert.equal(stopped.unknownIssuances, 1);
    assert.ok(Date.parse(stopped.latestExpiry) > epoch + 3600000);
    assert.equal(cleanStop(stopped), false);
    assert.equal(cleanStop({ stopped: true, unrevoked: 0, latestExpiry: null }), false);
    clock = Date.parse(stopped.latestExpiry);
    assert.equal(cleanStop(await relay.stop()), true);
  }
});

test('stop racing with a lost response keeps the unknown issuance and refuses later requests', async () => {
  let fail;
  const relay = createRelay({ functionUrl: endpoint, repositoryId: 3 }, { now: () => epoch, fetcher: () => new Promise((_, reject) => { fail = reject; }) });
  relay.replace(session(epoch));
  const response = assert.rejects(relay.get(request), /ISSUANCE_OUTCOME_UNKNOWN/);
  const stop = relay.stop();
  fail(new Error('lost after issuance'));
  await response;
  assert.equal((await stop).unknownIssuances, 1);
  await assert.rejects(relay.get(request), /STOPPED/);
});

test('transient STS failure preserves valid authority and automatically recovers with bounded retries', async () => {
  let clock = epoch, attempts = 0;
  const sent = [], waits = [];
  const relay = createRelay({ functionUrl: endpoint, repositoryId: 3 }, { now: () => clock, fetcher: async () => ({ ok: true, json: async () => issued('git', clock) }), revoke: async () => {} });
  relay.replace(session(clock));
  const acquire = async () => {
    attempts++;
    if (attempts < 3) { assert.ok((await relay.get(request)).token); throw new Error('SESSION_TRANSIENT'); }
    return session(clock);
  };
  const expiry = await refresh({ adminSocket: '/fixture' }, acquire, async (_, value) => { sent.push(value.action); relay.replace(value.credentials); }, { now: () => clock, sleep: async ms => { waits.push(ms); clock += ms; } });
  assert.equal(expiry, clock + 3600000);
  assert.equal(attempts, 3);
  assert.deepEqual(waits, [1000, 2000]);
  assert.deepEqual(sent, ['replace']);
  assert.ok((await relay.get(request)).token);
  await relay.stop();
  attempts = 0;
  await assert.rejects(refresh({}, async () => { attempts++; throw new Error('SESSION_TRANSIENT'); }, async () => assert.fail('must not clear valid authority'), { sleep: async () => {} }), /SESSION_TRANSIENT/);
  assert.equal(attempts, 5);
});

test('SSO failures clear authority without retries; retry cannot cross deadline or stopped relay', async () => {
  for (const text of ['Error loading SSO Token: Token does not exist', 'Token has expired and refresh failed', 'UnauthorizedException']) assert.equal(classifyFailure(text), 'AUTH_REQUIRED');
  for (const text of ['Could not connect to the endpoint URL', 'Read timeout on endpoint URL', 'ThrottlingException']) assert.equal(classifyFailure(text), 'SESSION_TRANSIENT');
  assert.equal(classifyFailure('', true), 'SESSION_TRANSIENT');
  assert.equal(classifyFailure('unrecognized failure'), 'SESSION_SUPPLY_FAILED');
  const sent = [];
  await assert.rejects(refresh({}, async () => { throw new Error('AUTH_REQUIRED'); }, async (_, value) => sent.push(value.action), { sleep: async () => assert.fail('auth must not retry') }), /AUTH_REQUIRED/);
  assert.deepEqual(sent, ['clear']);
  let clock = epoch, attempts = 0;
  await assert.rejects(refresh({ trialEndsAt: new Date(epoch + 500).toISOString() }, async () => { attempts++; throw new Error('SESSION_TRANSIENT'); }, async () => assert.fail(), { now: () => clock, sleep: async ms => { clock += ms; } }), /TRIAL_EXPIRED/);
  assert.equal(attempts, 1);
  await assert.rejects(refresh({}, async () => session(epoch), async () => { throw new Error('STOPPED'); }), /STOPPED/);
  // An executable/configuration error never opens an authentication flow.
  await assert.rejects(assumeRole({ awsExecutable: '/nonexistent-fixture-aws', profile: 'fixture', roleArn: 'fixture' }), /SESSION_SUPPLY_FAILED/);
});

test('helper uses delegated purpose; tools cannot extend a normal workspace authority', async () => {
  const directory = mkdtempSync(join(tmpdir(), 'auth-helper-review-'));
  try {
    for (const delegated of [false, true]) {
      const policy = hostPolicy(delegated ? { gitPurpose: 'git-workflow' } : {});
      const relay = createRelay({ functionUrl: endpoint, repositoryId: 3, purposes: policy.purposes }, { fetcher: async (_, options) => ({ ok: true, json: async () => issued(JSON.parse(options.body).purpose, Date.now()) }), revoke: async () => {} });
      relay.replace(session(Date.now()));
      const socket = join(directory, delegated ? 'delegated.sock' : 'normal.sock');
      const server = await serveSocket(socket, value => value.action === 'reject' ? relay.reject(value) : relay.get(value));
      const helper = (purpose, operation = 'get') => new Promise((accept, reject) => {
        const child = spawn(process.execPath, [fileURLToPath(new URL('./credential-helper.mjs', import.meta.url)), operation], { env: { ...process.env, AB_AUTH_REPOSITORY: 'fixture/repo', AB_AUTH_REPOSITORY_ID: '3', AB_AUTH_SOCKET: socket, AB_AUTH_GIT_PURPOSE: purpose }, stdio: ['pipe', 'pipe', 'pipe'] });
        let stdout = '';
        child.stdout.on('data', value => { stdout += value; });
        child.stderr.resume(); child.on('error', reject);
        child.on('close', code => accept({ code, stdout }));
        child.stdin.end('protocol=https\nhost=github.com\npath=fixture/repo.git\n\n');
      });
      try {
        const normal = await helper('git');
        assert.equal(normal.code, 0); assert.match(normal.stdout, /fixture.token.git/);
        const workflow = await helper('git-workflow');
        assert.equal(workflow.code, delegated ? 0 : 1);
        if (delegated) { assert.match(workflow.stdout, /fixture.token.git-workflow/); assert.equal((await helper('git-workflow', 'erase')).code, 0); }
        else assert.equal(workflow.stdout, '');
        assert.equal((await helper('arbitrary')).code, 1);
      } finally { await relay.stop(); await new Promise(done => server.close(done)); }
    }
  } finally { rmSync(directory, { recursive: true, force: true }); }
});

test('absolute deadline blocks cached tokens, session replacement and restarted relay', async () => {
  let clock = epoch;
  const config = { functionUrl: endpoint, repositoryId: 3, trialEndsAt: new Date(epoch + 1000).toISOString() };
  assert.throws(() => hostPolicy({ trialEndsAt: new Date(epoch + 900001).toISOString() }, epoch), /INVALID_TRIAL_WINDOW/);
  const relay = createRelay(config, { now: () => clock, fetcher: async () => ({ ok: true, json: async () => issued('git', clock) }), revoke: async () => {} });
  relay.replace(session(clock)); await relay.get(request);
  clock += 1000;
  await assert.rejects(relay.get(request), /TRIAL_EXPIRED/);
  assert.throws(() => relay.replace(session(clock)), /TRIAL_EXPIRED/);
  assert.throws(() => createRelay(config, { now: () => clock }).replace(session(clock)), /TRIAL_EXPIRED/);
  assert.equal(cleanStop(await relay.stop()), true);
  const units = trialUnits('fixture', '/opt/abservice-github-auth/' + 'a'.repeat(64), config.trialEndsAt);
  assert.match(units.timer, /OnCalendar=2026-01-01 12:00:01.000 UTC/);
  assert.match(units.timer, /Persistent=true/);
  assert.match(units.service, /manager.mjs stop fixture/);
});

test('real relay deadline timer closes tools socket and stops independently of requests', async () => {
  const directory = mkdtempSync(join(tmpdir(), 'auth-deadline-review-'));
  const config = { functionUrl: endpoint, repositoryId: 3, toolSocket: join(directory, 'tools.sock'), adminSocket: join(directory, 'admin.sock'), trialEndsAt: new Date(Date.now() + 150).toISOString() };
  const started = await startRelay(config);
  try {
    await new Promise(done => setTimeout(done, 300));
    assert.equal(existsSync(config.toolSocket), false);
    const status = await socketRequest(config.adminSocket, { version: 1, action: 'status' });
    assert.equal(status.stopped, true);
    assert.equal(cleanStop(await started.stop()), true);
  } finally {
    await new Promise(done => started.admin.close(done));
    process.removeListener('SIGTERM', started.shutdown);
    process.removeListener('SIGINT', started.shutdown);
    rmSync(directory, { recursive: true, force: true });
  }
});

test('issuer deadline refuses new Git issuance and revokes a token returned across the deadline', async () => {
  let clock = epoch, calls = [];
  const config = { accountId: '000000000000', callerRoleId: 'AROAFIXTURE', appId: 1, installationId: 2, repositoryId: 3, keyParameter: '/fixture/key', purposes: ['git', 'pr'], trialEndsAt: new Date(epoch + 1000).toISOString() };
  const key = generateKeyPairSync('rsa', { modulusLength: 2048 }).privateKey.export({ type: 'pkcs8', format: 'pem' });
  const issue = createIssuer(config, { now: () => clock, readKey: async () => key, request: async (path, token, options) => {
    calls.push(options.method);
    if (options.method === 'DELETE') return;
    clock += 1000;
    return { token: 'fixture.token', expires_at: new Date(clock + 3600000).toISOString(), repositories: [{ id: 3 }], permissions: { contents: 'write', metadata: 'read' } };
  } });
  const event = { version: '2.0', rawPath: '/', rawQueryString: '', requestContext: { http: { method: 'POST' }, authorizer: { iam: { accountId: config.accountId, userId: 'AROAFIXTURE:fixture', userArn: 'arn:aws:sts::000000000000:assumed-role/fixture/session' } } }, body: JSON.stringify(request) };
  assert.equal((await issue(event)).statusCode, 403);
  assert.deepEqual(calls, ['POST', 'DELETE']);
  calls = [];
  assert.equal((await issue(event)).statusCode, 403);
  assert.deepEqual(calls, []);
});

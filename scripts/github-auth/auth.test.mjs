import assert from 'node:assert/strict';
import test from 'node:test';
import { generateKeyPairSync, verify } from 'node:crypto';
import { mkdtempSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { SignatureV4 } from '@smithy/signature-v4';
import { Hash } from '@smithy/hash-node';
import { createIssuer, appJwt } from './issuer.mjs';
import { permissions, validToken } from './protocol.mjs';
import { signedRequest } from './sigv4.mjs';
import { createRelay, serveSocket, socketRequest } from './relay.mjs';
import { credentialTarget } from './credential-helper.mjs';
import { prRequest } from './pr-client.mjs';
import { refresh } from './launcher.mjs';
import { composeDefinition } from '../workspace.mjs';

// All identities, sessions and tokens in this file are deliberately synthetic.
const epoch = Date.parse('2026-01-01T12:00:00Z');
const manifest = { accountId: '000000000000', callerRoleId: 'AROAFIXTURE', appId: 1, installationId: 2, repositoryId: 3, keyParameter: '/fixture/app-key', purposes: ['git', 'pr'] };
const endpoint = 'https://fixture.lambda-url.ap-northeast-1.on.aws/';
const credentials = { AccessKeyId: 'FIXTUREACCESS', SecretAccessKey: 'fixture-secret-not-a-credential', SessionToken: 'fixture-session', Expiration: new Date(epoch + 3600000).toISOString() };
const token = (purpose, id = 1, now = epoch) => ({ token: `fixture.header-payload.signature_${id}`, expires_at: new Date(now + 3600000).toISOString(), repositoryId: 3, purpose });
const request = { version: 1, purpose: 'git' };

test('opaque bearer tokens accept stateless syntax and reject header or credential injection', () => {
  for (const value of ['fixture_old', 'fixture.header-payload.signature', 'fixture~+/==']) assert.equal(validToken(value), true);
  for (const value of ['', null, 'fixture\r\nheader: injected', 'fixture token', 'fixture=tail', 'x'.repeat(8193)]) assert.equal(validToken(value), false);
});

test('SigV4 matches the official SDK and refuses non-function endpoints or expired sessions', async () => {
  const body = JSON.stringify(request);
  const signed = signedRequest(endpoint, credentials, body, epoch);
  const sdk = new SignatureV4({ service: 'lambda', region: 'ap-northeast-1', sha256: Hash.bind(null, 'sha256'),
    credentials: { accessKeyId: credentials.AccessKeyId, secretAccessKey: credentials.SecretAccessKey, sessionToken: credentials.SessionToken } });
  const expected = await sdk.sign({ method: 'POST', protocol: 'https:', hostname: new URL(endpoint).hostname, path: '/',
    headers: { host: new URL(endpoint).hostname, 'content-type': 'application/json' }, body }, { signingDate: new Date(epoch) });
  assert.equal(signed.headers.authorization, expected.headers.authorization);
  assert.equal(signed.redirect, 'error');
  for (const url of ['http://fixture.lambda-url.ap-northeast-1.on.aws/', endpoint + '?x=1', endpoint + 'other', 'https://github.com/']) assert.throws(() => signedRequest(url, credentials, body, epoch));
  assert.throws(() => signedRequest(endpoint, credentials, body, epoch + 3600000), /AUTH_REQUIRED/);
  assert.throws(() => signedRequest(endpoint, { ...credentials, Expiration: 'invalid' }, body, epoch), /AUTH_REQUIRED/);
});

test('issuer authenticates the role and fixes token scope; mismatched issued tokens are revoked', async () => {
  const pair = generateKeyPairSync('rsa', { modulusLength: 2048 });
  const pem = pair.privateKey.export({ type: 'pkcs8', format: 'pem' });
  const jwt = appJwt(pem, 1, epoch).split('.');
  assert.ok(verify('RSA-SHA256', Buffer.from(jwt.slice(0, 2).join('.')), pair.publicKey, Buffer.from(jwt[2], 'base64url')));
  const calls = [];
  let wrongScope = false, reads = 0;
  const issue = createIssuer(manifest, { now: () => epoch, readKey: async () => { reads++; return pem; }, request: async (path, auth, options) => {
    calls.push({ path, options });
    if (options.method === 'DELETE') return null;
    return { ...token('git'), repositories: [{ id: 3 }], permissions: wrongScope ? { ...permissions.git, administration: 'write' } : permissions.git };
  } });
  const event = { version: '2.0', rawPath: '/', rawQueryString: '', isBase64Encoded: false, body: JSON.stringify(request), requestContext: {
    http: { method: 'POST' }, authorizer: { iam: { accountId: manifest.accountId, userId: 'AROAFIXTURE:session', userArn: 'arn:aws:sts::000000000000:assumed-role/fixture/session' } },
  } };
  assert.equal((await issue({ ...event, requestContext: { http: { method: 'POST' } } })).statusCode, 403);
  assert.equal(reads, 0);
  for (const extra of [{ repositoryId: 4 }, { permissions: { administration: 'write' } }, { url: 'https://example.test' }, { purpose: 'git-workflow' }]) {
    assert.equal((await issue({ ...event, body: JSON.stringify({ ...request, ...extra }) })).statusCode, 403);
  }
  assert.equal(reads, 0);
  assert.equal((await issue(event)).statusCode, 200);
  assert.deepEqual(calls[0].options.body, { repository_ids: [3], permissions: permissions.git });
  wrongScope = true;
  assert.equal((await issue(event)).statusCode, 403);
  assert.equal(calls.at(-1).path, '/installation/token');
  assert.equal(calls.at(-1).options.method, 'DELETE');
  const reports = [];
  const denied = createIssuer(manifest, { readKey: async () => { throw new Error('fixture-sensitive-response'); }, report: value => reports.push(value) });
  assert.equal((await denied(event)).statusCode, 403);
  assert.deepEqual(reports, [{ event: 'issuance-denied', reason: 'DEPENDENCY_FAILED' }]);
});

test('relay coalesces requests, retains old tokens, separates purposes, and reports failed revocation', async () => {
  let clock = epoch, count = 0;
  const revoked = [];
  const relay = createRelay({ functionUrl: endpoint, repositoryId: 3 }, { now: () => clock,
    fetcher: async (_, options) => { count++; return { ok: true, json: async () => token(JSON.parse(options.body).purpose, count, clock) }; },
    revoke: async (value) => { revoked.push(value); if (value.endsWith('_1')) throw new Error('offline'); },
  });
  await assert.rejects(relay.get(request), /AUTH_REQUIRED/);
  relay.replace(credentials);
  await assert.rejects(relay.get({ ...request, repositoryId: 4 }), /REQUEST_DENIED/);
  const [a, b] = await Promise.all([relay.get(request), relay.get(request)]);
  assert.equal(count, 1); assert.equal(a.token, b.token);
  const pr = await relay.get({ version: 1, purpose: 'pr' });
  assert.notEqual(pr.token, a.token);
  clock += 56 * 60000;
  relay.replace({ ...credentials, Expiration: new Date(clock + 3600000).toISOString() });
  const newer = await relay.get(request);
  assert.notEqual(newer.token, a.token);
  assert.equal(relay.status().trackedTokens, 3);
  const stopped = await relay.stop();
  assert.equal(stopped.unrevoked, 1);
  assert.ok(revoked.includes(a.token));
  assert.ok(revoked.includes(newer.token));
  await assert.rejects(relay.get(request), /STOPPED/);
  assert.throws(() => relay.replace(credentials), /SESSION_DENIED/);
});

test('stop during issuance revokes the late token without handing it to tools', async () => {
  let finish;
  const revoked = [];
  const relay = createRelay({ functionUrl: endpoint, repositoryId: 3 }, { now: () => epoch,
    fetcher: async () => new Promise((yes) => { finish = yes; }), revoke: async (value) => revoked.push(value) });
  relay.replace(credentials);
  const pending = relay.get(request);
  const rejected = assert.rejects(pending, /STOPPED/);
  const stopped = relay.stop();
  finish({ ok: true, json: async () => token('git') });
  await rejected;
  assert.equal((await stopped).unrevoked, 0);
  assert.deepEqual(revoked, ['fixture.header-payload.signature_1']);
});

test('Unix socket handles bounded requests without exposing management commands', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'auth-socket-'));
  const path = join(dir, 'tools.sock');
  const relay = createRelay({ functionUrl: endpoint, repositoryId: 3 }, { now: () => epoch,
    fetcher: async () => ({ ok: true, json: async () => token('git') }) });
  relay.replace(credentials);
  const server = await serveSocket(path, (value) => relay.get(value));
  try {
    assert.equal(statSync(path).mode & 0o777, 0o600);
    assert.equal((await socketRequest(path, request)).token, 'fixture.header-payload.signature_1');
    await assert.rejects(socketRequest(path, { version: 1, action: 'replace', credentials }), /REQUEST_DENIED/);
  } finally { await new Promise((done) => server.close(done)); rmSync(dir, { recursive: true, force: true }); }
});

test('helper pins protocol, host and repository; PR client exposes no merge/ref endpoints', () => {
  assert.ok(credentialTarget('protocol=https\nhost=github.com\npath=fixture/repo.git\n', 'fixture/repo'));
  for (const target of ['protocol=http\nhost=github.com\npath=fixture/repo', 'protocol=https\nhost=evil.test\npath=fixture/repo', 'protocol=https\nhost=github.com\npath=fixture/other', 'protocol=https\nhost=github.com\npath=fixture/%72epo', 'protocol=https\nhost=github.com\nhost=evil.test\npath=fixture/repo']) assert.throws(() => credentialTarget(target, 'fixture/repo'));
  assert.equal(prRequest('update', { number: 1, title: 'Fixture', body: 'Text' }, 'fixture/repo').method, 'PATCH');
  for (const operation of ['merge', 'ref', 'auto-merge', 'close']) assert.throws(() => prRequest(operation, { number: 1 }, 'fixture/repo'));
  assert.throws(() => prRequest('update', { number: 1, title: 'Fixture', body: 'Text', base: 'other' }, 'fixture/repo'));
});

test('launcher clears expired authority and requests explicit authentication instead of starting login', async () => {
  const calls = [];
  await assert.rejects(refresh({ adminSocket: '/fixture' }, async () => { throw new Error('AUTH_REQUIRED'); }, async (_, value) => calls.push(value)), /AUTH_REQUIRED/);
  assert.deepEqual(calls, [{ version: 1, action: 'clear' }]);
});

test('only matching tools receives its socket; apps sharing home or network never receive it', () => {
  const base = { root: '/fixture/source', shared: '/fixture/shared', git: '/fixture/git', project: 'fixture', uid: 1000, gid: 1000,
    ports: { backend: 18080, public: 14321, admin: 14322, db: 15432, minio: 19000, console: 19001, e2e: 18090 } };
  for (const id of ['first', 'second']) {
    const socketDirectory = `/run/abservice-auth/${id}/tools`;
    const composed = composeDefinition({ ...base, auth: { repository: 'fixture/repo', repositoryId: 3, socketDirectory } });
    assert.equal(composed.services.tools.volumes.filter((v) => v.source === socketDirectory).length, 1);
    assert.equal(composed.services.tools.environment.AB_AUTH_SOCKET, '/run/abservice-auth/tools/relay.sock');
    for (const [name, service] of Object.entries(composed.services).filter(([name]) => name !== 'tools')) {
      assert.ok(!(service.volumes ?? []).some((v) => v.source?.includes('abservice-auth')), name);
      assert.ok(!Object.keys(service.environment ?? {}).some((key) => key.startsWith('AB_AUTH_')), name);
    }
  }
});


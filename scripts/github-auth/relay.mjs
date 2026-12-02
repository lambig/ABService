import { createServer, createConnection } from 'node:net';
import { chmodSync, chownSync, existsSync, unlinkSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { exactKeys, githubRequest, parseRequest, validToken } from './protocol.mjs';
import { functionUrl, signedRequest } from './sigv4.mjs';
import { readTrustedConfig } from './trusted-config.mjs';
import { trialDeadline, requireTrialOpen, cleanStop } from './policy.mjs';

export function createRelay(config, { fetcher = fetch, revoke = (token) => githubRequest('/installation/token', token, { method: 'DELETE' }), now = Date.now } = {}) {
  functionUrl(config.functionUrl);
  const deadline = trialDeadline(config.trialEndsAt);
  if (!Number.isSafeInteger(config.repositoryId) || config.repositoryId < 1) throw new Error('INVALID_CONFIG');
  let credentials;
  let stopped = false;
  const cache = new Map(), pending = new Map(), issued = new Map(), unknown = new Map();
  const prune = () => {
    for (const entries of [issued, unknown]) for (const [key, expires] of entries) if (expires <= now()) entries.delete(key);
  };
  const uncertainty = () => {
    const expiries = [...issued.values(), ...unknown.values()];
    return { unrevoked: issued.size, unknownIssuances: unknown.size, latestExpiry: expiries.length ? new Date(Math.max(...expiries)).toISOString() : null };
  };
  async function invalidate(token) {
    try { await revoke(token); issued.delete(token); } catch { /* Retain for retry/report until expiry. */ }
  }
  async function issue(purpose) {
    const body = JSON.stringify({ version: 1, purpose });
    const signed = signedRequest(config.functionUrl, credentials, body, now());
    const attempt = Symbol();
    // Keep uncertain outcomes through issuer runtime, token lifetime and clock margin.
    unknown.set(attempt, now() + 3740000);
    let response, value;
    try {
      response = await fetcher(config.functionUrl, signed);
      if (response.ok) value = await response.json();
    } catch {
      unknown.set(attempt, now() + 3740000);
      throw new Error('ISSUANCE_OUTCOME_UNKNOWN');
    }
    if (!response.ok) throw new Error(response.status === 401 || response.status === 403 ? 'AUTH_REQUIRED' : 'ISSUANCE_FAILED');
    if (validToken(value?.token)) {
      issued.set(value.token, now() + 3660000);
      unknown.delete(attempt);
    }
    if (!exactKeys(value, ['token', 'expires_at', 'repositoryId', 'purpose']) ||
        !validToken(value.token) ||
        value.repositoryId !== config.repositoryId || value.purpose !== purpose ||
        !Number.isFinite(Date.parse(value.expires_at)) || Date.parse(value.expires_at) <= now() + 300000 ||
        Date.parse(value.expires_at) > now() + 3660000) {
      if (validToken(value?.token)) {
        await invalidate(value.token);
      }
      throw new Error('TOKEN_SCOPE_MISMATCH');
    }
    issued.set(value.token, Date.parse(value.expires_at));
    if (stopped || now() >= deadline) { await invalidate(value.token); throw new Error('STOPPED'); }
    cache.set(purpose, value);
    return value;
  }
  return {
    replace(value) {
      requireTrialOpen(config, now());
      if (stopped || !exactKeys(value, ['AccessKeyId', 'SecretAccessKey', 'SessionToken', 'Expiration']) ||
          !Number.isFinite(Date.parse(value.Expiration)) || Date.parse(value.Expiration) > now() + 3660000) throw new Error('SESSION_DENIED');
      signedRequest(config.functionUrl, value, '{}', now());
      credentials = { ...value };
    },
    clear() { credentials = undefined; },
    async reject(request) {
      if (!exactKeys(request, ['version', 'purpose', 'action']) || request.action !== 'reject') throw new Error('REQUEST_DENIED');
      const purpose = parseRequest({ version: request.version, purpose: request.purpose }, config.purposes ?? ['git', 'pr']);
      if (stopped) throw new Error('STOPPED');
      const previous = cache.get(purpose);
      cache.delete(purpose);
      if (previous) await invalidate(previous.token);
      return { rejected: true };
    },
    async get(request) {
      requireTrialOpen(config, now());
      const purpose = parseRequest(request, config.purposes ?? ['git', 'pr']);
      if (stopped) throw new Error('STOPPED');
      prune();
      // A missing/expired parent session must not trigger login or a broader fallback.
      signedRequest(config.functionUrl, credentials, '{}', now());
      const previous = cache.get(purpose);
      if (previous && Date.parse(previous.expires_at) > now() + 300000) return previous;
      if (!pending.has(purpose)) pending.set(purpose, issue(purpose).finally(() => pending.delete(purpose)));
      return pending.get(purpose);
    },
    async stop() {
      stopped = true;
      credentials = undefined;
      await Promise.allSettled([...pending.values()]);
      prune();
      await Promise.allSettled([...issued.keys()].map(invalidate));
      cache.clear();
      return { stopped: true, ...uncertainty() };
    },
    status() { prune(); return { stopped, sessionExpires: credentials?.Expiration ?? null, trackedTokens: issued.size, ...uncertainty(), trialEndsAt: config.trialEndsAt ?? null }; },
  };
}

export function serveSocket(path, handle, { mode = 0o600, gid } = {}) {
  // Never unlink a socket owned by another live instance or silently reuse an ID.
  if (existsSync(path)) throw new Error('SOCKET_EXISTS');
  const server = createServer((socket) => {
    let body = '', handled = false;
    socket.setTimeout(20000, () => socket.destroy());
    socket.on('error', () => {});
    socket.on('data', async (chunk) => {
      if (handled) { socket.destroy(); return; }
      body += chunk.toString('utf8');
      if (Buffer.byteLength(body) > 16384) { socket.destroy(); return; }
      if (!body.endsWith('\n')) return;
      handled = true;
      try { socket.end(JSON.stringify({ ok: true, value: await handle(JSON.parse(body)) }) + '\n'); }
      catch (error) {
        const allowed = ['AUTH_REQUIRED', 'STOPPED', 'REQUEST_DENIED', 'SESSION_DENIED', 'TOKEN_SCOPE_MISMATCH', 'TRIAL_EXPIRED', 'ISSUANCE_OUTCOME_UNKNOWN'];
        socket.end(JSON.stringify({ ok: false, error: allowed.includes(error.message) ? error.message : 'REQUEST_FAILED' }) + '\n');
      }
    });
  });
  return new Promise((accept, reject) => {
    server.once('error', reject);
    server.listen(path, () => {
      try {
        if (gid !== undefined) chownSync(path, process.getuid(), gid);
        chmodSync(path, mode);
        accept(server);
      } catch (error) { server.close(); reject(error); }
    });
  });
}

export function socketRequest(path, request) {
  return new Promise((accept, reject) => {
    const client = createConnection(path);
    let body = '';
    client.setTimeout(20000, () => client.destroy(new Error('RELAY_TIMEOUT')));
    client.on('connect', () => client.write(JSON.stringify(request) + '\n'));
    client.on('data', (chunk) => {
      body += chunk.toString('utf8');
      if (Buffer.byteLength(body) > 16384) client.destroy(new Error('INVALID_RELAY_RESPONSE'));
    });
    client.on('error', reject);
    client.on('end', () => {
      try {
        const response = JSON.parse(body);
        if (!response.ok) throw new Error(response.error ?? 'RELAY_DENIED');
        accept(response.value);
      } catch (error) { reject(error); }
    });
  });
}

export async function startRelay(config) {
  requireTrialOpen(config);
  const relay = createRelay(config);
  const tool = await serveSocket(config.toolSocket, (request) => request.action === 'reject' ? relay.reject(request) : relay.get(request), { mode: 0o660, gid: config.toolGid });
  let closing;
  const stop = () => closing ??= (async () => {
    tool.close();
    // Remove the socket name immediately to refuse new requests during revocation.
    if (existsSync(config.toolSocket)) unlinkSync(config.toolSocket);
    return relay.stop();
  })().finally(() => { closing = undefined; });
  const deadline = trialDeadline(config.trialEndsAt);
  const timer = deadline === Infinity ? null : setTimeout(() => {
    stop().then(result => console.error(JSON.stringify({ event: 'trial-expired', ...result }))).catch(() => console.error('TRIAL_STOP_FAILED'));
  }, Math.max(0, deadline - Date.now()));
  timer?.unref();
  const admin = await serveSocket(config.adminSocket, async (request) => {
    if (exactKeys(request, ['version', 'action', 'credentials']) && request.version === 1 && request.action === 'replace') {
      relay.replace(request.credentials); return { replaced: true };
    }
    if (exactKeys(request, ['version', 'action']) && request.version === 1) {
      if (request.action === 'stop') return stop();
      if (request.action === 'clear') { relay.clear(); return { cleared: true }; }
      if (request.action === 'status') return relay.status();
    }
    throw new Error('REQUEST_DENIED');
  }, { mode: 0o660, gid: config.adminGid });
  const shutdown = async () => {
    clearTimeout(timer);
    const result = await stop();
    // Counts and expiry only; tokens and SDK responses are never logged.
    console.error(JSON.stringify(result));
    admin.close();
    process.exit(cleanStop(result) ? 0 : 2);
  };
  process.once('SIGTERM', shutdown);
  process.once('SIGINT', shutdown);
  return { relay, tool, admin, stop, shutdown };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    await startRelay(readTrustedConfig(process.argv[2]));
  } catch { console.error('RELAY_START_FAILED'); process.exitCode = 1; }
}

export const permissions = Object.freeze({
  git: Object.freeze({ contents: 'write', metadata: 'read' }),
  pr: Object.freeze({ pull_requests: 'write', metadata: 'read' }),
  'git-workflow': Object.freeze({ contents: 'write', metadata: 'read', workflows: 'write' }),
});
// RFC 6750 bearer syntax. Tokens are opaque, including stateless GitHub tokens.
export const validToken = (value) => typeof value === 'string' && value.length <= 8192 && /^[A-Za-z0-9._~+\/-]+=*$/.test(value);
export function exactKeys(value, keys) {
  return value !== null && typeof value === 'object' && !Array.isArray(value) &&
    JSON.stringify(Object.keys(value).sort()) === JSON.stringify([...keys].sort());
}
export function parseRequest(value, allowed = ['git', 'pr']) {
  if (!exactKeys(value, ['version', 'purpose']) || value.version !== 1 ||
      !allowed.includes(value.purpose) || !Object.hasOwn(permissions, value.purpose)) throw new Error('REQUEST_DENIED');
  return value.purpose;
}
export function checkToken(value, config, purpose, now = Date.now()) {
  const expected = permissions[purpose];
  if (!expected || !value || !validToken(value.token) ||
      !Number.isFinite(Date.parse(value.expires_at)) || Date.parse(value.expires_at) <= now + 300000 ||
      Date.parse(value.expires_at) > now + 3660000 ||
      !Array.isArray(value.repositories) || value.repositories.length !== 1 || value.repositories[0].id !== config.repositoryId ||
      !exactKeys(value.permissions, Object.keys(expected)) ||
      Object.entries(expected).some(([key, access]) => value.permissions[key] !== access)) throw new Error('TOKEN_SCOPE_MISMATCH');
  return { token: value.token, expires_at: value.expires_at, repositoryId: config.repositoryId, purpose };
}
export async function githubRequest(path, token, { method = 'GET', body, fetcher = fetch } = {}) {
  // Callers construct paths from validated configuration; never follow redirects.
  const response = await fetcher(`https://api.github.com${path}`, {
    method, redirect: 'error', signal: AbortSignal.timeout(15000),
    headers: { accept: 'application/vnd.github+json', authorization: `Bearer ${token}`,
      'x-github-api-version': '2026-03-10', 'user-agent': 'abservice-development-auth', 'content-type': 'application/json' },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  if (!response.ok) throw new Error(`GITHUB_${response.status}`);
  return response.status === 204 ? null : response.json();
}

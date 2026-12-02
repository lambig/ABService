import { createPrivateKey, sign } from 'node:crypto';
import { checkToken, githubRequest, parseRequest, permissions } from './protocol.mjs';
import { trialDeadline, requireTrialOpen } from './policy.mjs';

export function appJwt(pem, appId, now) {
  const key = createPrivateKey(pem);
  if (key.asymmetricKeyType !== 'rsa') throw new Error('INVALID_APP_KEY');
  const seconds = Math.floor(now / 1000);
  const encode = (value) => Buffer.from(JSON.stringify(value)).toString('base64url');
  const text = `${encode({ alg: 'RS256', typ: 'JWT' })}.${encode({ iat: seconds - 60, exp: seconds + 540, iss: String(appId) })}`;
  return `${text}.${sign('RSA-SHA256', Buffer.from(text), key).toString('base64url')}`;
}
export function validateManifest(config) {
  trialDeadline(config?.trialEndsAt);
  if (!config || !/^\d{12}$/.test(config.accountId) || !/^AROA[A-Z0-9]+$/.test(config.callerRoleId) ||
      ![config.appId, config.installationId, config.repositoryId].every((id) => Number.isSafeInteger(id) && id > 0) ||
      !/^\/[A-Za-z0-9_./-]+$/.test(config.keyParameter) ||
      !Array.isArray(config.purposes) || !config.purposes.length ||
      config.purposes.some((purpose) => !Object.hasOwn(permissions, purpose))) throw new Error('INVALID_MANIFEST');
  return config;
}
export function createIssuer(config, { readKey, request = githubRequest, now = Date.now, report = () => {} }) {
  validateManifest(config);
  return async (event) => {
    const reply = (statusCode, body) => ({ statusCode, headers: { 'content-type': 'application/json', 'cache-control': 'no-store' }, body: JSON.stringify(body) });
    try {
      const iam = event?.requestContext?.authorizer?.iam;
      if (event?.version !== '2.0' || event.rawPath !== '/' || event.rawQueryString !== '' ||
          event.requestContext?.http?.method !== 'POST' || iam?.accountId !== config.accountId ||
          !iam?.userId?.startsWith(`${config.callerRoleId}:`) ||
          !iam?.userArn?.startsWith(`arn:aws:sts::${config.accountId}:assumed-role/`)) return reply(403, { error: 'CALLER_DENIED' });
      if (event.isBase64Encoded || typeof event.body !== 'string' || Buffer.byteLength(event.body) > 1024) return reply(400, { error: 'REQUEST_DENIED' });
      const purpose = parseRequest(JSON.parse(event.body), config.purposes);
      if (purpose !== 'pr') requireTrialOpen(config, now());
      const pem = await readKey(config.keyParameter);
      if (typeof pem !== 'string' || Buffer.byteLength(pem) > 4096) throw new Error('INVALID_APP_KEY');
      const jwt = appJwt(pem, config.appId, now());
      if (purpose !== 'pr') requireTrialOpen(config, now());
      const issued = await request(`/app/installations/${config.installationId}/access_tokens`, jwt, {
        method: 'POST', body: { repository_ids: [config.repositoryId], permissions: permissions[purpose] },
      });
      try {
        if (purpose !== 'pr') requireTrialOpen(config, now());
        return reply(200, checkToken(issued, config, purpose, now()));
      } catch (error) {
        if (typeof issued?.token === 'string') await request('/installation/token', issued.token, { method: 'DELETE' }).catch(() => {});
        throw error;
      }
    } catch (error) {
      // Never echo request, SDK exceptions, App keys, JWTs or tokens into logs/responses.
      const reason = ['REQUEST_DENIED', 'INVALID_APP_KEY', 'TOKEN_SCOPE_MISMATCH', 'TRIAL_EXPIRED'].includes(error.message) || /^GITHUB_\d{3}$/.test(error.message)
        ? error.message : ['AccessDeniedException', 'ParameterNotFound', 'InvalidKeyId'].includes(error.name) ? error.name : 'DEPENDENCY_FAILED';
      report({ event: 'issuance-denied', reason });
      return reply(403, { error: 'ISSUANCE_DENIED' });
    }
  };
}

let production;
export async function handler(event) {
  if (!production) {
    const { SSMClient, GetParameterCommand } = await import('@aws-sdk/client-ssm');
    const client = new SSMClient({ maxAttempts: 2 });
    production = createIssuer(JSON.parse(process.env.AUTH_MANIFEST), {
      readKey: async (Name) => (await client.send(new GetParameterCommand({ Name, WithDecryption: true }))).Parameter?.Value,
      report: (event) => console.error(JSON.stringify(event)),
    });
  }
  return production(event);
}

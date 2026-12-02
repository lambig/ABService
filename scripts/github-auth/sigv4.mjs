import { createHash, createHmac } from 'node:crypto';
const hash = (text) => createHash('sha256').update(text).digest('hex');
const hmac = (key, text) => createHmac('sha256', key).update(text).digest();

export function functionUrl(value) {
  const url = new URL(value);
  const match = /^([a-z0-9]+)\.lambda-url\.([a-z0-9-]+)\.on\.aws$/.exec(url.hostname);
  if (!match || url.protocol !== 'https:' || url.port || url.username || url.password || url.search || url.hash || url.pathname !== '/') throw new Error('INVALID_FUNCTION_URL');
  return { url: url.href, host: url.hostname, region: match[2] };
}
export function signedRequest(endpoint, credentials, body, now = Date.now()) {
  const { host, region } = functionUrl(endpoint);
  if (!credentials || !Number.isFinite(Date.parse(credentials.Expiration)) || Date.parse(credentials.Expiration) <= now + 30000 ||
      !['AccessKeyId', 'SecretAccessKey', 'SessionToken'].every((key) => typeof credentials[key] === 'string' && credentials[key].length > 0 && !/[\r\n]/.test(credentials[key]))) throw new Error('AUTH_REQUIRED');
  const date = new Date(now).toISOString().replace(/[:-]|\.\d{3}/g, '');
  const day = date.slice(0, 8);
  const payloadHash = hash(body);
  const headers = { 'content-type': 'application/json', host, 'x-amz-content-sha256': payloadHash, 'x-amz-date': date, 'x-amz-security-token': credentials.SessionToken };
  const names = Object.keys(headers).sort();
  const canonical = ['POST', '/', '', names.map((name) => `${name}:${headers[name]}\n`).join(''), names.join(';'), payloadHash].join('\n');
  const scope = `${day}/${region}/lambda/aws4_request`;
  const key = hmac(hmac(hmac(hmac(`AWS4${credentials.SecretAccessKey}`, day), region), 'lambda'), 'aws4_request');
  const signature = hmac(key, `AWS4-HMAC-SHA256\n${date}\n${scope}\n${hash(canonical)}`).toString('hex');
  headers.authorization = `AWS4-HMAC-SHA256 Credential=${credentials.AccessKeyId}/${scope}, SignedHeaders=${names.join(';')}, Signature=${signature}`;
  return { method: 'POST', headers, body, redirect: 'error', signal: AbortSignal.timeout(15000) };
}

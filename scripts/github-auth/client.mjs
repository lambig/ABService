import { socketRequest } from './relay.mjs';
import { validToken } from './protocol.mjs';
export function clientConfig(env = process.env) {
  const repository = env.AB_AUTH_REPOSITORY;
  const repositoryId = Number(env.AB_AUTH_REPOSITORY_ID);
  const socket = env.AB_AUTH_SOCKET;
  const gitPurpose = env.AB_AUTH_GIT_PURPOSE ?? 'git';
  if (!/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(repository ?? '') || !Number.isSafeInteger(repositoryId) || repositoryId < 1 || !socket?.startsWith('/')) throw new Error('AUTH_CONFIG_REQUIRED');
  if (!['git', 'git-workflow'].includes(gitPurpose)) throw new Error('AUTH_CONFIG_REQUIRED');
  return { repository, repositoryId, socket, gitPurpose };
}
export async function getToken(purpose, config = clientConfig()) {
  const value = await socketRequest(config.socket, { version: 1, purpose });
  if (value?.repositoryId !== config.repositoryId || value?.purpose !== purpose ||
      !validToken(value.token) ||
      !Number.isFinite(Date.parse(value.expires_at)) || Date.parse(value.expires_at) <= Date.now()) throw new Error('TOKEN_SCOPE_MISMATCH');
  return value.token;
}
export async function rejectToken(purpose, config = clientConfig()) {
  await socketRequest(config.socket, { version: 1, purpose, action: 'reject' });
}

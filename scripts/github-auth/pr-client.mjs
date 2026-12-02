#!/usr/bin/env node
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { clientConfig, getToken, rejectToken } from './client.mjs';
import { exactKeys, githubRequest } from './protocol.mjs';

export function prRequest(operation, value, repository) {
  const root = `/repos/${repository}/pulls`;
  if (operation === 'create' && exactKeys(value, ['title', 'body', 'head', 'base', 'draft']) &&
      typeof value.title === 'string' && value.title.length > 0 && typeof value.body === 'string' &&
      /^(feat|fix|chore|docs|refactor|test|work)\/[A-Za-z0-9][A-Za-z0-9._/-]*$/.test(value.head) && !value.head.includes('..') &&
      value.base === 'main' && typeof value.draft === 'boolean') return { path: root, method: 'POST', body: value };
  if (operation === 'update' && exactKeys(value, ['number', 'title', 'body']) && Number.isSafeInteger(value.number) && value.number > 0 &&
      typeof value.title === 'string' && value.title.length > 0 && typeof value.body === 'string') return { path: `${root}/${value.number}`, method: 'PATCH', body: { title: value.title, body: value.body } };
  if (operation === 'get' && exactKeys(value, ['number']) && Number.isSafeInteger(value.number) && value.number > 0) return { path: `${root}/${value.number}`, method: 'GET' };
  throw new Error('PR_OPERATION_DENIED');
}
export async function executePr(operation, value, config = clientConfig(), request = githubRequest) {
  const selected = prRequest(operation, value, config.repository);
  const invoke = async (path, options) => {
    let token = await getToken('pr', config);
    try { return await request(path, token, options); }
    catch (error) {
      if (error.message !== 'GITHUB_401') throw error;
      await rejectToken('pr', config);
      token = await getToken('pr', config);
      return request(path, token, options);
    }
  };
  const saved = await invoke(selected.path, selected);
  if (operation === 'get') return saved;
  const readback = await invoke(`/repos/${config.repository}/pulls/${saved.number}`, { method: 'GET' });
  if (readback.title !== value.title || readback.body !== value.body) throw new Error('PR_READBACK_MISMATCH');
  return readback;
}
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    const result = await executePr(process.argv[2], JSON.parse(readFileSync(process.argv[3], 'utf8')));
    console.log(JSON.stringify({ number: result.number, url: result.html_url, title: result.title, body: result.body }));
  } catch { console.error('PR_OPERATION_FAILED'); process.exitCode = 1; }
}

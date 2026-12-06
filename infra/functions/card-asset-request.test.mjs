import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { runInNewContext } from 'node:vm';
import { routeCardAsset } from './card-asset-request.mjs';

const hash = 'a'.repeat(64);
const request = (uri, method = 'GET') => ({
  uri, method,
  querystring: { v: { value: 'unchanged' } },
  cookies: { session: { value: 'synthetic' } },
  headers: { host: { value: 'example.test' }, authorization: { value: 'synthetic-test-only' } },
});
test('canonical card GET and HEAD select the existing public origin and exact stored object only', () => {
  for (const method of ['GET', 'HEAD']) for (const size of [96, 192, 288]) {
    const input = request(`/assets/_public/card-v1/${hash}/${size}.webp`, method);
    const before = structuredClone(input), selected = [];
    assert.equal(routeCardAsset(input, id => selected.push(id)), input);
    assert.deepEqual(selected, ['public']);
    assert.deepEqual(input, { ...before, uri: `/_astro/card-v1/${hash}/${size}.webp` });
  }
});
test('ordinary assets, other routes and noncanonical or unsupported card requests are untouched', () => {
  for (const [uri, method] of [
    ['/assets/example.jpg', 'GET'], ['/assets/_public/other/file.webp', 'HEAD'],
    ['/', 'GET'], ['/albums', 'GET'], ['/admin', 'GET'], ['/offline-player', 'GET'], ['/api/v1/albums', 'GET'],
    [`/_astro/card-v1/${hash}/96.webp`, 'GET'],
    [`/assets/_public/card-v1/${hash}/96.webp`, 'POST'],
    [`/assets/_public/card-v1/${hash}/96.webp/extra`, 'GET'],
    [`/assets/_public/card-v1/${hash}/96.webp%2fextra`, 'GET'],
    [`/assets/_public/card-v1/${hash}/../96.webp`, 'GET'],
    [`/assets/_public/card-v1/${hash.toUpperCase()}/96.webp`, 'GET'],
    [`/assets/_public/card-v1/${hash}/97.webp`, 'GET'],
    [`/assets/_public/card-v1/${hash}/96.webp?x=1`, 'GET'],
    [`/assets/_public/card-v1/${hash}/96.webp\n`, 'GET'],
  ]) {
    const input = request(uri, method), before = structuredClone(input);
    assert.equal(routeCardAsset(input, () => assert.fail('Unexpected origin selection')), input);
    assert.deepEqual(input, before);
  }
});
test('origin-selection failure cannot silently send a rewritten key to the old origin', () => {
  const input = request(`/assets/_public/card-v1/${hash}/96.webp`), before = structuredClone(input);
  assert.throws(() => routeCardAsset(input, () => { throw new Error('selection rejected'); }), /selection rejected/);
  assert.deepEqual(input, before);
});
test('CloudFront template invokes only the configured-origin selector with the shared router', async () => {
  const template = await readFile(new URL('./card-asset-request.js.tftpl', import.meta.url), 'utf8');
  assert.ok(template.startsWith("import cf from 'cloudfront';"));
  const router = (await readFile(new URL('./card-asset-request.mjs', import.meta.url), 'utf8')).replace('export function', 'function');
  const selected = [];
  const handler = runInNewContext(template.replace("import cf from 'cloudfront';", '').replace('${router}', router) + '\nhandler', { cf: { selectRequestOriginById: id => selected.push(id) } });
  const input = request(`/assets/_public/card-v1/${hash}/192.webp`);
  assert.equal(handler({ request: input }), input);
  assert.deepEqual(selected, ['public']);
  assert.equal(input.uri, `/_astro/card-v1/${hash}/192.webp`);
  // This local test checks the call and request contract, not AWS OAC execution.
});

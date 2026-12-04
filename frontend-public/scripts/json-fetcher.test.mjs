import { expect, test, vi } from 'vitest';
import { createJsonFetcher } from '../src/lib/api/json-fetcher.ts';

const nextTurn = () => new Promise((resolve) => setImmediate(resolve));

test('bulk callers retain every result without overlapping response bodies', async () => {
  const paths = Array.from({ length: 150 }, (_, index) => `/items/${index}`);
  const releases = paths.map(() => Promise.withResolvers());
  const fetcher = vi.fn(async (url) => ({
    ok: true,
    json: () => releases[paths.indexOf(new URL(url).pathname)].promise.then(() => ({ url })),
  }));
  const request = createJsonFetcher('https://example.test', fetcher);
  const results = Promise.all(paths.map((path) => request(path)));
  for (const [index, release] of releases.entries()) {
    await nextTurn();
    expect(fetcher).toHaveBeenCalledTimes(index + 1);
    release.resolve();
  }
  expect(await results).toEqual(paths.map((path) => ({ url: `https://example.test${path}` })));
});

test('HTTP failure waits for non-empty response body cancellation before the next request', async () => {
  const cancellation = Promise.withResolvers();
  const events = vi.fn();
  const body = new ReadableStream({
    start(controller) {
      controller.enqueue(new TextEncoder().encode('service unavailable'));
    },
    cancel() {
      events('cancel-start');
      return cancellation.promise.then(() => events('cancel-end'));
    },
  });
  const request = createJsonFetcher('https://example.test', async (url) => {
    events(url);
    return url.endsWith('/first')
      ? new Response(body, { status: 503 })
      : Response.json({ retained: true });
  });
  const failed = expect(request('/first')).rejects.toThrow(/GET \/first.*HTTP 503/);
  const following = request('/next');
  try {
    await nextTurn();
    expect(events.mock.calls).toEqual([['https://example.test/first'], ['cancel-start']]);
  } finally {
    cancellation.resolve();
  }
  await failed;
  expect(await following).toEqual({ retained: true });
  expect(events.mock.calls).toEqual([
    ['https://example.test/first'],
    ['cancel-start'],
    ['cancel-end'],
    ['https://example.test/next'],
  ]);
});

test.each([
  ['http', () => Promise.resolve(new Response(null, { status: 503 })), /GET \/first.*HTTP 503/],
  ['network', () => Promise.reject(new Error('connection failed')), /connection failed/],
  ['json', () => Promise.resolve(new Response('invalid json')), /JSON/],
])('%s failure rejects its caller and releases the next request', async (_kind, fail, message) => {
  const fetcher = vi
    .fn()
    .mockImplementationOnce(fail)
    .mockResolvedValue(Response.json({ retained: true }));
  const request = createJsonFetcher('https://example.test', fetcher);
  const failed = request('/first');
  const following = request('/next');
  await expect(failed).rejects.toThrow(message);
  expect(await following).toEqual({ retained: true });
  expect(fetcher).toHaveBeenCalledTimes(2);
});

test('one build shares pending and completed paths while preserving sequential body consumption', async () => {
  const body = Promise.withResolvers();
  const fetcher = vi.fn(async (url) => ({
    ok: true,
    json: () => (url.endsWith('/album') ? body.promise : Promise.resolve({ other: true })),
  }));
  const request = createJsonFetcher('https://example.test', fetcher, { memoize: true });
  const first = request('/album');
  const same = request('/album');
  const next = request('/next');
  expect(same).toBe(first);
  await nextTurn();
  expect(fetcher).toHaveBeenCalledTimes(1);
  body.resolve({ title: 'Shared album' });
  expect(await first).toEqual({ title: 'Shared album' });
  expect(await next).toEqual({ other: true });
  expect(await request('/album')).toEqual({ title: 'Shared album' });
  expect(fetcher).toHaveBeenCalledTimes(2);
});

test('different pages and sorts are distinct, and a new build fetches fresh data', async () => {
  const fetcher = vi.fn(async (url) => Response.json({ url, revision: fetcher.mock.calls.length }));
  const first = createJsonFetcher('https://example.test', fetcher, { memoize: true });
  const paths = [
    '/albums?page=0&sort=date',
    '/albums?page=1&sort=date',
    '/albums?page=0&sort=title',
  ];
  const initial = await Promise.all(paths.map((path) => first(path)));
  expect(await Promise.all(paths.map((path) => first(path)))).toEqual(initial);
  expect(fetcher).toHaveBeenCalledTimes(3);
  const second = createJsonFetcher('https://example.test', fetcher, { memoize: true });
  expect(await second(paths[0])).toEqual({ url: 'https://example.test' + paths[0], revision: 4 });
});

test('development mode reads changed content on the next request', async () => {
  const fetcher = vi
    .fn()
    .mockResolvedValueOnce(Response.json({ title: 'Before' }))
    .mockResolvedValueOnce(Response.json({ title: 'After' }));
  const request = createJsonFetcher('https://example.test', fetcher, { memoize: false });
  expect(await request('/album')).toEqual({ title: 'Before' });
  expect(await request('/album')).toEqual({ title: 'After' });
  expect(fetcher).toHaveBeenCalledTimes(2);
});

test.each([
  ['HTTP', () => Promise.resolve(new Response(null, { status: 503 }))],
  ['network', () => Promise.reject(new Error('connection failed'))],
  ['JSON', () => Promise.resolve(new Response('invalid json'))],
])('%s failure remains a failure for every caller in that build', async (_kind, fail) => {
  const fetcher = vi
    .fn()
    .mockImplementationOnce(fail)
    .mockResolvedValueOnce(Response.json({ fresh: true }));
  const request = createJsonFetcher('https://example.test', fetcher, { memoize: true });
  const first = request('/album');
  expect(request('/album')).toBe(first);
  await expect(first).rejects.toThrow();
  await expect(request('/album')).rejects.toThrow();
  expect(fetcher).toHaveBeenCalledTimes(1);
  const nextBuild = createJsonFetcher('https://example.test', fetcher, { memoize: true });
  expect(await nextBuild('/album')).toEqual({ fresh: true });
});

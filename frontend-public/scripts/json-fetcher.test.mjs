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

test('queued callers receive a fresh deadline when their request starts and completed timers are cleared', async () => {
  vi.useFakeTimers();
  try {
    const firstBody = Promise.withResolvers();
    const secondBody = Promise.withResolvers();
    const signals = vi.fn();
    const fetcher = vi.fn(async (url, { signal }) => {
      signals(signal);
      return {
        ok: true,
        json: () => (url.endsWith('/first') ? firstBody.promise : secondBody.promise),
      };
    });
    const request = createJsonFetcher('https://example.test', fetcher, { timeoutMs: 100 });
    const first = request('/first');
    const second = request('/second');
    await vi.advanceTimersByTimeAsync(80);
    expect(fetcher).toHaveBeenCalledTimes(1);
    firstBody.resolve({ first: true });
    await expect(first).resolves.toEqual({ first: true });
    await vi.advanceTimersByTimeAsync(80);
    expect(signals.mock.calls.map(([signal]) => signal.aborted)).toEqual([false, false]);
    secondBody.resolve({ second: true });
    await expect(second).resolves.toEqual({ second: true });
    expect(vi.getTimerCount()).toBe(0);
  } finally {
    vi.useRealTimers();
  }
});

test.each(['headers', 'body'])(
  'a stalled %s response is aborted, shared within a build, and does not block later requests',
  async (stage) => {
    const { createServer } = await import('node:http');
    const paths = vi.fn();
    const server = createServer((req, res) => {
      paths(req.url);
      const stallBody = () => {
        res.writeHead(200, { 'content-type': 'application/json' });
        res.write('{"unfinished":');
      };
      const complete = () => {
        res.writeHead(200, { 'content-type': 'application/json' });
        res.end('{"retained":true}');
      };
      return req.url === '/stalled' ? (stage === 'body' ? stallBody() : undefined) : complete();
    });
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    try {
      const request = createJsonFetcher(`http://127.0.0.1:${server.address().port}`, fetch, {
        memoize: true,
        timeoutMs: 200,
      });
      const stalled = request('/stalled');
      expect(request('/stalled')).toBe(stalled);
      const next = request('/next');
      await expect(stalled).rejects.toThrow(/GET \/stalled.*200 ms/);
      await expect(next).resolves.toEqual({ retained: true });
      await expect(request('/stalled')).rejects.toThrow(/200 ms/);
      expect(paths.mock.calls).toEqual([['/stalled'], ['/next']]);
    } finally {
      server.closeAllConnections();
      await new Promise((resolve) => server.close(resolve));
    }
  },
);

test('a later development request retries after a timeout', async () => {
  vi.useFakeTimers();
  try {
    const fetcher = vi
      .fn()
      .mockImplementationOnce(
        (_url, { signal }) =>
          new Promise((_resolve, reject) => {
            signal.addEventListener('abort', () => reject(signal.reason), { once: true });
          }),
      )
      .mockResolvedValueOnce({ ok: true, json: async () => ({ refreshed: true }) });
    const request = createJsonFetcher('https://example.test', fetcher, { timeoutMs: 100 });
    const failure = expect(request('/same')).rejects.toThrow(/100 ms/);
    await vi.advanceTimersByTimeAsync(100);
    await failure;
    await expect(request('/same')).resolves.toEqual({ refreshed: true });
    expect(fetcher).toHaveBeenCalledTimes(2);
  } finally {
    vi.useRealTimers();
  }
});

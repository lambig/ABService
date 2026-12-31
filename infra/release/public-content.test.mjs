import assert from 'node:assert/strict';
import test from 'node:test';
import { changed, needsPublication, publicationTarget, readContent } from './public-content.mjs';
import { actions, relay } from './listener/relay.mjs';

const origin = 'https://public.example.test';
const id = '11111111-1111-4111-8111-111111111111';
const next = '22222222-2222-4222-8222-222222222222';
const fixture = () => {
  const state = { generation: id, album: { albumId: id, tracks: ['first'] },
    tunes: [],
    article: { articleId: next, tags: ['news'], events: ['day one'] },
    events: [{ name: 'event', expiresAt: '2099-01-02T00:00:00Z' }], site: [] };
  const request = async (url, options) => {
    assert.equal(options.cache, 'no-store');
    assert.equal(options.redirect, 'error');
    assert.equal(url.origin, origin);
    const page = Number(url.searchParams.get('page'));
    const list = (item, key) => ({ page, totalPages: item ? 2 : 0,
      items: item && page === 1 ? [{ [key]: item[key] }] : [] });
    const result = {
      'public-data-generation': { generation: state.generation },
      'published-tunes': { page, totalPages: state.tunes.length, items: state.tunes.slice(page, page + 1) },
      albums: list(state.album, 'albumId'), ['albums/' + id]: state.album,
      articles: list(state.article, 'articleId'), ['articles/' + next]: state.article,
      'events/upcoming': { items: state.events }, 'site-contents': { items: state.site },
    }[url.pathname.slice('/api/v1/'.length)];
    return Response.json(result, { headers: { 'Cache-Control': 'no-store' } });
  };
  return { state, request };
};

test('draft-only generations and expired events do not request a build', async () => {
  const { state, request } = fixture();
  const active = { generation: id, content: await readContent(origin, request) };
  state.generation = next;
  assert.equal(await needsPublication(origin, active, request), false);
  state.events = [];
  const latest = await readContent(origin, request);
  assert.equal(changed(active.content, latest, Date.parse('2099-01-03')), false);
  assert.equal(changed(active.content, latest, Date.parse('2099-01-01')), true);
});

test('addition, withdrawal and indirect detail changes are visible in both directions', async () => {
  for (const edit of [
    s => { s.album = null; }, s => { s.article = null; },
    s => { s.album.tracks.push('second'); }, s => { s.article.tags = ['change']; },
    s => { s.article.events = ['day two']; }, s => { s.events[0].name = 'other'; },
    s => { s.site.push({ key: 'site.name', content: 'new' }); },
  ]) {
    const { state, request } = fixture();
    const before = await readContent(origin, request);
    edit(state);
    state.generation = next;
    assert.equal(await needsPublication(origin, { generation: id, content: before }, request), true);
    assert.equal(changed(await readContent(origin, request), before), true);
  }
});

test('publishing, correcting and withdrawing a score change the anonymous projection', async () => {
  const { state, request } = fixture();
  const empty = await readContent(origin, request);
  state.tunes.push({ tuneId: id, published: true, scoreAbc: 'D2' },
    { tuneId: next, published: true, scoreAbc: 'E2' });
  state.generation = next;
  assert.equal(await needsPublication(origin, { generation: id, content: empty }, request), true);
  const published = await readContent(origin, request);
  state.tunes[1].scoreAbc = 'F2';
  assert.ok(changed(published, await readContent(origin, request)));
  state.tunes = [];
  assert.deepEqual(await readContent(origin, request), empty);
});

test('comparison fails closed on mixed generations or unavailable details', async () => {
  const { state, request } = fixture();
  const active = { generation: next, content: await readContent(origin, request) };
  await assert.rejects(needsPublication(origin, active, async (url, options) => {
    if (url.pathname.includes('articles')) state.generation = next;
    return request(url, options);
  }), /during comparison/);
  await assert.rejects(readContent(origin, (url, options) =>
    url.pathname.endsWith(id) ? new Response('', { status: 404 }) : request(url, options)), /query failed/);
});

test('one immediate dispatch, bounded retry and latest-state reconciliation after a build', async () => {
  const calls = [];
  let outstanding = true;
  const wake = relay({
    log: () => {}, sleep: async () => calls.push('retry'),
    needed: async () => outstanding,
    dispatch: async () => {
      calls.push('send');
      if (calls.length === 1) throw Error('network');
      return calls.length;
    },
    finished: async run => {
      calls.push('done');
      outstanding = run === 3; // another commit invalidated the first build
      return true;
    },
  });
  await Promise.all([wake(), wake(), wake()]);
  await wake(); // delayed duplicate after delivery
  assert.deepEqual(calls, ['send', 'retry', 'send', 'done', 'retry', 'send', 'done']);
});

test('restart rechecks durable state after exhausted attempts, without idle polling', async () => {
  let attempts = 0;
  let outstanding = true;
  const options = { log: () => {}, sleep: async () => {}, needed: async () => outstanding,
    dispatch: async () => { attempts++; throw Error('network'); } };
  await relay(options)();
  assert.equal(attempts, 5);
  await relay({ ...options, dispatch: async () => ++attempts, finished: async () => {
    outstanding = false;
    return true;
  } })();
  assert.equal(attempts, 6);
});

test('only the fixed main workflow is requested, without forwarding data or following redirects', async () => {
  const client = actions('example/operations', async () => 'test-only', async (url, options) => {
    assert.equal(options.redirect, 'error');
    if (options.method === 'POST') {
      assert.equal(url, 'https://api.github.com/repos/example/operations/actions/workflows/public-change.yml/dispatches');
      assert.deepEqual(JSON.parse(options.body), { ref: 'main' });
      return Response.json({ workflow_run_id: 123 });
    }
    assert.equal(url, 'https://api.github.com/repos/example/operations/actions/runs/123');
    return Response.json({ status: 'completed' });
  });
  assert.equal(await client.finished(await client.dispatch()), true);
});

test('comparison across five consecutive edits consumes the last commit without another wake', async () => {
  const { state, request } = fixture();
  const active = { generation: id, content: await readContent(origin, request) };
  state.generation = next;
  let edits = 0;
  let sent = 0;
  const wake = relay({
    log: () => {}, sleep: async () => assert.fail('edits are not failures'),
    needed: () => publicationTarget(origin, active, async (url, options) => {
      const result = await request(url, options);
      if (url.pathname.endsWith('site-contents') && edits < 5) {
        state.site = [{ key: 'site.name', content: String(++edits) }];
        state.generation = next.slice(0, -1) + edits;
        void wake();
      }
      return result;
    }),
    dispatch: async () => ++sent,
    finished: async () => {
      active.generation = state.generation;
      return true;
    },
  });
  await wake();
  assert.equal(edits, 5);
  assert.equal(sent, 1);
  assert.equal(active.generation, state.generation);
});

test('six successive deliveries each start immediately even within one drain', async () => {
  const { state, request } = fixture();
  const active = { generation: id, content: await readContent(origin, request) };
  let sent = 0;
  const edit = () => {
    state.generation = next.slice(0, -1) + sent;
    state.article.tags = [String(sent)];
  };
  const waits = [];
  const wake = relay({
    log: () => {}, sleep: async ms => waits.push(ms),
    needed: () => publicationTarget(origin, active, request),
    dispatch: async () => ++sent,
    finished: async () => {
      active.generation = state.generation;
      active.content = await readContent(origin, request);
      if (sent < 6) {
        edit();
        void wake();
      }
      return true;
    },
  });
  edit();
  await wake();
  assert.equal(sent, 6);
  assert.deepEqual(waits, []);
});

test('in-progress responses reset consecutive lookup failures without resending', async () => {
  let checks = 0;
  let sent = 0;
  let reconciled = false;
  const wake = relay({
    log: () => {}, sleep: async () => {},
    needed: async () => {
      if (checks === 12) reconciled = true;
      return !reconciled;
    },
    dispatch: async () => ++sent,
    finished: async () => {
      if (++checks % 2) throw Error('transient');
      return checks === 12;
    },
  });
  await wake();
  assert.equal(reconciled, true);
  assert.equal(sent, 1);
});

test('unchanged public content bounds retries even if draft generations advance', async () => {
  const { state, request } = fixture();
  const active = { generation: id, content: await readContent(origin, request) };
  state.article.tags = ['outstanding'];
  let sent = 0;
  const wake = relay({
    log: () => {}, sleep: async () => {},
    needed: () => {
      state.generation = next.slice(0, -1) + sent;
      return publicationTarget(origin, active, request);
    },
    dispatch: async () => ++sent, finished: async () => true,
  });
  await wake();
  assert.equal(sent, 5);
});

test('the final generation response cannot hide a new notification at the retry limit', async () => {
  const { state, request } = fixture();
  const active = { generation: id, content: await readContent(origin, request) };
  state.generation = next;
  state.site = [{ key: 'site.name', content: 'A' }];
  const sent = [];
  const waits = [];
  let reads = 0;
  const wake = relay({
    log: () => {}, sleep: async ms => waits.push(ms),
    needed: () => publicationTarget(origin, active, async (url, options) => {
      const result = await request(url, options);
      if (sent.length === 5 && url.pathname.endsWith('generation') && ++reads === 2) {
        state.site[0].content = 'B';
        state.generation = next.slice(0, -1) + '3';
        void wake();
      }
      return result;
    }),
    dispatch: async () => sent.push(state.site[0].content),
    finished: async () => {
      if (state.site[0].content === 'B') active.generation = state.generation;
      return true;
    },
  });
  await wake();
  assert.deepEqual(sent, ['A', 'A', 'A', 'A', 'A', 'B']);
  assert.deepEqual(waits, [2000, 4000, 8000, 16000]);
});

test('exhaustion survives duplicate and draft wakes until a new target or convergence', async () => {
  const { state, request } = fixture();
  const active = { generation: id, content: await readContent(origin, request) };
  state.generation = next;
  state.article.tags = ['A'];
  let sent = 0;
  const waits = [];
  const wake = relay({
    log: () => {}, sleep: async ms => waits.push(ms),
    needed: () => publicationTarget(origin, active, request),
    dispatch: async () => ++sent,
    finished: async () => {
      if (sent > 5) active.generation = state.generation;
      return true;
    },
  });
  await wake();
  assert.equal(sent, 5);
  state.generation = next.slice(0, -1) + '3';
  await wake();
  await wake();
  assert.equal(sent, 5);
  state.article.tags = ['B'];
  state.generation = next.slice(0, -1) + '4';
  await wake();
  assert.equal(sent, 6);
  assert.deepEqual(waits, [2000, 4000, 8000, 16000]);
});

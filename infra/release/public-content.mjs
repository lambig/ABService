import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readGeneration } from './generation.mjs';

// Use the same anonymous projections and ordering as frontend-public. Never hash
// edit revisions or the generation itself. Array order affects rendered pages.
const digest = value => createHash('sha256').update(JSON.stringify(value, (_, entry) =>
  entry && typeof entry === 'object' && !Array.isArray(entry)
    ? Object.fromEntries(Object.entries(entry).sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0))
    : entry)).digest('hex');

export const readContent = async (base, request = fetch) => {
  const get = async path => {
    const response = await request(new URL('/api/v1/' + path, base), {
      cache: 'no-store', redirect: 'error', signal: AbortSignal.timeout(15000),
      headers: { 'Cache-Control': 'no-cache' },
    });
    assert.equal(response.status, 200, 'Public query failed');
    return response.json();
  };
  const list = async path => {
    const result = await get(path);
    assert.ok(Array.isArray(result.items));
    return result;
  };
  const collection = async (name, key, order = '') => {
    const entries = [];
    let pages;
    for (let page = 0; page === 0 || page < pages; page++) {
      const result = await list(`${name}?page=${page}&size=100${order ? '&sort=' + order : ''}`);
      assert.equal(result.page, page);
      assert.ok(Number.isSafeInteger(result.totalPages) && result.totalPages >= 0);
      pages ??= result.totalPages;
      assert.equal(result.totalPages, pages);
      for (const item of result.items) {
        const id = item[key];
        assert.match(id, /^[a-f0-9-]{36}$/);
        // The published tune list already contains the complete score and metadata.
        if (name === 'published-tunes') {
          assert.equal(item.published, true);
          entries.push(digest(item));
          continue;
        }
        const detail = await get(`${name}/${id}`);
        assert.equal(detail[key], id);
        entries.push(digest([item, detail]));
      }
    }
    return entries;
  };
  const albums = await collection('albums', 'albumId', 'releaseDate&direction=desc');
  const articles = await collection('articles', 'articleId', 'publishedAt');
  const tunes = await collection('published-tunes', 'tuneId');
  const site = (await list('site-contents')).items;
  const events = (await list('events/upcoming')).items.map(event => {
    const until = Date.parse(event.expiresAt.replace(/^\+(\d{5})-/, '+0$1-'));
    assert.ok(Number.isSafeInteger(until));
    return { until, hash: digest(event) };
  });
  return { hash: digest(tunes.length ? [albums, articles, site, tunes] : [albums, articles, site]), events };
};

// Expired entries are already hidden by the browser. Their disappearance from
// the API must not turn a later draft save into a public edit.
export const changed = (previous, latest, now = Date.now()) => {
  const visible = content => {
    assert.match(content.hash, /^[a-f0-9]{64}$/);
    return content.events.filter(({ until, hash }) => {
      assert.ok(Number.isSafeInteger(until));
      assert.match(hash, /^[a-f0-9]{64}$/);
      return until > now;
    }).map(event => event.hash);
  };
  return digest(visible(previous)) !== digest(visible(latest)) || previous.hash !== latest.hash;
};

export class GenerationChanged extends Error {}

// The key identifies the outstanding content relative to the completed delivery.
// A draft changes the DB generation without changing that key.
export const publicationTarget = async (base, active, request = fetch) => {
  if (!active?.content) return null;
  const before = await readGeneration(base, request);
  if (before === active.generation) return null;
  let latest;
  try {
    latest = await readContent(base, request);
  } finally {
    // A concurrent withdrawal can also make a previously listed detail return 404.
    if (await readGeneration(base, request) !== before) {
      throw new GenerationChanged('Public data changed during comparison');
    }
  }
  return changed(active.content, latest) ? digest([active.generation, latest]) : null;
};

export const needsPublication = async (...args) => Boolean(await publicationTarget(...args));

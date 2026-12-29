import assert from 'node:assert/strict';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

export const isSlug = value => typeof value === 'string' && value.length <= 96 && Buffer.byteLength(value) <= 240
  && /^[a-z0-9\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}ー]+(?:-[a-z0-9\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}ー]+)*$/u.test(value)
  && !uuid.test(value) && value !== 'page';

const sections = ['albums', 'articles'];
const uuid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;

// Retain only names and owners in private manifests, including incomplete deliveries.
// Do not restore an older name pool when rolling the live files back.
const combine = (history, sets) => Object.fromEntries(sections.map(section => {
  const paths = {};
  const owners = new Set();
  for (const set of sets) {
    if (set === undefined) continue;
    const entries = set[section];
    assert.ok(entries && typeof entries === 'object' && !Array.isArray(entries));
    for (const [id, slug] of Object.entries(entries)) {
      assert.ok(isSlug(slug), 'Invalid public slug');
      const key = history && section === 'articles' ? id.split(':')[0] + ':' + slug.slice(-10) : id;
      if (section === 'articles') assert.match(slug, /-\d{4}-\d{2}-\d{2}$/);
      assert.ok(uuid.test(id) || (id === key && uuid.test(id.split(':')[0]) && history && section === 'articles'));
      if (paths[key] === slug) continue;
      assert.ok(!paths[key] && !owners.has(slug), 'Public path reassignment');
      paths[key] = slug;
      owners.add(slug);
    }
  }
  return [section, paths];
}));

export const mergeRoutes = (...sets) => combine(true, sets);
const activeRoutes = set => combine(false, [set]);

export const prepareRoutes = (directory, history) => {
  for (const section of sections) {
    writeFileSync(join(directory, section + '-previous.json'), JSON.stringify(history[section]));
  }
};

// Older deployed sources do not write either file during a content-only rebuild.
export const readRoutes = directory => {
  const file = section => join(directory, section + '.json');
  if (!directory || !sections.some(section => existsSync(file(section)))) return undefined;
  return activeRoutes(Object.fromEntries(sections.map(section => [
    section, JSON.parse(readFileSync(file(section), 'utf8')),
  ])));
};

export const redirectFiles = entry => {
  if (entry.redirects === undefined) return [];
  const routes = activeRoutes(entry.redirects);
  const files = new Set(entry.files.map(({path}) => path));
  return sections.flatMap(section => Object.entries(routes[section]).map(([id, slug]) => {
    const key = section + '/' + id + '/index.html';
    assert.ok(files.has(key) && files.has(section + '/' + slug + '/index.html'), 'Missing redirect or destination');
    return { key, slug };
  }));
};

import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildPublic } from './build-public.mjs';
import { needsPublication, readContent } from './public-content.mjs';
import { readGeneration } from './generation.mjs';
import { stack } from '../../e2e/src/support/config.ts';
import { seedDraftAlbum, seedDraftArticle, publishAlbum, publishArticle, unpublishAlbum,
  deleteAlbum, deleteArticle, upsertSiteContent } from '../../e2e/src/support/admin-api.ts';

// Runs after Playwright against its dedicated, already-started E2E database. No AWS calls.
const root = fileURLToPath(new URL('../../', import.meta.url));
const publicRoot = join(root, 'frontend-public/dist');
const metadataPath = join(mkdtempSync(join(tmpdir(), 'generation-acceptance-')), 'build.json');
const codeSha = execFileSync('git', ['-C', root, 'rev-parse', 'HEAD'], { encoding: 'utf8' }).trim();
const generate = () => readGeneration(stack.backendBaseUrl);
const build = () => execFileSync(process.platform === 'win32' ? 'npm.cmd' : 'npm', ['run', 'build:public'], {
  cwd: root, stdio: 'inherit', shell: process.platform === 'win32',
  env: { ...process.env, API_BASE_URL: stack.backendBaseUrl, ASTRO_TELEMETRY_DISABLED: '1' },
});
const checkedBuild = (generatePages = build) => buildPublic({ codeSha, publicRoot, metadataPath,
  generation: generate, content: () => readContent(stack.backendBaseUrl), build: generatePages });
const html = (path) => readFileSync(join(publicRoot, path), 'utf8');
const tunePath = '/api/v1/tunes';
const writeTune = async (suffix, method = 'POST', fields) => {
  const response = await fetch(stack.backendBaseUrl + tunePath + suffix, {
    method, headers: { Authorization: 'Bearer ' + stack.adminApiKey, 'Content-Type': 'application/json' },
    body: JSON.stringify(fields),
  });
  assert.ok(response.ok, 'Tune API ' + response.status);
  return response;
};
const score = 'X:1\nM:4/4\nL:1/8\nK:D\nDEFG A2 A2 | BAGF E2 D2 |]';
const initial = { generation: await generate(), content: await readContent(stack.backendBaseUrl) };
const catalogNumber = 'GEN-' + Date.now();
const albumPage = 'albums/' + catalogNumber.toLowerCase() + '/index.html';
const albumId = await seedDraftAlbum({ title: 'Generation acceptance album', releaseDate: '2026-01-01',
  artistDisplayName: 'Acceptance artist', artistSortKey: 'acceptance', catalogNumber });
const articleId = await seedDraftArticle({ articleType: 'ALBUM', title: 'Generation acceptance article',
  body: 'Generation acceptance body', bodyFormat: 'PLAIN_TEXT', introShort: 'Generation acceptance introduction', albumId });
const { tuneId } = await (await writeTune('', 'POST', {
  title: 'Isolated generation score', tuneKind: 'ORIGINAL', scoreAbc: score,
})).json();
try {
  assert.equal(await needsPublication(stack.backendBaseUrl, initial), false, 'drafts must not trigger a build');
  await writeTune('/' + tuneId + '/publish?revision=0');
  assert.equal(await needsPublication(stack.backendBaseUrl, initial), true, 'only the tune is published');
  await publishAlbum(albumId);
  assert.equal(await needsPublication(stack.backendBaseUrl, initial), true);
  await publishArticle(articleId);
  const first = await checkedBuild();
  assert.equal(first.generation, await generate());
  assert.ok(html(`tunes/${tuneId}/index.html`).includes('DEFG A2 A2'));
  assert.ok(html('tunes/index.html').includes(tuneId));
  assert.match(html(`articles/${articleId}/index.html`), /Generation acceptance body/);
  assert.ok(html(albumPage).includes('Generation acceptance album'));
  assert.ok(html(`albums/${albumId}/index.html`).includes('0;url=/albums/' + catalogNumber.toLowerCase() + '/'));
  assert.ok(html('albums/index.html').includes('href="/albums/' + catalogNumber.toLowerCase() + '"'));
  assert.ok(html('articles/index.html').includes(articleId));

  // A completed Astro build is still rejected when a save happened before its closing generation read.
  await assert.rejects(checkedBuild(async () => {
    build();
    await upsertSiteContent({ key: 'test.generation', content: 'Changed during build ' + tuneId, contentFormat: 'PLAIN_TEXT' });
  }), /changed during SSG/);
  assert.equal(existsSync(metadataPath), false);

  const published = { generation: await generate(), content: await readContent(stack.backendBaseUrl) };
  await writeTune('/' + tuneId + '/unpublish?revision=1');
  assert.equal(await needsPublication(stack.backendBaseUrl, published), true, 'only the tune was withdrawn');
  await unpublishAlbum(albumId);
  const withdrawn = await generate();
  assert.notEqual(withdrawn, first.generation);
  for (const path of [`/api/v1/albums/${albumId}`, `/api/v1/articles/${articleId}`]) {
    const response = await fetch(`${stack.backendBaseUrl}${path}`);
    assert.equal(response.status, 404);
    assert.ok(response.headers.get('content-type').startsWith('application/problem+json'));
  }
  assert.equal(await needsPublication(stack.backendBaseUrl, published), true);
  const latest = await checkedBuild();
  assert.equal(latest.generation, withdrawn);
  assert.equal(existsSync(join(publicRoot, albumPage)), false);
  assert.equal(existsSync(join(publicRoot, `albums/${albumId}/index.html`)), false);
  assert.equal(existsSync(join(publicRoot, `articles/${articleId}/index.html`)), false);
  assert.equal(existsSync(join(publicRoot, `tunes/${tuneId}/index.html`)), false);
  const pages = latest.files.filter(({ path }) => path.endsWith('.html')).map(({ path }) => html(path));
  assert.ok(pages.every((page) => !page.includes(albumId) && !page.includes(articleId)),
    'Withdrawn references must disappear from home, lists, pagination and detail pages');
  assert.ok(pages.every(page => !page.includes(tuneId) && !page.includes('DEFG A2 A2')),
    'Withdrawn tune links and notation must disappear');
  console.log('Public generation acceptance passed: real save -> checked Astro build -> concurrent save rejected -> withdrawal and linked article removed.');
} finally {
  const current = await (await writeTune('/' + tuneId, 'GET')).json();
  await writeTune('/' + tuneId + '?revision=' + current.revision, 'DELETE');
  await deleteArticle(articleId);
  await deleteAlbum(albumId);
}

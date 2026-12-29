import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { createServer } from 'node:http';
import { spawn, execFileSync } from 'node:child_process';
import { mkdir, readFile, readdir, realpath, symlink, writeFile } from 'node:fs/promises';
import { dirname, join, resolve, basename } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { exportFrontend } from './build-memory-source.mjs';
import { sourceInput } from '../source-input.mjs';

const { values } = parseArgs({ options: {
  output: { type: 'string' }, revision: { type: 'string' },
  cases: { type: 'string', default: 'small,medium,large,large-body,plain-body' },
  repeats: { type: 'string', default: '2' },
} });
const repo = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
assert.equal(process.platform, 'linux', 'The process RSS units and process-group cleanup are validated on Linux.');
assert.match(values.revision ?? '', /^[a-f0-9]{40}$/);
assert.ok(values.output, 'Choose a new output directory.');
assert.ok(process.allowedNodeEnvironmentFlags.has('--expose-gc'));
const repeats = Number(values.repeats);
assert.ok(Number.isInteger(repeats) && repeats >= 1 && repeats <= 5);
const cases = {
  smoke: { albums: 2, articles: 4, textBytes: 1024 },
  small: { albums: 25, articles: 50, textBytes: 8192 },
  medium: { albums: 100, articles: 500, textBytes: 8192 },
  large: { albums: 300, articles: 1500, textBytes: 8192 },
  'large-body': { albums: 100, articles: 500, textBytes: 65536 },
  'plain-body': { albums: 100, articles: 500, textBytes: 65536, albumReferences: false },
};
const selected = values.cases.split(',');
assert.ok(selected.every(name => Object.hasOwn(cases, name)));
// The experimental scripts may be uncommitted; product code must match the named revision.
sourceInput(repo).assertTrackedMatch(values.revision, [
  'frontend-public', 'packages', 'package.json', 'package-lock.json']);
const requestedOutput = resolve(repo, values.output);
const output = join(await realpath(dirname(requestedOutput)), basename(requestedOutput));
const frontend = await realpath(join(repo, 'frontend-public'));
assert.ok(output !== frontend && !output.startsWith(frontend + '/'), 'Output must be outside the copied frontend.');
await mkdir(output); // Refuse to overwrite an earlier measurement.
const source = join(output, 'source');
await exportFrontend(repo, values.revision, source);
await symlink(join(repo, 'node_modules'), join(source, 'node_modules'), 'dir');
const clientPath = join(source, 'src/lib/api/client.ts');
const client = await readFile(clientPath, 'utf8');
const marker = 'memoize: import.meta.env.PROD';
assert.equal(client.split(marker).length, 2);
const hash = data => createHash('sha256').update(data).digest('hex');
const manifest = [];
for (const path of (await readdir(source, { recursive: true })).sort()) {
  if (path.split('/').includes('node_modules')) continue;
  const bytes = await readFile(join(source, path)).catch(error => error.code === 'EISDIR' ? null : Promise.reject(error));
  if (bytes !== null) manifest.push({ path, sha256: hash(bytes) });
}
await writeFile(join(output, 'source-manifest.json'), JSON.stringify(manifest, null, 2) + '\n');
const report = { sourceRevision: values.revision, node: process.version,
  lockSha256: hash(await readFile(join(repo, 'package-lock.json'))),
  harnessSha256: hash(await readFile(fileURLToPath(import.meta.url))),
  sourceExporterSha256: hash(Buffer.concat(await Promise.all([
    readFile(join(repo, 'scripts/research/build-memory-source.mjs')),
    readFile(join(repo, 'scripts/source-input.mjs')),
  ]))),
  profilerSha256: hash(await readFile(join(repo, 'scripts/research/build-memory-profile.cjs'))),
  npm: execFileSync('npm', ['--version'], { encoding: 'utf8' }).trim(), platform: process.platform,
  architecture: process.arch, sourceManifestSha256: hash(JSON.stringify(manifest)),
  heapLimitMiB: 1024, sampleIntervalMs: 20, repeats, results: [],
  limits: ['Synthetic API; no DB, cover images, audio or production data.',
    'Astro process peak RSS is not a container/process-tree total; fixture-server memory is excluded.',
    'Sampled JS heap can miss short peaks. End-of-process forced-GC heap is not cache-only retention.',
    'The heap ceiling is an experimental safety bound, not an accepted product limit.'],
};

function fixture(spec) {
  const albumSummaries = Array.from({ length: spec.albums }, (_, i) => ({
    albumId: `album-${i}`, title: `Synthetic album ${i}`, releaseDate: '2024-01-01',
    artistDisplayName: 'Synthetic artist', catalogNumber: null, isdn: null,
    eventName: null, eventDate: null, eventPlace: null, eventSpaceNumber: null, eventCircleName: null,
    eventNote: null, publishedAt: '2024-01-01T00:00:00Z', coverImageUrl: null,
  }));
  const articleSummaries = Array.from({ length: spec.articles }, (_, i) => ({
    articleType: spec.albumReferences === false ? 'NOTE' : 'ALBUM', articleId: `article-${i}`, title: `Synthetic article ${i}`,
    introShort: 'Synthetic introduction', publishedAt: '2024-01-01T00:00:00Z', ...(spec.albumReferences === false ? {} : { albumId: `album-${i % spec.albums}` }),
  }));
  const text = id => `Synthetic text for ${id}: `.padEnd(spec.textBytes, 'x');
  const albums = new Map(albumSummaries.map(a => [a.albumId, { ...a, description: text(a.albumId),
    descriptionFormat: 'PLAIN_TEXT', basePrice: null, originalWorkNote: null, externalAudios: [], tracks: [] }]));
  const articles = new Map(articleSummaries.map(a => [a.articleId, { ...a, body: text(a.articleId), bodyFormat: 'PLAIN_TEXT', tags: [] }]));
  const paths = new Map(); let bytes = 0; let active = 0; let peakActive = 0;
  const server = createServer((req, res) => {
    const url = new URL(req.url, 'http://localhost');
    paths.set(req.url, (paths.get(req.url) ?? 0) + 1); active++; peakActive = Math.max(peakActive, active);
    res.on('finish', () => { active--; });
    const page = items => { const number = Number(url.searchParams.get('page') ?? 0); const size = 100;
      return { items: items.slice(number * size, (number + 1) * size), page: number, size,
        totalPages: Math.ceil(items.length / size), totalElements: items.length }; };
    const value = url.pathname === '/api/v1/albums' ? page(albumSummaries)
      : url.pathname === '/api/v1/articles' ? page(articleSummaries)
      : url.pathname === '/api/v1/published-tunes' ? page([])
      : url.pathname === '/api/v1/events/upcoming' ? { items: [] }
      : url.pathname === '/api/v1/site-contents' ? { items: [{ key: 'site.name', content: 'Synthetic site', contentFormat: 'PLAIN_TEXT' }] }
      : url.pathname.startsWith('/api/v1/albums/') ? albums.get(url.pathname.split('/').at(-1))
      : url.pathname.startsWith('/api/v1/articles/') ? articles.get(url.pathname.split('/').at(-1)) : undefined;
    const body = JSON.stringify(value ?? { error: 'Unknown fixture path' }); bytes += Buffer.byteLength(body);
    res.writeHead(value === undefined ? 404 : 200, { 'content-type': 'application/json' }); res.end(body);
  });
  return { server, stats: () => ({ requests: [...paths.values()].reduce((a, b) => a + b, 0),
    uniquePaths: paths.size, responseBytes: bytes, peakActive, counts: Object.fromEntries(paths) }) };
}

async function run(name, spec, round, memoize) {
  const label = `${name}-${round}-${memoize ? 'shared' : 'unshared'}`;
  const dir = join(output, label); await mkdir(dir); const profiles = join(dir, 'processes'); await mkdir(profiles);
  await writeFile(clientPath, memoize ? client : client.replace(marker, 'memoize: false'));
  const { server, stats } = fixture(spec); await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  let log = ''; let timedOut = false;
  const child = spawn('npm', ['run', 'build'], { cwd: source, detached: true, env: {
    ...process.env, API_BASE_URL: `http://127.0.0.1:${server.address().port}`, PUBLIC_SITE_URL: 'https://example.test',
    ASTRO_TELEMETRY_DISABLED: '1', AB_BUILD_MEMORY_OUTPUT: profiles,
    NODE_OPTIONS: `--max-old-space-size=1024 --expose-gc --require=${JSON.stringify(join(repo, 'scripts/research/build-memory-profile.cjs'))}`,
  }, stdio: ['ignore', 'pipe', 'pipe'] });
  child.stdout.on('data', b => { log += b; }); child.stderr.on('data', b => { log += b; });
  const timer = setTimeout(() => { timedOut = true; process.kill(-child.pid, 'SIGKILL'); }, 180_000);
  try {
    const code = await new Promise((resolve, reject) => { child.once('error', reject); child.once('exit', resolve); });
    await writeFile(join(dir, 'build.log'), log); assert.equal(code, 0, log.slice(-4000)); assert.equal(timedOut, false);
    const processes = await Promise.all((await readdir(profiles)).map(async file => JSON.parse(await readFile(join(profiles, file), 'utf8'))));
    const astro = processes.filter(p => p.executable.includes('/astro/') && p.args.includes('build'));
    assert.equal(astro.length, 1, JSON.stringify(processes)); assert.equal(astro[0].code, 0);
    const html = [];
    for (const path of (await readdir(join(source, 'dist'), { recursive: true })).filter(x => x.endsWith('.html')).sort()) {
      const data = await readFile(join(source, 'dist', path)); html.push({ path, bytes: data.length, sha256: hash(data) });
    }
    assert.equal(html.length, spec.albums + spec.articles + Math.ceil(spec.articles / 20) + 3);
    const result = { case: name, label, spec, round, memoize, ...stats(), html,
      maxRssKiB: astro[0].maxRssKiB, sampledPeakBytes: astro[0].sampledPeakBytes, afterGc: astro[0].afterGc };
    await writeFile(join(dir, 'result.json'), JSON.stringify(result, null, 2) + '\n');
    report.results.push(result);
    await writeFile(join(output, 'results.json'), JSON.stringify(report, null, 2) + '\n');
    console.log(JSON.stringify({ label, requests: result.requests, htmlPages: html.length,
      maxRssMiB: result.maxRssKiB / 1024, sampledHeapMiB: result.sampledPeakBytes.heapUsed / 2 ** 20, afterGcHeapMiB: result.afterGc.heapUsed / 2 ** 20 }));
  } finally { clearTimeout(timer); server.closeAllConnections(); await new Promise(resolve => server.close(resolve)); }
}

try {
  for (const name of selected) {
    for (let round = 1; round <= repeats; round++) {
      for (const memoize of round % 2 === 1 ? [true, false] : [false, true]) await run(name, cases[name], round, memoize);
    }
    const rows = report.results.filter(r => r.case === name);
    for (const row of rows) assert.deepEqual(row.html, rows[0].html, `${row.label}: generated HTML changed`);
  }
  report.htmlByteIdentical = true;
  await writeFile(join(output, 'results.json'), JSON.stringify(report, null, 2) + '\n');
} finally { await writeFile(clientPath, client); }

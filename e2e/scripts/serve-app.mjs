#!/usr/bin/env node

/**
 * 組み上がったアプリを配信する（Playwright の webServer から起動される）。
 *
 *   node scripts/serve-app.mjs public
 *   node scripts/serve-app.mjs admin
 *
 * 起動待ち・データ投入・組み立ては `prepare-stack.mjs` が済ませている。ここは配信だけを担う。
 *
 * `astro preview` は常にデーモンとして起動してすぐ終了するため、プロセスの生存で準備完了を判断する
 * webServer から使えない。組み上がったファイルを返すだけで足りるため、ここに置く。本番の配信も
 * 素の静的配信（S3 + CloudFront）で、Astro 独自の機能を持つ開発用サーバより実際に近い。
 * 経路からキーへの解決は本番の CloudFront Functions の実体をそのまま動かす（`resolveUri`）。
 * E2E そのものは配信先の環境に依存しない（ローカルと CI の中で完結する）。
 *
 * 公開サイトと管理画面は別のポートで配信する。1つのプロセスに畳まないのは、Playwright に
 * 「どちらが上がっていないのか」を持たせるため（webServer は URL ごとに待つ）。
 */

import { existsSync, readFileSync, statSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { extname, join, normalize, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { runInNewContext } from 'node:vm';

import { routeCardAsset } from '../../infra/functions/card-asset-request.mjs';
import { renderStaticNotFound } from '../../infra/functions/static-page-404.mjs';
import { isSlug, readRoutes } from '../../infra/release/public-routes.mjs';
import { securityHeaders } from '../../infra/headers/security.mjs';
import { apps, basePathOf, portOf, stack } from '../src/support/config.ts';

const repositoryRoot = fileURLToPath(new URL('../../', import.meta.url));

const fail = (message) => {
  console.error(message);
  process.exit(1);
};

const appName = process.argv[2] ?? '';

const app = Object.hasOwn(apps, appName)
  ? apps[appName]
  : fail(`配信するアプリを指定してください: ${Object.keys(apps).join(' | ')}`);

const distDir = join(repositoryRoot, app.distDir);
const port = portOf(appName);
const basePath = basePathOf(appName);

const CONTENT_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
};

/*
 * 経路からキーへの解決は、本番の実体をそのまま動かす。CloudFront Functions（viewer request）の
 * ソースを読み、その `handler` へ要求を通す。ここへ写して並べると、片方を直したときにもう一方が
 * 黙って古くなり、検査が本番と違う解決で緑になる（`base` の宣言漏れがそうだった）。
 *
 * `handler` は CloudFront の実行環境に合わせてモジュールを持たない平らな綴りで書かれている。
 * 読み込む側は、その綴りを評価して `handler` を取り出す。
 */
const cloudFrontFunction = readFileSync(
  join(repositoryRoot, 'infra/functions/resolve-static-uri.js'),
  'utf8',
);

const resolveUri = runInNewContext(
  `${cloudFrontFunction}\n(uri) => handler({ request: { uri: uri } }).uri`,
);

/*
 * 組み上がった成果物はプレフィックスを含まない平らな形で出る（Astro の `base` は URL にだけ効く）。
 * 本番ではバケットの接頭辞（`admin/`）がこれを受けるため、配信側で剥がす位置も解決の**後**になる。
 * プレフィックスの外への要求は、そのアプリの担当ではないため引かない。
 */
const withoutBasePath = (uri) => {
  const atBase = uri === basePath ? '/' : undefined;
  const underBase = uri.startsWith(`${basePath}/`) ? uri.slice(basePath.length) : undefined;
  return atBase ?? underBase;
};

const distPathOf = (withinApp) => join(distDir, normalize(withinApp).replace(/^(\.\.[/\\])+/u, ''));

const decodePath = (path) => {
  try {
    const decoded = decodeURI(path);
    const slug = /^\/(?:albums|articles)\/([^/]+)\/index\.html$/u.exec(decoded)?.[1];
    return isSlug(slug) ? decoded : path;
  } catch {
    return path;
  }
};

const resolveFile = (pathname) =>
  [withoutBasePath(resolveUri(pathname))]
    .filter((withinApp) => withinApp !== undefined)
    .map(decodePath)
    .map(distPathOf)
    .find((candidate) => existsSync(candidate) && statSync(candidate).isFile());

/*
 * 見つからない要求には、組み上がった 404 のページを 404 のまま返す（#197。未存在と非公開を区別しない）。
 * origin-response の本番実装に通し、S3の取得境界だけローカルファイルに置き換える（#125）。
 * スクリプトや画像の欠落にはHTMLを返さない。
 */
const notFoundPage = join(distDir, '404.html');

const respondNotFound = async (pathname, method, response) => {
  const result = await renderStaticNotFound(
    {
      Records: [
        {
          cf: {
            request: { uri: resolveUri(pathname), method, origin: { s3: {} } },
            response: {
              status: '404',
              headers: { 'content-type': [{ value: 'text/plain; charset=utf-8' }] },
              body: 'Not Found',
            },
          },
        },
      ],
    },
    () => readFile(notFoundPage, 'utf8'),
  );
  response.writeHead(
    Number(result.status),
    Object.fromEntries(
      Object.entries(result.headers).map(([key, values]) => [
        key,
        values.map(({ value }) => value),
      ]),
    ),
  );
  response.end(result.body);
};

/*
 * 配信対象のアセットは保管先から取り次ぐ。本番はこの経路を CloudFront の別のビヘイビアが受け、S3 を
 * 読む（`infra/README.md`）。組み上がった成果物の中にこの経路のファイルは無いため、取り次がなければ
 * カバー画像はどのページでも出ない。受け入れ前（`pending/`）は配信パスの外にあり、ここからも届かない。
 */
const ASSET_PREFIX = `${stack.assetBasePath}/`;

const relayBody = async (upstream, response) => {
  const body = Buffer.from(await upstream.arrayBuffer());
  response.writeHead(200, {
    'Content-Type': upstream.headers.get('content-type') ?? 'application/octet-stream',
    'Content-Length': body.byteLength,
  });
  response.end(body);
};

const relayAsset = async (pathname, response) => {
  const upstream = await fetch(`${stack.assetOrigin}${pathname}`).catch(() => null);

  return upstream === null
    ? response
        .writeHead(502, { 'Content-Type': 'text/plain; charset=utf-8' })
        .end('アセットの保管先へ接続できません')
    : upstream.ok
      ? relayBody(upstream, response)
      : response.writeHead(upstream.status).end();
};

// Use the build's active routes in place of S3 object metadata.
const redirects =
  appName === 'public' ? readRoutes(join(repositoryRoot, 'frontend-public/.astro')) : undefined;
const respondFile = (file, response, pathname, method) =>
  readFile(file).then(async (body) => {
    const uri = resolveUri(pathname);
    const [, section, id] = uri.split('/');
    const slug = redirects?.[section]?.[id];
    if (typeof slug === 'string') {
      const result = await renderStaticNotFound(
        {
          Records: [
            {
              cf: {
                request: { uri, method, origin: { s3: {} } },
                response: {
                  status: '200',
                  headers: { 'x-amz-meta-public-slug': [{ value: encodeURIComponent(slug) }] },
                },
              },
            },
          ],
        },
        () => readFile(notFoundPage, 'utf8'),
      );
      if (result.status === '301') {
        response.writeHead(301, {
          Location: result.headers.location[0].value,
          'Cache-Control': 'no-store',
        });
        response.end();
        return;
      }
    }
    response.writeHead(200, {
      'Cache-Control':
        relative(distDir, file).split(sep)[0] === '_astro'
          ? 'public,max-age=31536000,immutable'
          : 'public,max-age=0,must-revalidate',
      'Content-Type': CONTENT_TYPES[extname(file)] ?? 'application/octet-stream',
      'Content-Length': body.byteLength,
    });
    response.end(body);
  });

const respondStatic = (pathname, method, response) => {
  const file = resolveFile(pathname);

  return file === undefined
    ? respondNotFound(pathname, method, response)
    : respondFile(file, response, pathname, method);
};

createServer((request, response) => {
  const pathname = new URL(request.url ?? '/', `http://127.0.0.1:${String(port)}`).pathname;
  const kind = pathname.startsWith(ASSET_PREFIX) ? 'assets' : appName;
  Object.entries(
    securityHeaders(kind, {
      apiOrigin: stack.backendBaseUrl,
      imageOrigin: stack.siteBaseUrl,
      uploadOrigin: stack.uploadOrigin,
    }),
  ).forEach(([key, value]) => response.setHeader(key, value));

  const cardRequest = { uri: pathname, method: request.method };
  let publicCard = false;
  if (appName === 'public')
    routeCardAsset(cardRequest, () => {
      publicCard = true;
    });
  return publicCard
    ? respondStatic(cardRequest.uri, request.method, response)
    : pathname.startsWith(ASSET_PREFIX)
      ? relayAsset(pathname, response)
      : respondStatic(pathname, request.method, response);
}).listen(port, '127.0.0.1', () => {
  console.log(`${appName} を配信しています: http://127.0.0.1:${String(port)}`);
});

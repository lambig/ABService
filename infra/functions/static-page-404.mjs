// Associated only with the two static origins at origin-response. Missing S3
// objects must be 404 (scoped OAC ListBucket), never infer absence from a 403.
// Shared by both entry points: one record per environment, with no request data.
console.info('NODE_RUNTIME_VERSION', process.version);

const MAX_PAGE_BYTES = 512 * 1024;
const isPage = (uri) => uri.endsWith('.html')
  && !/^\/(?:api|assets|_astro)(?:\/|$)/u.test(uri)
  && !uri.startsWith('/admin/_astro/');

const entityHeaders = new Set(['content-type', 'content-length', 'content-encoding', 'etag', 'last-modified', 'cache-control', 'content-range']);

const withBody = (response, body, method, status, contentType) => ({
  ...response,
  status,
  statusDescription: { '301': 'Moved Permanently', '404': 'Not Found', '503': 'Service Unavailable' }[status],
  // Via and Transfer-Encoding are read-only in origin-response. Preserve them.
  headers: {
    ...Object.fromEntries(Object.entries(response.headers).filter(([key]) => !entityHeaders.has(key))),
    'content-type': [{ key: 'Content-Type', value: contentType }],
    'content-length': [{ key: 'Content-Length', value: String(Buffer.byteLength(body)) }],
    'cache-control': [{ key: 'Cache-Control', value: 'no-store' }],
  },
  body: method === 'HEAD' ? '' : body,
  bodyEncoding: 'text',
});

// S3 metadata and Location carry the same ASCII representation.
const validTarget = encoded => {
  if (typeof encoded !== 'string') return false;
  try {
    const slug = decodeURIComponent(encoded);
    return encoded === encodeURIComponent(slug) && slug.length <= 96 && Buffer.byteLength(slug) <= 240
      && /^[a-z0-9\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}ー]+(?:-[a-z0-9\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}ー]+)*$/u.test(slug)
      && slug !== 'page' && !/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(slug);
  } catch {
    return false;
  }
};

// Inject only the storage boundary; the E2E server runs this same response logic.
export const renderStaticNotFound = async (event, loadPage) => {
  const { request, response } = event.Records[0].cf;
  // Only generated legacy documents have this metadata. Never redirect an
  // absent object, an arbitrary viewer path, or a request to another origin.
  const slug = response.headers['x-amz-meta-public-slug']?.[0]?.value;
  const legacy = /^\/(albums|articles)\/[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}\/index\.html$/.exec(request.uri);
  if (legacy && response.status === '200' && request.origin?.s3 && !request.origin.s3.path
      && ['GET', 'HEAD'].includes(request.method) && validTarget(slug)) {
    const moved = withBody(response, '', request.method, '301', 'text/html; charset=utf-8');
    moved.headers.location = [{ key: 'Location', value: '/' + legacy[1] + '/' + slug + '/' }];
    delete moved.headers['x-amz-meta-public-slug'];
    return moved;
  }
  if (response.status !== '404' || !request.origin?.s3
      || !['GET', 'HEAD'].includes(request.method) || !isPage(request.uri)) return response;
  try {
    const body = await loadPage(request);
    if (Buffer.byteLength(body) > MAX_PAGE_BYTES) throw new Error('404 page exceeds edge response budget');
    return withBody(response, body, request.method, '404', 'text/html; charset=utf-8');
  } catch {
    // A missing/broken error artifact is a delivery failure, not a successful
    // custom 404. Never emit storage details or retry via the viewer's URL.
    console.error('Static 404 artifact could not be read');
    return withBody(response, 'Service Unavailable', request.method, '503', 'text/plain; charset=utf-8');
  }
};

let storage;
export const loadS3Page = async (request) => {
  // Node.js 22 Lambda runtime supplies AWS SDK v3. No viewer credentials, Host,
  // query string, or path are passed to S3. Terraform packages the origin map.
  storage ??= Promise.all([import('@aws-sdk/client-s3'), import('node:fs/promises')]).then(async ([sdk, fs]) => ({
    sdk,
    config: JSON.parse(await fs.readFile(new URL('./origins.json', import.meta.url), 'utf8')),
  }));
  const { sdk, config } = await storage;
  return readErrorPage(request, config, sdk);
};

export const readErrorPage = async (request, config, sdk) => {
  const origin = config.origins[request.origin.s3.domainName];
  if (!origin || request.origin.s3.path) throw new Error('Unexpected static origin');
  const client = new sdk.S3Client({ region: config.region, maxAttempts: 1 });
  try {
    const object = await client.send(new sdk.GetObjectCommand({ Bucket: origin.bucket, Key: origin.key }), {
      abortSignal: AbortSignal.timeout(4000),
    });
    if (object.ContentLength > MAX_PAGE_BYTES || !object.ContentType?.startsWith('text/html')) {
      object.Body?.destroy();
      throw new Error('Invalid 404 artifact');
    }
    return await object.Body.transformToString('utf-8');
  } finally {
    client.destroy();
  }
};

export const handler = (event) => renderStaticNotFound(event, loadS3Page);

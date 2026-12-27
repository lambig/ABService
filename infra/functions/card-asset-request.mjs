// The URL namespace is reserved for generated public card images. Select an
// existing configured origin, retaining its OAC; never accept a viewer origin.
export function routeCardAsset(request, selectPublicOrigin) {
  var match = /^\/assets\/_public\/card-v1\/([a-f0-9]{64})\/(96|192|288|512)\.webp$/.exec(request.uri);
  if (match && match[0] === request.uri && (request.method === 'GET' || request.method === 'HEAD')) {
    selectPublicOrigin();
    request.uri = '/_astro/card-v1/' + match[1] + '/' + match[2] + '.webp';
  }
  return request;
}

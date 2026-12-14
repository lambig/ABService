import { routeCardAsset } from "./card-asset-request.mjs";

// Vite applies a returned URL before its static middleware, bypassing the asset
// upstream. Keep the query suffix and leave nonmatching requests to the proxy.
export function bypassCardAssetProxy(request) {
  const url = request.url ?? "";
  const query = url.indexOf("?");
  const pathname = query < 0 ? url : url.slice(0, query);
  const suffix = query < 0 ? "" : url.slice(query);
  const routed = routeCardAsset(
    { uri: pathname, method: request.method },
    () => {},
  );
  return routed.uri === pathname ? undefined : routed.uri + suffix;
}

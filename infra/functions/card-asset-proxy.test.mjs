import assert from "node:assert/strict";
import test from "node:test";
import { bypassCardAssetProxy } from "./card-asset-proxy.mjs";
const hash = "a".repeat(64);
const viewerPath = `/assets/_public/card-v1/${hash}/96.webp`;
const storedPath = `/_astro/card-v1/${hash}/96.webp`;

test("proxy bypass preserves query and leaves noncanonical paths upstream", () => {
  assert.equal(
    bypassCardAssetProxy({ url: `${viewerPath}?v=1`, method: "GET" }),
    `${storedPath}?v=1`,
  );
  for (const request of [
    { url: viewerPath, method: "POST" },
    { url: viewerPath.replace("96.webp", "100.webp"), method: "GET" },
    { url: "/assets/covers/example.webp?size=96", method: "GET" },
    { url: viewerPath.replace(hash, "%61".repeat(64)), method: "GET" },
  ])
    assert.equal(bypassCardAssetProxy(request), undefined);
});

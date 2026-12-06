import assert from "node:assert/strict";
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { once } from "node:events";
import { createRequire } from "node:module";
import test from "node:test";
import { browserCache, runMeasurement, summarize } from "./public-display.mjs";

test("unknown transfer and cached CDN metadata cannot masquerade as new network evidence", () => {
  const rows = [
    { type: "Font", transferBytes: null, finished: false },
    { type: "Font", status: 404, transferBytes: 20, finished: true },
    {
      type: "Font",
      transferBytes: 0,
      finished: true,
      fromDiskCache: true,
      headers: { "x-cache": "Hit from fixture" },
    },
    {
      type: "Font",
      transferBytes: 120,
      finished: true,
      headers: { "x-cache": "Miss from fixture" },
      url: "https://fixture.invalid/font",
    },
    {
      type: "Font",
      transferBytes: null,
      finished: false,
      failure: "net::ERR_FAILED",
    },
  ];
  const summary = summarize(rows).Font;
  assert.equal(summary.knownTransferBytes, 140);
  assert.equal(summary.httpErrors, 1);
  assert.equal(summary.completed, 3);
  assert.equal(summary.unknownTransferCount, 2);
  assert.equal(summary.pending, 1);
  assert.equal(summary.failed, 1);
  assert.equal(summary.browserCacheResponses, 1);
  assert.deepEqual(summary.cdnNetwork, [
    { url: "https://fixture.invalid/font", value: "Miss from fixture" },
  ]);
});

test(
  "a real browser distinguishes cover delay, cached fonts and a document stalled before DOMContentLoaded",
  { skip: process.env.ABSERVICE_DISPLAY_BROWSER !== "true" },
  async () => {
    const require = createRequire(import.meta.url);
    const font = await readFile(
      require.resolve("@fontsource/klee-one/files/klee-one-latin-400-normal.woff2"),
    );
    const navigationRequests = [];
    const server = createServer((request, response) => {
      navigationRequests.push({
        url: request.url,
        referer: request.headers.referer ?? null,
      });
      const path = new URL(request.url, "http://fixture.invalid").pathname;
      if (path === "/pending.css") return;
      if (path === "/missing.png") {
        response.writeHead(404, {
          "content-type": "text/plain",
          "cache-control": "no-store",
        });
        response.end("Synthetic missing image");
        return;
      }
      if (path === "/font.woff2") {
        response.writeHead(200, {
          "content-type": "font/woff2",
          "cache-control": "public,max-age=3600",
          "x-cache": "Hit from fixture",
        });
        response.end(font);
        return;
      }
      response.writeHead(200, {
        "content-type": "text/html",
        "cache-control": "no-store",
      });
      response.end(`<!doctype html><html data-fonts-loading><head>
        <style>@font-face{font-family:Fixture;src:url('/font.woff2')}main{font-family:Fixture}
        .font-loading-cover{display:none}html[data-fonts-loading] .font-loading-cover{display:block;position:fixed;inset:0;background:white}</style>
        ${path === "/stalled" ? '<link rel="stylesheet" href="/pending.css">' : ""}
        </head><body><main><h1>Readable synthetic content: ${path}</h1>
        <a id="next" href="/destination" onmousedown="fetch('/source-only-before-navigation')">Next page</a>
        <a id="external" href="https://fixture.invalid/other">External</a>
        <a id="fragment" href="#section">Section</a>
        <a id="download" download href="/destination">Download</a>
        <a id="new-tab" target="_blank" href="/destination">New tab</a>
        ${path === "/image404" ? '<img src="/missing.png" alt="Missing fixture">' : ""}</main><div class="font-loading-cover"></div>
        <script>setTimeout(()=>document.documentElement.removeAttribute('data-fonts-loading'),250)</script>
        </body></html>`);
    });
    server.listen(0, "127.0.0.1");
    await once(server, "listening");
    const origin = "http://127.0.0.1:" + server.address().port;
    try {
      const report = await runMeasurement({
        url: origin,
        repeats: 1,
        windowMs: 650,
      });
      const [cold, reload] = report.samples;
      assert(cold.metrics.display.mainVisibleAndUncoveredFrameMs >= 250);
      assert(
        cold.metrics.display.mainVisibleAndUncoveredFrameMs <
          cold.metrics.observedUntilMs,
      );
      assert.equal(cold.htmlSha256, reload.htmlSha256);
      assert(
        cold.requests.some(
          (row) => row.type === "Font" && row.finished && row.transferBytes > 0,
        ),
      );
      assert(
        reload.requests.some((row) => row.type === "Font" && browserCache(row)),
      );
      assert.equal(reload.categories.Font.cdnNetwork.length, 0);

      const journey = await runMeasurement({
        url: origin + "/source",
        repeats: 1,
        windowMs: 650,
        linkSelector: "#next",
      });
      const [source, linked, targetCold] = journey.samples;
      assert.equal(journey.conditions.mode, "document-link");
      assert.deepEqual(
        journey.samples.map((sample) => sample.label),
        ["cold-1", "link-1", "target-cold-1"],
      );
      assert.equal(source.metrics.url, origin + "/source");
      assert.notEqual(source.htmlSha256, linked.htmlSha256);
      assert.deepEqual(
        navigationRequests.filter((request) => request.url === "/destination"),
        [
          { url: "/destination", referer: origin + "/source" },
          { url: "/destination", referer: null },
        ],
      );
      assert.equal(linked.metrics.url, origin + "/destination");
      assert(
        navigationRequests.some(
          (request) => request.url === "/source-only-before-navigation",
        ),
      );
      assert(
        !linked.requests.some((request) =>
          request.url.endsWith("/source-only-before-navigation"),
        ),
      );
      assert.equal(linked.metrics.navigation[0].type, "navigate");
      assert.equal(linked.metrics.navigation[0].redirectCount, 0);
      assert.deepEqual(linked.link, {
        from: origin + "/source",
        href: origin + "/destination",
      });
      assert.deepEqual(targetCold.comparison, {
        linkSample: "link-1",
        sameFinalUrl: true,
        sameHtml: true,
        sameStatus: true,
      });
      assert(
        linked.requests.some((row) => row.type === "Font" && browserCache(row)),
      );
      assert.equal(linked.categories.Font.cdnNetwork.length, 0);
      assert(
        targetCold.requests.some(
          (row) =>
            row.type === "Font" && row.transferBytes > 0 && !browserCache(row),
        ),
      );
      for (const selector of [
        "#external",
        "#fragment",
        "#download",
        "#new-tab",
        "main",
        "a",
        "#absent",
      ]) {
        await assert.rejects(
          runMeasurement({
            url: origin + "/source",
            repeats: 1,
            windowMs: 10,
            linkSelector: selector,
          }),
          /anchor|link|selector/i,
        );
      }

      const missing = await runMeasurement({
        url: origin + "/image404",
        repeats: 1,
        windowMs: 650,
      });
      for (const sample of missing.samples) {
        const image = sample.requests.find((row) =>
          row.url.endsWith("/missing.png"),
        );
        assert.equal(image.status, 404);
        assert.equal(image.finished, true);
        assert.equal(sample.categories.Image.completed, 1);
        assert.equal(sample.categories.Image.failed, 0);
        assert.equal(sample.categories.Image.pending, 0);
        assert.equal(sample.categories.Image.unknownTransferCount, 0);
        assert.equal(sample.categories.Image.httpErrors, 1);
      }

      const stalled = await runMeasurement({
        url: origin + "/stalled",
        repeats: 1,
        windowMs: 400,
      });
      for (const sample of stalled.samples) {
        assert.equal(
          sample.metrics.display.mainVisibleAndUncoveredFrameMs,
          null,
        );
        assert.equal(sample.metrics.navigation[0].domContentLoadedEventEnd, 0);
        assert(
          sample.requests.some(
            (row) =>
              row.url.endsWith("/pending.css") &&
              !row.finished &&
              row.transferBytes === null,
          ),
        );
        assert.equal(sample.categories.Stylesheet.pending, 1);
      }
    } finally {
      server.closeAllConnections();
      await new Promise((resolve) => server.close(resolve));
    }
  },
);

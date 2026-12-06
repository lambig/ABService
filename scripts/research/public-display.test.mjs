import assert from "node:assert/strict";
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { once, EventEmitter } from "node:events";
import { createRequire } from "node:module";
import test from "node:test";
import {
  browserCache,
  measure,
  runMeasurement,
  summarize,
} from "./public-display.mjs";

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
  "frame-tree capture includes same-process, cross-site and nested iframe requests without source-page traffic",
  { skip: process.env.ABSERVICE_DISPLAY_BROWSER !== "true" },
  async () => {
    let origin, remote;
    const seen = [];
    const server = createServer((request, response) => {
      const path = new URL(request.url, "http://fixture.invalid").pathname;
      seen.push(path);
      if (path === "/iframe-pending.css") return;
      if (path.endsWith(".js")) {
        response.writeHead(200, {
          "content-type": "text/javascript",
          "cache-control": "public,max-age=3600",
          "x-cache": "Hit from fixture",
        });
        response.end(
          "window.fixtureLoaded=true;" + "/* synthetic payload */".repeat(40),
        );
        return;
      }
      if (path === "/iframe-missing.png") {
        response.writeHead(404, {
          "content-type": "text/plain",
          "cache-control": "no-store",
        });
        response.end("missing");
        return;
      }
      response.writeHead(200, {
        "content-type": "text/html",
        "cache-control": "no-store",
      });
      if (path === "/source")
        response.end(
          `<main><a id="next" href="/destination" onmousedown="document.querySelector('iframe').contentWindow.fetch('/source-frame-late.js')" onclick="setTimeout(()=>{const frame=document.createElement('iframe');frame.src='/source-late-frame';document.body.append(frame)},50)">Next</a></main><iframe src="/source-frame"></iframe>`,
        );
      else if (path === "/source-frame")
        response.end('<script src="/source-frame.js"></script>');
      else if (path === "/source-late-frame")
        response.end('<script src="/source-frame-after-request.js"></script>');
      else if (path === "/destination")
        setTimeout(
          () =>
            response.end(
              `<main>Destination</main><iframe src="/same-frame"></iframe><iframe src="${remote}/remote-frame"></iframe><iframe src="/stalled-frame"></iframe>`,
            ),
          250,
        );
      else if (path === "/same-frame")
        response.end(
          '<script src="/same-script.js"></script><img src="/iframe-missing.png">',
        );
      else if (path === "/remote-frame")
        response.end(
          `<script src="/remote-script.js"></script><iframe src="${origin}/nested-frame"></iframe>`,
        );
      else if (path === "/nested-frame")
        response.end('<script src="/nested-script.js"></script>');
      else if (path === "/stalled-frame")
        response.end('<link rel="stylesheet" href="/iframe-pending.css">');
      else response.end("<main>Fixture</main>");
    });
    server.listen(0, "0.0.0.0");
    await once(server, "listening");
    origin = "http://127.0.0.1:" + server.address().port;
    remote = "http://localhost:" + server.address().port;
    try {
      const report = await runMeasurement({
        url: origin + "/source",
        linkSelector: "#next",
        repeats: 1,
        windowMs: 500,
      });
      assert.equal(report.schemaVersion, 3);
      const [, linked, direct] = report.samples;
      assert.deepEqual(direct.comparison, {
        linkSample: "link-1",
        sameFinalUrl: true,
        sameStatus: true,
        sameHtml: true,
      });
      assert(seen.includes("/source-frame-late.js"));
      assert(seen.includes("/source-late-frame"));
      assert(seen.includes("/source-frame-after-request.js"));
      for (const sample of [linked, direct]) {
        assert(
          sample.frameCoverage.autoAttachedSessions >= 1,
          "cross-site iframe must use a separate target",
        );
        for (const name of ["same", "remote", "nested"]) {
          const rows = sample.iframeRequests.filter(
            (r) => new URL(r.url).pathname === `/${name}-script.js`,
          );
          assert.equal(
            rows.length,
            1,
            `${name} resource must be counted exactly once`,
          );
          assert.equal(rows[0].scope, "iframe");
          assert.equal(rows[0].finished, true);
          assert(rows[0].transferBytes > 0);
        }
        assert(
          sample.iframeRequests.every(
            (r) =>
              !r.url.includes("/source-frame") &&
              !r.url.includes("/source-late-frame"),
          ),
        );
        assert(sample.requests.every((r) => r.scope === "main"));
        assert.equal(sample.iframeCategories.Image.httpErrors, 1);
        assert.equal(sample.iframeCategories.Stylesheet.pending, 1);
        assert.equal(
          sample.iframeCategories.Stylesheet.unknownTransferCount,
          1,
        );
        assert.equal(sample.iframeCategories.Script.requests, 3);
        const all = [...sample.requests, ...sample.iframeRequests];
        assert.deepEqual(sample.frameTreeCategories, summarize(all));
      }
      const reloaded = await runMeasurement({
        url: origin + "/destination",
        repeats: 1,
        windowMs: 500,
      });
      for (const sample of reloaded.samples) {
        assert.equal(sample.iframeCategories.Script.requests, 3);
        assert.equal(sample.iframeCategories.Stylesheet.pending, 1);
        assert(sample.frameCoverage.autoAttachedSessions >= 1);
      }
      assert(
        reloaded.samples[1].iframeRequests.some(
          (row) => row.type === "Script" && browserCache(row),
        ),
      );
      assert.equal(
        reloaded.samples[1].iframeCategories.Script.cdnNetwork.length,
        0,
      );
    } finally {
      server.closeAllConnections();
      await new Promise((resolve) => server.close(resolve));
    }
  },
);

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

test("measurement freezes request rows before body reads and detaches on initialization failure", async () => {
  const makePage = (failMethod) => {
    const session = new EventEmitter();
    const commands = [];
    let detached = false;
    session.send = async (method) => {
      commands.push(method);
      if (method === failMethod)
        throw new Error("Synthetic initialization failure");
      if (method === "Page.getFrameTree")
        return { frameTree: { frame: { id: "main" } } };
      return {};
    };
    session.detach = async () => {
      detached = true;
    };
    return {
      session,
      commands,
      get detached() {
        return detached;
      },
      page: {
        context: () => ({ newCDPSession: async () => session }),
        waitForTimeout: async () => {},
        evaluate: async () => ({
          url: "https://fixture.invalid/",
          observedUntilMs: 10,
        }),
      },
    };
  };
  const fixture = makePage();
  const emit = (method, event) => fixture.session.emit(method, event);
  const sample = await measure(
    fixture.page,
    "snapshot",
    async () => {
      emit("Network.requestWillBeSent", {
        requestId: "doc",
        frameId: "main",
        loaderId: "loader",
        type: "Document",
        request: { url: "https://fixture.invalid/" },
      });
      emit("Network.loadingFinished", {
        requestId: "doc",
        encodedDataLength: 100,
      });
      emit("Network.requestWillBeSent", {
        requestId: "late",
        frameId: "main",
        loaderId: "loader",
        type: "Image",
        request: { url: "https://fixture.invalid/late.png" },
      });
      return {
        url: () => "https://fixture.invalid/",
        status: () => 200,
        body: async () => {
          emit("Network.loadingFinished", {
            requestId: "late",
            encodedDataLength: 999,
          });
          return Buffer.from("fixture");
        },
      };
    },
    10,
  );
  assert.equal(sample.categories.Image.pending, 1);
  assert.equal(sample.categories.Image.knownTransferBytes, 0);
  assert.equal(
    sample.requests.find((row) => row.type === "Image").finished,
    false,
  );
  assert(fixture.detached);
  for (const failMethod of ["Page.enable", "Network.enable"]) {
    const failing = makePage(failMethod);
    await assert.rejects(
      measure(
        failing.page,
        "failure",
        async () => {
          throw Error("must not navigate");
        },
        10,
      ),
      /Synthetic initialization failure/,
    );
    assert(failing.detached);
    if (failMethod === "Network.enable")
      assert(failing.commands.includes("Target.setAutoAttach"));
  }
});

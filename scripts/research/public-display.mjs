import { createHash } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { chromium } from "playwright";
import { observeFrameSessions } from "./frame-network.mjs";
import { samePageUrl, sameRequestUrl } from "./url-identity.mjs";

const hash = (bytes) => createHash("sha256").update(bytes).digest("hex");
export const browserCache = (row) =>
  Boolean(row.servedFromCache || row.fromDiskCache);
export function summarize(rows) {
  return Object.fromEntries(
    [...new Set(rows.map((row) => row.type))].sort().map((type) => {
      const group = rows.filter((row) => row.type === type);
      return [
        type,
        {
          requests: group.length,
          browserCacheResponses: group.filter(browserCache).length,
          completed: group.filter((row) => row.finished).length,
          httpErrors: group.filter((row) => row.status >= 400).length,
          failed: group.filter((row) => row.failure).length,
          pending: group.filter((row) => !row.finished && !row.failure).length,
          knownTransferBytes: group.reduce(
            (sum, row) => sum + (row.transferBytes ?? 0),
            0,
          ),
          unknownTransferCount: group.filter(
            (row) => row.transferBytes === null,
          ).length,
          // Cached response headers describe a prior fetch, not a new CDN observation.
          cdnNetwork: group
            .filter(
              (row) =>
                !browserCache(row) &&
                !row.fromServiceWorker &&
                row.headers?.["x-cache"],
            )
            .map((row) => ({ url: row.url, value: row.headers["x-cache"] })),
        },
      ];
    }),
  );
}

function observeDisplay() {
  if (window !== window.top) return;
  const observed = { mainVisibleAndUncoveredFrameMs: null, lcp: [] };
  window.__abDisplayMeasurement = observed;
  new PerformanceObserver((list) => {
    observed.lcp.push(
      ...list.getEntries().map((entry) => ({
        timeMs: entry.startTime,
        size: entry.size,
        tag: entry.element?.tagName ?? null,
      })),
    );
  }).observe({ type: "largest-contentful-paint", buffered: true });
  const frame = () => {
    const main = document.querySelector("main");
    const cover = document.querySelector(".font-loading-cover");
    const visible = (element) =>
      element !== null &&
      element.checkVisibility({
        checkOpacity: true,
        checkVisibilityCSS: true,
      }) &&
      element.getBoundingClientRect().width > 0 &&
      element.getBoundingClientRect().height > 0;
    // This is a DOM/frame proxy specific to the public layout, not a paint metric or a Web Vital.
    if (
      visible(main) &&
      !visible(cover) &&
      !document.documentElement.hasAttribute("data-fonts-loading")
    ) {
      observed.mainVisibleAndUncoveredFrameMs = performance.now();
    } else {
      requestAnimationFrame(frame);
    }
  };
  document.addEventListener(
    "DOMContentLoaded",
    () => requestAnimationFrame(frame),
    { once: true },
  );
}

export async function measure(page, label, navigate, windowMs) {
  const session = await page.context().newCDPSession(page);
  let observer;
  try {
    await session.send("Page.enable");
    const { frameTree } = await session.send("Page.getFrameTree");
    const mainFrame = frameTree.frame.id;
    const requests = new Map();
    const destinationFrames = new Set([mainFrame]);
    let documentLoader;
    let documentCommitted = false;
    observer = await observeFrameSessions(session, (target, targetSession) => {
      target.on("Page.frameAttached", ({ frameId, parentFrameId }) => {
        if (documentCommitted && destinationFrames.has(parentFrameId))
          destinationFrames.add(frameId);
      });
      target.on("Page.frameNavigated", ({ frame }) => {
        if (frame.id === mainFrame && frame.loaderId === documentLoader) {
          // Request start precedes commit: the source can still create frames while waiting.
          documentCommitted = true;
          destinationFrames.clear();
          destinationFrames.add(mainFrame);
        } else if (documentCommitted && destinationFrames.has(frame.parentId)) {
          destinationFrames.add(frame.id);
        }
      });
      target.on("Network.requestWillBeSent", (event) => {
        if (
          event.frameId === mainFrame &&
          event.type === "Document" &&
          event.loaderId !== documentLoader
        ) {
          documentLoader = event.loaderId;
          documentCommitted = false;
          requests.clear();
          destinationFrames.clear();
          destinationFrames.add(mainFrame);
        }
        // Source-page work before the destination navigation remains outside this sample.
        if (!documentLoader || !destinationFrames.has(event.frameId)) return;
        if (event.frameId === mainFrame && event.loaderId !== documentLoader)
          return;
        const previous = requests.get(event.requestId);
        // A document request can move between the parent and an OOPIF session.
        // Chromium retains its requestId; do not count that handoff twice.
        if (
          previous &&
          !event.redirectResponse &&
          sameRequestUrl(previous.url, event.request.url) &&
          previous.frameId === event.frameId
        )
          return;
        requests.set(event.requestId, {
          url: event.request.url,
          type: event.type,
          frameId: event.frameId,
          scope: event.frameId === mainFrame ? "main" : "iframe",
          targetSession,
          transferBytes: null,
          finished: false,
          redirected:
            Boolean(event.redirectResponse) || Boolean(previous?.redirected),
        });
      });
      target.on("Network.requestServedFromCache", (event) => {
        const row = requests.get(event.requestId);
        if (row) row.servedFromCache = true;
      });
      target.on("Network.responseReceived", (event) => {
        const row = requests.get(event.requestId);
        if (!row) return;
        const headers = Object.fromEntries(
          Object.entries(event.response.headers).map(([k, v]) => [
            k.toLowerCase(),
            v,
          ]),
        );
        Object.assign(row, {
          status: event.response.status,
          mimeType: event.response.mimeType,
          fromDiskCache: event.response.fromDiskCache ?? false,
          fromServiceWorker: event.response.fromServiceWorker ?? false,
          headers: Object.fromEntries(
            [
              "cache-control",
              "content-length",
              "content-encoding",
              "age",
              "x-cache",
              "vary",
            ]
              .filter((key) => key in headers)
              .map((key) => [key, headers[key]]),
          ),
        });
      });
      target.on("Network.loadingFinished", (event) => {
        const row = requests.get(event.requestId);
        if (row)
          Object.assign(row, {
            finished: true,
            transferBytes: event.encodedDataLength,
          });
      });
      target.on("Network.loadingFailed", (event) => {
        const row = requests.get(event.requestId);
        if (row) row.failure = event.errorText;
      });
    });
    const startedAt = new Date().toISOString();
    const response = await navigate();
    // A fixed observation window also completes when fonts or another resource never respond.
    await page.waitForTimeout(windowMs);
    const metrics = await page.evaluate(() => ({
      url: location.href,
      observedUntilMs: performance.now(),
      display: window.__abDisplayMeasurement,
      navigation: performance
        .getEntriesByType("navigation")
        .map((entry) => entry.toJSON()),
      paints: performance
        .getEntriesByType("paint")
        .map((entry) => entry.toJSON()),
      resources: performance
        .getEntriesByType("resource")
        .map((entry) => entry.toJSON()),
      fontCoverPresent:
        document.documentElement.hasAttribute("data-fonts-loading"),
    }));
    // Freeze the window before validation or response.body can await more events.
    const frameRows = structuredClone([...requests.values()]);
    const attachedAtCutoff = observer.attached;
    await observer.verify();
    const rows = frameRows.filter((row) => row.scope === "main");
    const iframeRows = frameRows.filter((row) => row.scope === "iframe");
    const documentComplete = rows.some(
      (row) =>
        row.type === "Document" && sameRequestUrl(row.url, response?.url()) && row.finished,
    );
    const htmlSha256 = documentComplete ? hash(await response.body()) : null;
    return {
      label,
      startedAt,
      htmlSha256,
      status: response?.status() ?? null,
      metrics,
      requests: rows,
      categories: summarize(rows),
      iframeRequests: iframeRows,
      iframeCategories: summarize(iframeRows),
      frameTreeCategories: summarize(frameRows),
      frameCoverage: {
        requestedIframeIds: [...new Set(iframeRows.map((row) => row.frameId))],
        autoAttachedSessions: attachedAtCutoff,
      },
      redirectsObserved: frameRows.some((row) => row.redirected),
    };
  } finally {
    try {
      await observer?.stop();
    } finally {
      await session.detach();
    }
  }
}

async function followDocumentLink(page, selector) {
  const link = page.locator(selector);
  if ((await link.count()) !== 1)
    throw new Error("Link selector must match exactly one anchor");
  const destination = await link.evaluate((element) => {
    if (
      !(element instanceof HTMLAnchorElement) ||
      !element.hasAttribute("href")
    )
      throw new Error("A document anchor is required");
    const target =
      element.getAttribute("target") ??
      document.querySelector("base[target]")?.target;
    const href = new URL(element.href);
    const current = new URL(location.href);
    if (
      element.hasAttribute("download") ||
      (target && target !== "_self") ||
      !["http:", "https:"].includes(href.protocol) ||
      href.origin !== current.origin ||
      (href.pathname === current.pathname && href.search === current.search)
    )
      throw new Error(
        "A same-origin, same-tab link to another document is required",
      );
    return { from: location.href, href: href.href };
  });
  return {
    destination,
    navigate: async () => {
      const [response] = await Promise.all([
        page.waitForNavigation({ waitUntil: "commit", timeout: 30000 }),
        link.click({ noWaitAfter: true, timeout: 30000 }),
      ]);
      if (!response) throw new Error("Link did not load a new document");
      if (new URL(response.url()).origin !== new URL(destination.from).origin)
        throw new Error("Link redirected outside the source origin");
      return response;
    },
  };
}

export async function runMeasurement({
  url,
  repeats = 3,
  windowMs = 5000,
  linkSelector,
}) {
  if (!["http:", "https:"].includes(new URL(url).protocol))
    throw new Error("HTTP(S) URL required");
  if (
    !Number.isInteger(repeats) ||
    repeats < 1 ||
    !Number.isInteger(windowMs) ||
    windowMs < 1
  ) {
    throw new Error("Positive integer repeats and windowMs required");
  }
  const browser = await chromium.launch({
    headless: true,
    args: ["--site-per-process"],
  });
  try {
    const samples = [];
    for (let index = 1; index <= repeats; index++) {
      const contextOptions = {
        viewport: { width: 390, height: 844 },
        deviceScaleFactor: 2,
        locale: "ja-JP",
        timezoneId: "Asia/Tokyo",
        serviceWorkers: "block",
      };
      const context = await browser.newContext(contextOptions);
      try {
        await context.addInitScript(observeDisplay);
        const page = await context.newPage();
        samples.push(
          await measure(
            page,
            "cold-" + index,
            () => page.goto(url, { waitUntil: "commit", timeout: 30000 }),
            windowMs,
          ),
        );
        if (linkSelector !== undefined) {
          const { destination, navigate } = await followDocumentLink(
            page,
            linkSelector,
          );
          const linked = await measure(
            page,
            "link-" + index,
            navigate,
            windowMs,
          );
          linked.link = destination;
          samples.push(linked);
          // An independent context measures the same destination without the source page's cache.
          const coldContext = await browser.newContext(contextOptions);
          try {
            await coldContext.addInitScript(observeDisplay);
            const coldPage = await coldContext.newPage();
            const direct = await measure(
              coldPage,
              "target-cold-" + index,
              () =>
                coldPage.goto(destination.href, {
                  waitUntil: "commit",
                  timeout: 30000,
                }),
              windowMs,
            );
            direct.comparison = {
              linkSample: linked.label,
              sameFinalUrl: samePageUrl(direct.metrics.url, linked.metrics.url),
              sameHtml:
                direct.htmlSha256 !== null &&
                direct.htmlSha256 === linked.htmlSha256,
              sameStatus: direct.status === linked.status,
            };
            samples.push(direct);
          } finally {
            await coldContext.close();
          }
        } else {
          samples.push(
            await measure(
              page,
              "reload-" + index,
              () => page.reload({ waitUntil: "commit", timeout: 30000 }),
              windowMs,
            ),
          );
        }
      } finally {
        await context.close();
      }
    }
    return {
      schemaVersion: 3,
      target: url,
      browser: await browser.version(),
      node: process.version,
      // Include the identity helper so the existing contract fingerprint pins both sources.
      harnessSha256: hash(Buffer.concat(await Promise.all([
        readFile(fileURLToPath(import.meta.url)),
        readFile(new URL("./url-identity.mjs", import.meta.url)),
      ]))),
      frameNetworkSha256: hash(
        await readFile(new URL("./frame-network.mjs", import.meta.url)),
      ),
      conditions: {
        repeats,
        windowMsAfterCommit: windowMs,
        width: 390,
        height: 844,
        deviceScaleFactor: 2,
        headless: true,
        siteIsolation: "site-per-process",
        cpuThrottling: "none",
        networkThrottling: "none",
        scroll:
          linkSelector === undefined
            ? "none"
            : "link click may scroll the anchor into view",
        cold: "new browser context; not a forced CDN miss",
        mode: linkSelector === undefined ? "reload" : "document-link",
        ...(linkSelector === undefined
          ? { reload: "same page/context reload; not link navigation" }
          : {
              linkSelector,
              order:
                "source cold, link in same context, target cold in separate context",
            }),
      },
      limits: [
        "DOM/frame observation after DOMContentLoaded, not exact paint time or a performance budget.",
        "Main-frame and descendant iframe traffic are separated. Workers, unrelated tabs and redirect-hop bytes are not covered.",
        "OOPIF targets are briefly paused to attach observers; timings include instrumentation overhead.",
        "Resource Timing zero sizes can mean unavailable cross-origin data, not zero transfer.",
        "Null byte counts and pending requests remain unknown. The fixed window can miss late work.",
        "HTML hashes identify responses; the running source revision is not inferred.",
        "Link comparisons require matching final URL, status and HTML; cache warmth is observed, not assumed.",
        "Sequential samples do not isolate network/CDN variation or establish a performance budget.",
        "Reports contain target URLs and content identifiers; retain operational reports privately.",
      ],
      samples,
    };
  } finally {
    await browser.close();
  }
}

if (
  process.argv[1] &&
  resolve(process.argv[1]) === fileURLToPath(import.meta.url)
) {
  const { values } = parseArgs({
    options: {
      url: { type: "string" },
      link: { type: "string" },
      out: { type: "string" },
      repeats: { type: "string", default: "3" },
      "window-ms": { type: "string", default: "5000" },
    },
  });
  if (!values.url || !values.out)
    throw new Error("--url and --out are required");
  const report = await runMeasurement({
    url: values.url,
    linkSelector: values.link,
    repeats: Number(values.repeats),
    windowMs: Number(values["window-ms"]),
  });
  await mkdir(dirname(resolve(values.out)), { recursive: true });
  await writeFile(values.out, JSON.stringify(report, null, 2) + "\n", {
    flag: "wx",
  });
  console.log("Saved " + report.samples.length + " observations.");
}

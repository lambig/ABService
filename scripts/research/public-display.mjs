import { createHash } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { chromium } from "playwright";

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
  await session.send("Page.enable");
  const { frameTree } = await session.send("Page.getFrameTree");
  const mainFrame = frameTree.frame.id;
  await session.send("Network.enable");
  const requests = new Map();
  session.on("Network.requestWillBeSent", (event) => {
    if (event.frameId !== mainFrame) return;
    // Redirect responses are not separately itemized. Mark them so totals cannot imply completeness.
    requests.set(event.requestId, {
      url: event.request.url,
      type: event.type,
      transferBytes: null,
      finished: false,
      redirected: Boolean(event.redirectResponse),
    });
  });
  session.on("Network.requestServedFromCache", (event) => {
    const row = requests.get(event.requestId);
    if (row) row.servedFromCache = true;
  });
  session.on("Network.responseReceived", (event) => {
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
  session.on("Network.loadingFinished", (event) => {
    const row = requests.get(event.requestId);
    if (row)
      Object.assign(row, {
        finished: true,
        transferBytes: event.encodedDataLength,
      });
  });
  session.on("Network.loadingFailed", (event) => {
    const row = requests.get(event.requestId);
    if (row) row.failure = event.errorText;
  });
  const startedAt = new Date().toISOString();
  try {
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
    const rows = [...requests.values()];
    const documentComplete = rows.some(
      (row) =>
        row.type === "Document" && row.url === response?.url() && row.finished,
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
      redirectsObserved: rows.some((row) => row.redirected),
    };
  } finally {
    await session.detach();
  }
}

export async function runMeasurement({ url, repeats = 3, windowMs = 5000 }) {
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
  const browser = await chromium.launch({ headless: true });
  try {
    const samples = [];
    for (let index = 1; index <= repeats; index++) {
      const context = await browser.newContext({
        viewport: { width: 390, height: 844 },
        deviceScaleFactor: 2,
        locale: "ja-JP",
        timezoneId: "Asia/Tokyo",
        serviceWorkers: "block",
      });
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
        samples.push(
          await measure(
            page,
            "reload-" + index,
            () => page.reload({ waitUntil: "commit", timeout: 30000 }),
            windowMs,
          ),
        );
      } finally {
        await context.close();
      }
    }
    return {
      schemaVersion: 1,
      target: url,
      browser: await browser.version(),
      node: process.version,
      harnessSha256: hash(await readFile(fileURLToPath(import.meta.url))),
      conditions: {
        repeats,
        windowMsAfterCommit: windowMs,
        width: 390,
        height: 844,
        deviceScaleFactor: 2,
        headless: true,
        cpuThrottling: "none",
        networkThrottling: "none",
        scroll: "none",
        cold: "new browser context; not a forced CDN miss",
        reload: "same page/context reload; not link navigation",
      },
      limits: [
        "DOM/frame observation after DOMContentLoaded, not exact paint time or a performance budget.",
        "Only main-frame network traffic is counted; iframe traffic and redirect-hop bytes are not complete.",
        "Resource Timing zero sizes can mean unavailable cross-origin data, not zero transfer.",
        "Null byte counts and pending requests remain unknown. The fixed window can miss late work.",
        "HTML hashes identify responses; the running source revision is not inferred.",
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
      out: { type: "string" },
      repeats: { type: "string", default: "3" },
      "window-ms": { type: "string", default: "5000" },
    },
  });
  if (!values.url || !values.out)
    throw new Error("--url and --out are required");
  const report = await runMeasurement({
    url: values.url,
    repeats: Number(values.repeats),
    windowMs: Number(values["window-ms"]),
  });
  await mkdir(dirname(resolve(values.out)), { recursive: true });
  await writeFile(values.out, JSON.stringify(report, null, 2) + "\n", {
    flag: "wx",
  });
  console.log("Saved " + report.samples.length + " observations.");
}

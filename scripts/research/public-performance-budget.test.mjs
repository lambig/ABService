import { samePageUrl, sameRequestUrl, matchesDocumentUrl } from './url-identity.mjs';
import assert from "node:assert/strict";
import test from "node:test";
import { evaluatePerformanceBudget } from "./public-performance-budget.mjs";

function fixture() {
  const row = (
    url,
    type = "Document",
    scope = "main",
    transferBytes = 100,
  ) => ({
    url,
    type,
    scope,
    transferBytes,
    finished: true,
    redirected: false,
    status: 200,
    frameId: `${scope}-frame`,
    targetSession: "main",
  });
  const metadata = {
    schemaVersion: 3,
    target: "https://example.test",
    browser: "test-browser",
    node: "test-node",
    harnessSha256: "a".repeat(64),
    frameNetworkSha256: "b".repeat(64),
    conditions: {
      repeats: 1,
      windowMsAfterCommit: 5000,
      width: 390,
      height: 844,
      deviceScaleFactor: 2,
      headless: true,
      siteIsolation: "site-per-process",
      cpuThrottling: "none",
      networkThrottling: "none",
      scroll: "link click may scroll",
      cold: "new context",
      mode: "document-link",
      linkSelector: "a.next",
      order: "source, link, target",
    },
  };
  const samples = ["cold-1", "link-1", "target-cold-1"].map((label) => {
    const url =
      label === "cold-1"
        ? "https://example.test/"
        : "https://example.test/detail";
    return {
      label,
      metrics: { url },
      status: 200,
      htmlSha256: "c".repeat(64),
      redirectsObserved: false,
      requests: [row(url)],
      iframeRequests: [],
      frameCoverage: { requestedIframeIds: [], autoAttachedSessions: 0 },
      categories: { Script: { knownTransferBytes: 99999999 } },
    };
  });
  const report = { ...metadata, samples };
  const contract = {
    contractVersion: 1,
    id: "synthetic-fixed-content",
    sourceCorrespondence: {
      appSourceSha: "d".repeat(40),
      measurementHead: "e".repeat(40),
      evidenceSha256: "f".repeat(64),
      evidencePath: "synthetic-evidence.json",
    },
    expected: structuredClone(metadata),
    samples: samples.map((sample) => ({
      label: sample.label,
      url: sample.metrics.url,
      status: 200,
      htmlSha256: sample.htmlSha256,
      iframeExpected: false,
      limits: {
        main: {
          requests: 1,
          knownTransferBytes: 100,
          networkScriptRequests: 0,
          networkScriptKnownTransferBytes: 0,
        },
        iframe: {
          requests: 0,
          knownTransferBytes: 0,
          networkScriptRequests: 0,
          networkScriptKnownTransferBytes: 0,
        },
      },
    })),
  };
  return { report, contract, row };
}

test("uses raw request rows and explicitly limits a pass to network observations", () => {
  const { report, contract } = fixture();
  const result = evaluatePerformanceBudget(report, contract);
  assert.equal(result.networkOutcome, "PASS");
  assert.equal(result.samples[0].scopes.main.knownTransferBytes, 100);
  assert.match(result.coverage.inlineExecutableJavaScript, /not measured/);
  assert.match(result.coverage.hydration, /not measured/);
  assert.match(result.sourceCorrespondence.verification, /not inferred/);
});

test("one excessive sample fails even when other samples are below the limit", () => {
  const { report, contract } = fixture();
  report.samples[0].requests[0].transferBytes = 101;
  report.samples[1].requests[0].transferBytes = 0;
  assert.equal(
    evaluatePerformanceBudget(report, contract).networkOutcome,
    "FAIL",
  );
});

test("counts additional and zero-byte cached script requests independently", () => {
  const { report, contract, row } = fixture();
  report.samples[0].requests.push(
    row("https://example.test/new.js", "Script", "main", 0),
  );
  const result = evaluatePerformanceBudget(report, contract);
  assert.equal(result.networkOutcome, "FAIL");
  assert.equal(result.samples[0].scopes.main.networkScriptRequests, 1);
  assert.equal(
    result.samples[0].scopes.main.networkScriptKnownTransferBytes,
    0,
  );
});

test("iframe unknown bytes stay separate from known main bytes and never become a total pass", () => {
  const { report, contract, row } = fixture();
  const sample = report.samples[1];
  contract.samples[1].iframeExpected = true;
  contract.samples[1].limits.iframe = {
    requests: 1,
    knownTransferBytes: 10,
    networkScriptRequests: 1,
    networkScriptKnownTransferBytes: 10,
  };
  sample.frameCoverage = {
    requestedIframeIds: ["iframe-frame"],
    autoAttachedSessions: 1,
  };
  const unknown = row(
    "blob:https://external.test/blob-id",
    "Script",
    "iframe",
    null,
  );
  unknown.finished = false;
  delete unknown.status;
  sample.iframeRequests.push(unknown);
  const result = evaluatePerformanceBudget(report, contract);
  assert.equal(result.networkOutcome, "INDETERMINATE");
  assert.equal(result.samples[1].scopes.main.outcome, "PASS");
  assert.equal(result.samples[1].scopes.iframe.outcome, "INDETERMINATE");
  assert.equal(result.samples[1].scopes.iframe.unknownTransferCount, 1);
  assert.equal(result.samples[1].scopes.iframe.pending, 1);
  sample.iframeRequests.push(
    row("https://external.test/a.js", "Script", "iframe", 11),
  );
  const failed = evaluatePerformanceBudget(report, contract);
  assert.equal(failed.networkOutcome, "FAIL");
  assert.equal(failed.samples[1].scopes.iframe.unknownTransferCount, 1);
});

for (const [name, change] of [
  [
    "null bytes on completed request",
    (s) => {
      s.requests[0].transferBytes = null;
    },
  ],
  [
    "pending request with known bytes",
    (s) => {
      s.requests[0].finished = false;
    },
  ],
  [
    "missing byte field",
    (s) => {
      delete s.requests[0].transferBytes;
    },
  ],
  [
    "negative bytes",
    (s) => {
      s.requests[0].transferBytes = -1;
    },
  ],
  [
    "fractional bytes",
    (s) => {
      s.requests[0].transferBytes = 0.5;
    },
  ],
  [
    "NaN bytes",
    (s) => {
      s.requests[0].transferBytes = NaN;
    },
  ],
  [
    "missing request collection",
    (s) => {
      delete s.iframeRequests;
    },
  ],
  [
    "missing response status",
    (s) => {
      delete s.requests[0].status;
    },
  ],
  [
    "missing completion",
    (s) => {
      delete s.requests[0].finished;
    },
  ],
  [
    "wrong frame scope",
    (s) => {
      s.requests[0].scope = "iframe";
    },
  ],
  [
    "missing frame coverage",
    (s) => {
      delete s.frameCoverage;
    },
  ],
  [
    "redirect coverage",
    (s) => {
      s.redirectsObserved = true;
    },
  ],
])
  test(`${name} cannot produce a pass`, () => {
    const { report, contract } = fixture();
    change(report.samples[0]);
    assert.equal(
      evaluatePerformanceBudget(report, contract).networkOutcome,
      "INDETERMINATE",
    );
  });

test("requires exactly every role and repeat, including duplicate and extra detection", () => {
  for (const change of [
    (r) => r.samples.pop(),
    (r) => r.samples.push(structuredClone(r.samples[0])),
    (r) => r.samples.push({ label: "link-2" }),
  ]) {
    const { report, contract } = fixture();
    change(report);
    assert.equal(
      evaluatePerformanceBudget(report, contract).networkOutcome,
      "INDETERMINATE",
    );
  }
});

test("different content, timing window or measurement source is not comparable", () => {
  for (const change of [
    (r) => {
      r.samples[0].htmlSha256 = "0".repeat(64);
    },
    (r) => {
      r.conditions.windowMsAfterCommit = 1;
    },
    (r) => {
      r.harnessSha256 = "0".repeat(64);
    },
  ]) {
    const { report, contract } = fixture();
    change(report);
    assert.equal(
      evaluatePerformanceBudget(report, contract).networkOutcome,
      "INDETERMINATE",
    );
  }
});

test("noncomparable bytes do not claim a regression, but independent hard faults still fail consistently", () => {
  for (const change of [
    (r) => {
      r.samples[0].htmlSha256 = "0".repeat(64);
    },
    (r) => {
      r.harnessSha256 = "0".repeat(64);
    },
  ]) {
    const { report, contract } = fixture();
    change(report);
    report.samples[0].requests[0].transferBytes = 101;
    let result = evaluatePerformanceBudget(report, contract);
    assert.equal(result.comparable, false);
    assert.equal(result.networkOutcome, "INDETERMINATE");
    assert.equal(result.samples[0].networkOutcome, "INDETERMINATE");
    assert.equal(result.samples[0].scopes.main.outcome, "INDETERMINATE");
    assert.ok(!result.findings.some(({ code }) => code === "budget-exceeded"));
    report.samples[0].requests[0].failure = "connection reset";
    result = evaluatePerformanceBudget(report, contract);
    assert.equal(result.networkOutcome, "FAIL");
    assert.equal(result.samples[0].networkOutcome, "FAIL");
    assert.equal(result.samples[0].scopes.main.outcome, "FAIL");
  }
});

test("missing or unrelated iframe coverage IDs cannot give the iframe a pass", () => {
  for (const ids of [
    [],
    ["unrelated-frame"],
    ["iframe-frame", "extra-frame"],
    ["iframe-frame", "iframe-frame"],
  ]) {
    const { report, contract, row } = fixture();
    contract.samples[0].iframeExpected = true;
    contract.samples[0].limits.iframe = {
      requests: 1,
      knownTransferBytes: 100,
      networkScriptRequests: 0,
      networkScriptKnownTransferBytes: 0,
    };
    report.samples[0].iframeRequests.push(
      row("https://external.test/", "Document", "iframe"),
    );
    report.samples[0].frameCoverage.requestedIframeIds = ids;
    const result = evaluatePerformanceBudget(report, contract);
    assert.equal(result.networkOutcome, "INDETERMINATE");
    assert.equal(result.samples[0].scopes.iframe.outcome, "INDETERMINATE");
  }
});

test("detects own API in either scope without treating third-party Fetch as own API", () => {
  for (const scope of ["main", "iframe"]) {
    const { report, contract, row } = fixture();
    const key = scope === "main" ? "requests" : "iframeRequests";
    contract.samples[0].limits[scope].requests = 2;
    contract.samples[0].limits[scope].knownTransferBytes = 200;
    if (scope === "iframe") {
      contract.samples[0].iframeExpected = true;
      report.samples[0].frameCoverage.requestedIframeIds = ["iframe-frame"];
    }
    report.samples[0][key].push(
      row("https://external.test/api/item", "Fetch", scope),
    );
    assert.equal(
      evaluatePerformanceBudget(report, contract).networkOutcome,
      "PASS",
    );
    report.samples[0][key].at(-1).url = "https://example.test/%61pi/item";
    assert.equal(
      evaluatePerformanceBudget(report, contract).networkOutcome,
      "FAIL",
    );
  }
});

test("HTTP and network failures cannot disappear behind byte limits", () => {
  const { report, contract } = fixture();
  report.samples[0].requests[0].status = 503;
  report.samples[1].requests[0].failure = "connection reset";
  assert.equal(
    evaluatePerformanceBudget(report, contract).networkOutcome,
    "FAIL",
  );
});

test("invalid contracts fail early instead of silently disabling a limit", () => {
  for (const change of [
    (c) => {
      c.samples[0].limits.main.knownTransferBytes = NaN;
    },
    (c) => {
      c.samples.pop();
    },
    (c) => {
      delete c.expected.conditions.repeats;
    },
    (c) => {
      c.samples[1].htmlSha256 = "0".repeat(64);
    },
  ]) {
    const { report, contract } = fixture();
    change(contract);
    assert.throws(
      () => evaluatePerformanceBudget(report, contract),
      /Invalid budget contract/,
    );
  }
});

test("fragment navigation matches its fragment-free document request", () => {
  const { report, contract } = fixture();
  for (let index = 0; index < report.samples.length; index++) {
    const fragment = index === 0 ? "#top" : "#section";
    report.samples[index].metrics.url += fragment;
    contract.samples[index].url += fragment;
  }
  assert.equal(
    evaluatePerformanceBudget(report, contract).networkOutcome,
    "PASS",
  );
});

test("fragment differences still invalidate page identity", () => {
  const { report, contract } = fixture();
  report.samples[1].metrics.url += "#different";
  const result = evaluatePerformanceBudget(report, contract);
  assert.equal(result.networkOutcome, "INDETERMINATE");
  assert.ok(
    result.findings.some(
      (finding) => finding.code === "sample-identity-mismatch",
    ),
  );
});

test("document matching retains query strings and encoded hash characters", () => {
  for (const suffix of ["?edition=2", "%23section"]) {
    const { report, contract } = fixture();
    for (const index of [1, 2]) {
      report.samples[index].metrics.url += suffix + "#section";
      contract.samples[index].url += suffix + "#section";
    }
    const missing = evaluatePerformanceBudget(report, contract);
    assert.equal(missing.networkOutcome, "INDETERMINATE");
    assert.ok(
      missing.findings.some(
        (finding) => finding.code === "main-document-incomplete",
      ),
    );
    for (const index of [1, 2]) report.samples[index].requests[0].url += suffix;
    assert.equal(
      evaluatePerformanceBudget(report, contract).networkOutcome,
      "PASS",
    );
  }
});

test('only Document identity omits a fragment; request and final-page identity retain every byte', () => {
  const page = 'https://fixture.invalid/a%23b?q=1#section';
  const request = 'https://fixture.invalid/a%23b?q=1';
  assert.equal(matchesDocumentUrl(request, page), true);
  assert.equal(samePageUrl(page, page), true);
  assert.equal(sameRequestUrl(request, request), true);
  for (const changed of [request, page.replace('#section', '#other'), page.replace('q=1', 'q=2'), 'https://fixture.invalid/a#b?q=1#section'])
    assert.equal(samePageUrl(page, changed), false);
  assert.equal(sameRequestUrl(request, page), false);
  for (const changed of [request.replace('q=1', 'q=2'), 'https://fixture.invalid/a#b?q=1', page])
    assert.equal(matchesDocumentUrl(changed, page), false);
});

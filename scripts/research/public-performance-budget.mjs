import { readFile } from "node:fs/promises";
import { isDeepStrictEqual } from "node:util";
import { pathToFileURL } from "node:url";
import { samePageUrl, matchesDocumentUrl } from "./url-identity.mjs";

const hashPattern = /^[a-f0-9]{64}$/;
const shaPattern = /^[a-f0-9]{40}$/;
const integer = (value) => Number.isSafeInteger(value) && value >= 0;
const object = (value) =>
  value !== null && typeof value === "object" && !Array.isArray(value);
const limitNames = [
  "requests",
  "knownTransferBytes",
  "networkScriptRequests",
  "networkScriptKnownTransferBytes",
];
const metadataNames = [
  "schemaVersion",
  "target",
  "browser",
  "node",
  "harnessSha256",
  "frameNetworkSha256",
  "conditions",
];
const conditionNames = [
  "repeats",
  "windowMsAfterCommit",
  "width",
  "height",
  "deviceScaleFactor",
  "headless",
  "siteIsolation",
  "cpuThrottling",
  "networkThrottling",
  "scroll",
  "cold",
  "mode",
  "linkSelector",
  "order",
];

function parseUrl(value) {
  if (typeof value !== "string") return null;
  try {
    return new URL(value);
  } catch {
    return null;
  }
}

function validateContract(contract) {
  const require = (condition, name) => {
    if (!condition) throw new Error(`Invalid budget contract: ${name}`);
  };
  require(object(contract) &&
    contract.contractVersion === 1, "contractVersion");
  require(typeof contract.id === "string" && contract.id.length > 0, "id");
  const expected = contract.expected;
  require(object(expected) &&
    expected.schemaVersion === 3, "expected schemaVersion");
  const target = parseUrl(expected.target);
  require(target &&
    ["http:", "https:"].includes(target.protocol), "expected target");
  for (const key of ["browser", "node"])
    require(typeof expected[key] === "string" &&
      expected[key], `expected ${key}`);
  for (const key of ["harnessSha256", "frameNetworkSha256"])
    require(hashPattern.test(expected[key]), `expected ${key}`);
  const conditions = expected.conditions;
  require(object(conditions), "conditions");
  for (const key of conditionNames)
    require(Object.hasOwn(conditions, key), `conditions.${key}`);
  for (const key of ["repeats", "windowMsAfterCommit", "width", "height"])
    require(integer(conditions[key]) &&
      conditions[key] > 0, `conditions.${key}`);
  require(Number.isFinite(conditions.deviceScaleFactor) &&
    conditions.deviceScaleFactor > 0, "conditions.deviceScaleFactor");
  require(typeof conditions.headless === "boolean" &&
    conditions.mode === "document-link", "document-link conditions");
  for (const key of [
    "siteIsolation",
    "cpuThrottling",
    "networkThrottling",
    "scroll",
    "cold",
    "linkSelector",
    "order",
  ])
    require(typeof conditions[key] === "string" &&
      conditions[key], `conditions.${key}`);
  const source = contract.sourceCorrespondence;
  require(object(source) &&
    shaPattern.test(source.appSourceSha) &&
    shaPattern.test(source.measurementHead), "supplied source correspondence");
  require(hashPattern.test(source.evidenceSha256) &&
    typeof source.evidencePath === "string" &&
    source.evidencePath, "source evidence reference");
  require(Array.isArray(contract.samples), "samples");
  const labels = new Set();
  for (const sample of contract.samples) {
    require(object(sample) &&
      typeof sample.label === "string" &&
      !labels.has(sample.label), "unique expected label");
    labels.add(sample.label);
    require(parseUrl(sample.url)?.origin ===
      target.origin, `${sample.label} URL`);
    require(hashPattern.test(sample.htmlSha256) &&
      sample.status === 200, `${sample.label} HTML/status`);
    require(typeof sample.iframeExpected ===
      "boolean", `${sample.label} iframeExpected`);
    for (const scope of ["main", "iframe"]) {
      require(object(
        sample.limits?.[scope],
      ), `${sample.label} ${scope} limits`);
      for (const key of limitNames)
        require(integer(
          sample.limits[scope][key],
        ), `${sample.label} ${scope}.${key}`);
    }
    if (!sample.iframeExpected)
      require(limitNames.every(
        (key) => sample.limits.iframe[key] === 0,
      ), `${sample.label} absent iframe limits`);
  }
  const required = [];
  for (let repeat = 1; repeat <= conditions.repeats; repeat++) {
    for (const role of ["cold", "link", "target-cold"])
      required.push(`${role}-${repeat}`);
    const link = contract.samples.find(
      (sample) => sample.label === `link-${repeat}`,
    );
    const cold = contract.samples.find(
      (sample) => sample.label === `target-cold-${repeat}`,
    );
    require(link &&
      cold &&
      ["url", "status", "htmlSha256"].every(
        (key) => link[key] === cold[key],
      ), `repeat ${repeat} link/direct correspondence`);
  }
  require(labels.size === required.length &&
    required.every((label) =>
      labels.has(label),
    ), "complete cold/link/target-cold labels");
}

const outcome = (findings) =>
  findings.some((item) => item.level === "fail")
    ? "FAIL"
    : findings.some((item) => item.level === "indeterminate")
      ? "INDETERMINATE"
      : "PASS";

/** Evaluate fixed-snapshot network observations. Inline JS and hydration are not measured here. */
export function evaluatePerformanceBudget(report, contract) {
  validateContract(contract);
  const findings = [];
  const add = (level, code, at) => findings.push({ level, code, at });
  let metadataComparable = true;
  for (const key of metadataNames) {
    if (!isDeepStrictEqual(report?.[key], contract.expected[key])) {
      add("indeterminate", "metadata-mismatch", key);
      metadataComparable = false;
    }
  }
  const samples = Array.isArray(report?.samples) ? report.samples : [];
  if (!Array.isArray(report?.samples))
    add("indeterminate", "samples-missing", "report");
  const expectedLabels = new Set(
    contract.samples.map((sample) => sample.label),
  );
  const byLabel = new Map();
  for (const sample of samples) {
    if (!object(sample) || !expectedLabels.has(sample.label)) {
      add("indeterminate", "unexpected-sample", "samples");
      continue;
    }
    if (byLabel.has(sample.label))
      add("indeterminate", "duplicate-sample", sample.label);
    else byLabel.set(sample.label, sample);
  }
  const targetOrigin = new URL(contract.expected.target).origin;
  const evaluated = [];
  for (const expected of contract.samples) {
    const sample = byLabel.get(expected.label);
    if (!sample) {
      add("indeterminate", "sample-missing", expected.label);
      continue;
    }
    const begin = findings.length;
    let identityMatches = true;
    for (const [key, actual] of [
      ["url", sample.metrics?.url],
      ["status", sample.status],
      ["htmlSha256", sample.htmlSha256],
    ]) {
      if (key === "url" ? !samePageUrl(actual, expected[key]) : actual !== expected[key]) {
        add(
          "indeterminate",
          "sample-identity-mismatch",
          `${expected.label}.${key}`,
        );
        identityMatches = false;
      }
    }
    if (integer(sample.status) && sample.status >= 400)
      add("fail", "document-http-error", expected.label);
    if (sample.redirectsObserved !== false)
      add("indeterminate", "redirect-coverage", expected.label);
    const sampleComparable = metadataComparable && identityMatches;
    const scopes = {};
    for (const [scope, key] of [
      ["main", "requests"],
      ["iframe", "iframeRequests"],
    ]) {
      const start = findings.length;
      const rows = Array.isArray(sample[key]) ? sample[key] : [];
      if (!Array.isArray(sample[key]))
        add(
          "indeterminate",
          "request-rows-missing",
          `${expected.label}.${scope}`,
        );
      if (!sampleComparable)
        add(
          "indeterminate",
          "budget-not-comparable",
          `${expected.label}.${scope}`,
        );
      if (scope === "iframe") {
        const coverage = sample.frameCoverage;
        if (
          !object(coverage) ||
          !Array.isArray(coverage.requestedIframeIds) ||
          !coverage.requestedIframeIds.every(
            (id) => typeof id === "string" && id,
          ) ||
          !integer(coverage.autoAttachedSessions)
        ) {
          add("indeterminate", "frame-coverage-missing", expected.label);
        } else {
          const ids = coverage.requestedIframeIds;
          const rowIds = [...new Set(rows.map((row) => row?.frameId))];
          if (
            ids.length !== new Set(ids).size ||
            ids.length !== rowIds.length ||
            !rowIds.every((id) => ids.includes(id))
          )
            add("indeterminate", "frame-coverage-mismatch", expected.label);
          if (expected.iframeExpected !== ids.length > 0)
            add("indeterminate", "iframe-presence-mismatch", expected.label);
        }
      }
      const metrics = {
        requests: rows.length,
        knownTransferBytes: 0,
        networkScriptRequests: 0,
        networkScriptKnownTransferBytes: 0,
        unknownTransferCount: 0,
        pending: 0,
        failed: 0,
        httpErrors: 0,
        selfApiRequests: 0,
      };
      let mainDocuments = 0;
      for (const [index, row] of rows.entries()) {
        const at = `${expected.label}.${scope}[${index}]`;
        if (!object(row)) {
          add("indeterminate", "invalid-request-row", at);
          continue;
        }
        const url = parseUrl(row.url);
        if (
          !url ||
          typeof row.type !== "string" ||
          !row.type ||
          row.scope !== scope ||
          typeof row.frameId !== "string" ||
          !row.frameId ||
          typeof row.targetSession !== "string" ||
          !row.targetSession
        )
          add("indeterminate", "invalid-request-identity", at);
        if (url?.origin === targetOrigin) {
          let path;
          try {
            path = decodeURIComponent(url.pathname);
          } catch {
            add("indeterminate", "invalid-request-path", at);
          }
          if (path === "/api" || path?.startsWith("/api/")) {
            metrics.selfApiRequests++;
            add("fail", "self-api-request", at);
          }
        }
        if (
          scope === "main" &&
          row.type === "Document" &&
          // CDP request URLs omit fragments; page identity above remains exact.
          matchesDocumentUrl(row.url, expected.url) &&
          row.status === 200 &&
          row.finished === true
        )
          mainDocuments++;
        if (row.type === "Script") metrics.networkScriptRequests++;
        if (integer(row.transferBytes)) {
          metrics.knownTransferBytes += row.transferBytes;
          if (row.type === "Script")
            metrics.networkScriptKnownTransferBytes += row.transferBytes;
        } else {
          metrics.unknownTransferCount++;
          add(
            "indeterminate",
            row.transferBytes === null
              ? "unknown-transfer"
              : "invalid-transfer",
            at,
          );
        }
        if (typeof row.finished !== "boolean")
          add("indeterminate", "completion-field-missing", at);
        if (row.failure) {
          metrics.failed++;
          add("fail", "request-failed", at);
        }
        if (row.finished !== true) {
          metrics.pending++;
          add("indeterminate", "request-not-complete", at);
        }
        if (row.redirected !== false)
          add("indeterminate", "redirect-row-coverage", at);
        if (integer(row.status) && row.status >= 400 && row.status <= 599) {
          metrics.httpErrors++;
          add("fail", "request-http-error", at);
        }
        if (!integer(row.status) || row.status < 100 || row.status > 599)
          add("indeterminate", "response-status-unknown", at);
      }
      if (scope === "main" && mainDocuments !== 1)
        add(
          "indeterminate",
          "main-document-incomplete",
          `${expected.label}.${scope}`,
        );
      if (scope === "iframe" && expected.iframeExpected && rows.length === 0)
        add("indeterminate", "iframe-rows-missing", expected.label);
      for (const key of limitNames) {
        if (!integer(metrics[key]))
          add(
            "indeterminate",
            "metric-overflow",
            `${expected.label}.${scope}.${key}`,
          );
        else if (sampleComparable && metrics[key] > expected.limits[scope][key])
          add("fail", "budget-exceeded", `${expected.label}.${scope}.${key}`);
      }
      const scopedFindings = findings.slice(start);
      scopes[scope] = { ...metrics, outcome: outcome(scopedFindings) };
    }
    evaluated.push({
      label: expected.label,
      comparable: sampleComparable,
      scopes,
      networkOutcome: outcome(findings.slice(begin)),
    });
  }
  return {
    contractId: contract.id,
    comparable:
      metadataComparable &&
      evaluated.length === contract.samples.length &&
      evaluated.every((sample) => sample.comparable) &&
      !findings.some((item) =>
        ["duplicate-sample", "unexpected-sample"].includes(item.code),
      ),
    sourceCorrespondence: {
      ...contract.sourceCorrespondence,
      verification:
        "supplied evidence reference; not inferred or independently verified by this evaluator",
    },
    networkOutcome: outcome(findings),
    coverage: {
      inlineExecutableJavaScript: "not measured by schema 3 network rows",
      hydration: "not measured by schema 3 network rows",
      timeMetrics: "diagnostic only; no timing budget",
      scope:
        "fixed observation window; workers, other tabs and redirect-hop bytes are not covered",
    },
    findings,
    samples: evaluated,
  };
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  try {
    const [reportPath, contractPath] = process.argv.slice(2);
    if (!reportPath || !contractPath)
      throw new Error(
        "Usage: node public-performance-budget.mjs REPORT.json CONTRACT.json",
      );
    const [report, contract] = await Promise.all(
      [reportPath, contractPath].map(async (path) =>
        JSON.parse(await readFile(path, "utf8")),
      ),
    );
    const result = evaluatePerformanceBudget(report, contract);
    process.stdout.write(`${JSON.stringify(result, null, 2)}\n`);
    process.exitCode =
      result.networkOutcome === "PASS"
        ? 0
        : result.networkOutcome === "FAIL"
          ? 1
          : 2;
  } catch (error) {
    process.stderr.write(`${error.message}\n`);
    process.exitCode = 2;
  }
}

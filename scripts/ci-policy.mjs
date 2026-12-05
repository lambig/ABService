import assert from 'node:assert/strict';
import { browserJobs, browserKeys, browserSuites, browserOutputs, browserSelection } from './browser-policy.mjs';

// Workspace tracks own npm workspaces. The infrastructure track owns no workspace:
// its checks read infra/ and the tooling around it, never installed packages.
const workspaceTracks = ['application', 'listening'];
export const tracks = [...workspaceTracks, 'infrastructure'];
export const applicationChecks = ['backend', 'api_types', 'container'];

// Ownership is deliberately coarse. Unknown workspaces belong to both tracks
// until their boundary is decided; checks must not disappear when packages grow.
const ownership = {
  application: ['frontend-public', 'frontend-admin', 'e2e', 'packages/markup', 'packages/patterns',
    'packages/public-presentation', 'packages/admin-api', 'packages/seed-loader'],
  listening: [
    'packages/audio-dsp', 'packages/audio-worklet', 'packages/installation', 'packages/distribution-client',
    'packages/listening-preparation', 'packages/listening-presentation',
    'packages/player', 'packages/offline-storage', 'packages/offline-shell',
    'packages/offline-player', 'packages/visualizer',
  ],
};

export const jobs = {
  'backend-check': 'backend',
  'frontend-check': 'application',
  'api-types-check': 'api_types',
  'container-check': 'container',
  'container-check-amd64': 'container',
  'iac-check': 'infrastructure',
  e2e: 'application',
  'listening-check': 'listening',
  ...browserJobs,
};

const dependencies = (workspace) => Object.keys({
  ...workspace.dependencies, ...workspace.devDependencies,
  ...workspace.peerDependencies, ...workspace.optionalDependencies,
});

export const trackWorkspaces = (workspaces, track) => {
  assert.ok(workspaceTracks.includes(track), `Unknown CI track: ${track}`);
  const known = Object.values(ownership).flat();
  const roots = workspaces.filter((workspace) =>
    ownership[track].includes(workspace.location) || !known.includes(workspace.location));
  const expand = (selected) => {
    const names = new Set(selected.flatMap(dependencies));
    const next = workspaces.filter((workspace) => selected.includes(workspace) || names.has(workspace.name));
    return next.length === selected.length ? next : expand(next);
  };
  return expand(roots);
};

export const selectTracks = (files, workspaces) => {
  const members = Object.fromEntries(workspaceTracks.map((track) =>
    [track, new Set(trackWorkspaces(workspaces, track).map((workspace) => workspace.name))]));
  const fileTracks = (file) => {
    // Package metadata can change dependency edges or workspace membership.
    // Include deleted paths too: the caller uses --no-renames and no diff filter.
    const owner = workspaces.filter((workspace) => file.startsWith(`${workspace.location}/`))
      .sort((a, b) => b.location.length - a.location.length)[0];
    // Only non-executable documentation is excluded. Unknown code, tooling,
    // workflows and runtime settings require every track. Package metadata
    // concerns workspaces only; infrastructure checks install no packages.
    return [
      { matches: /(^|\/)package(?:-lock)?\.json$/.test(file), selected: workspaceTracks },
      { matches: Boolean(owner), selected: workspaceTracks.filter((track) => members[track].has(owner?.name)) },
      // Application jobs also run infra/ host and release checks, so infra/ keeps both.
      { matches: /^infra\//.test(file), selected: ['application', 'infrastructure'] },
      { matches: /^(backend|frontend-public|frontend-admin|e2e|docker)\//.test(file)
        || /^docker-compose[^/]*\.ya?ml$/.test(file), selected: ['application'] },
      { matches: /^docs\/.*\.md$/.test(file) || /^[^/]+\.md$/.test(file), selected: [] },
      { matches: true, selected: tracks },
    ].find((rule) => rule.matches).selected;
  };
  const selected = new Set(files.length === 0 ? tracks : files.flatMap(fileTracks));
  return Object.fromEntries(tracks.map((track) => [track, selected.has(track)]));
};

export const selectCI = ({ event, ref, files, workspaces, exists, e2eSpecs }) => {
  const plan = browserSelection({ event, ref, files, workspaces, exists, e2eSpecs });
  const selected = event === 'pull_request' || (event === 'push' && ref === 'refs/heads/main')
    ? selectTracks(files, workspaces) : Object.fromEntries(tracks.map((track) => [track, true]));
  const browsers = browserOutputs(plan);
  // Application E2E is a step within the application job, not a separate job.
  // A conservative browser fallback must never be hidden by track selection.
  selected.application ||= browsers.browser_e2e;
  // These jobs consume backend/Gradle, Docker/Compose and infra inputs, not
  // ordinary files inside the two frontend workspaces. Keep broad selection
  // for shared packages, metadata, tooling and any unclassified input.
  const frontendOnly = (event === 'pull_request' || (event === 'push' && ref === 'refs/heads/main'))
    && files.length > 0 && files.every((file) =>
      /^docs\/.*\.md$|^[^/]+\.md$/.test(file)
      || (/^frontend-(?:public|admin)\//.test(file) && !/(^|\/)package(?:-lock)?\.json$/.test(file)));
  const checks = Object.fromEntries(applicationChecks.map((key) => [key, selected.application && !frontendOnly]));
  // Generated types are a job output: editing either output still requires
  // regeneration even if no backend input changed.
  const redoclyConfigs = ['frontend-public', 'frontend-admin'].flatMap((location) =>
    ['redocly.yaml', 'redocly.yml', '.redocly.yaml', '.redocly.yml'].map((name) => `${location}/${name}`));
  // openapi-typescript auto-loads these files from each workspace. A config may
  // reference schemas/plugins elsewhere, so keep regeneration for any diff when
  // custom configuration exists instead of guessing its transitive inputs.
  // Changed paths also cover deleted configs, which exists() can no longer see.
  checks.api_types ||= redoclyConfigs.some((file) => files.includes(file) || exists?.(file))
    || files.some((file) => /^frontend-(?:public|admin)\/src\/lib\/api\/schema\.d\.ts$/.test(file));
  const reasons = Object.fromEntries(Object.entries(jobs).map(([job, key]) => [job,
    { ...selected, ...checks, ...browsers }[key]
      ? (applicationChecks.includes(key) && frontendOnly ? 'API generator input or custom configuration' : `selected by ${key}`)
      : (applicationChecks.includes(key) && frontendOnly ? 'frontend files do not change this job input' : `${key} unchanged`)]));
  return { ...selected, ...checks, ...browsers, browser_plan: JSON.stringify(plan), job_reasons: JSON.stringify(reasons) };
};

export const frontendTasks = (workspaces, track) => trackWorkspaces(workspaces, track).flatMap((workspace) => {
  const scripts = ['lint', 'typecheck', ...(workspace.location === 'e2e' ? [] : ['test']),
    ...(workspace.location.startsWith('packages/') ? ['build'] : [])]
    .filter((script) => workspace.scripts?.[script]);
  assert.ok(scripts.length > 0, `No frontend checks defined for ${workspace.name}`);
  return scripts.map((script) => ({ workspace: workspace.name, script }));
});

export const gateFailures = (needs, fullChecks = false) => {
  const outputs = needs.changes?.outputs;
  let plan;
  try {
    plan = JSON.parse(outputs?.browser_plan);
    assert.ok(Object.keys(browserSuites).every((id) => plan[id] === 'all' || Array.isArray(plan[id])));
    assert.ok(Object.entries(browserOutputs(plan)).every(([key, selected]) => outputs[key] === String(selected)));
  } catch { return ['Browser selection is missing, invalid or inconsistent']; }
  const validSelection = needs.changes?.result === 'success'
    && [...tracks, ...applicationChecks, ...browserKeys].every((track) => ['true', 'false'].includes(outputs?.[track]));
  if (fullChecks && Object.keys(browserSuites).some((id) => plan[id] !== 'all')) return ['Full CI requires all browser suites'];
  if (fullChecks && [...tracks, ...applicationChecks].some((track) => outputs[track] !== 'true')) return ['Full CI requires all tracks'];
  return validSelection ? Object.entries(jobs).flatMap(([job, track]) => {
    const result = needs[job]?.result;
    const selected = outputs[track] === 'true';
    const valid = selected ? result === 'success' : ['success', 'skipped'].includes(result);
    return valid ? [] : [`${job}: ${result ?? 'missing'} (required=${selected})`];
  }) : ['CI scope selection did not succeed with valid outputs'];
};

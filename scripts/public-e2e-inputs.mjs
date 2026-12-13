// Input classification is independent of Playwright's concurrency groups.
// article-layout-preview mutates admin scratch but also compares public HTML.
const publicInputs = [
  'albums', 'articles', 'card-covers', 'color-scheme', 'font-loading', 'footer',
  'home', 'markup-parity', 'navigation', 'page-kind', 'responsive',
  'security-headers', 'site-content-output', 'site-marks', 'smoke', 'static-404',
  'article-layout-preview',
];
const adminOnlyInputs = [
  'admin-audio-entry', 'admin-album-external-audios', 'admin-album-form',
  'admin-album-recovery', 'admin-album-results', 'admin-album-sections',
  'admin-album-tracks', 'admin-article-form', 'admin-editor-recovery',
  'admin-external-audio-preview', 'admin-markdown-assistance', 'admin-sessions', 'admin-distributions',
  'admin-site-contents', 'admin-album-pagination', 'admin-albums', 'admin-articles',
];
const paths = (names) => names.map((name) => `e2e/src/specs/${name}.spec.ts`);

export const publicFrontendSpecs = (present) => {
  const known = paths([...publicInputs, ...adminOnlyInputs]);
  // Missing inventory, new/deleted/moved specs or stale classification must not
  // silently omit coverage. The full Playwright configuration also validates
  // that every file belongs to exactly one concurrency group.
  if (!Array.isArray(present) || present.length !== known.length
    || new Set(present).size !== known.length || present.some((file) => !known.includes(file))) return 'all';
  return paths(publicInputs).sort();
};

import { reviewPlugin } from '../packages/eslint-config/rules/review-boundaries.js';

export default [
  { files: ['scripts/**/*.mjs', 'infra/release/hotfix-plan.mjs'], plugins: { review: reviewPlugin } },
  {
    files: ['scripts/research/*.mjs', 'infra/release/hotfix-plan.mjs', 'scripts/ci.mjs'],
    ignores: ['**/*.test.mjs'],
    rules: { 'review/external-command': ['error', ['npm']] },
  },
  { files: ['scripts/research/build-memory-source.mjs'], rules: { 'review/external-command': ['error', ['tar']] } },
  {
    files: ['scripts/research/*.mjs'], ignores: ['**/*.test.mjs', 'scripts/research/url-identity.mjs'],
    rules: { 'review/url-identity': 'error' },
  },
  { files: ['scripts/*.test.mjs'], rules: { 'review/workspace-ownership': 'error' } },
];

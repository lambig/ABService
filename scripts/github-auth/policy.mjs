// Absolute management-selected deadlines are never renewed by a client/restart.
export function trialDeadline(value) {
  if (value === undefined || value === null) return Infinity;
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(value) ||
      !Number.isFinite(Date.parse(value)) || new Date(value).toISOString() !== value) throw new Error('INVALID_TRIAL_DEADLINE');
  return Date.parse(value);
}
export function requireTrialOpen(config, now = Date.now()) {
  if (now >= trialDeadline(config.trialEndsAt)) throw new Error('TRIAL_EXPIRED');
}
export function hostPolicy(config, now = Date.now()) {
  const gitPurpose = config.gitPurpose ?? 'git';
  if (!['git', 'git-workflow'].includes(gitPurpose)) throw new Error('INVALID_GIT_PURPOSE');
  const deadline = trialDeadline(config.trialEndsAt);
  if (deadline !== Infinity && (deadline <= now || deadline - now > 15 * 60000)) throw new Error('INVALID_TRIAL_WINDOW');
  return { gitPurpose, purposes: gitPurpose === 'git' ? ['git', 'pr'] : ['git', 'pr', 'git-workflow'], trialEndsAt: config.trialEndsAt ?? null };
}
export function cleanStop(result) {
  return result?.stopped === true && result.unrevoked === 0 && result.unknownIssuances === 0 && result.latestExpiry === null;
}
export function trialUnits(id, installed, trialEndsAt) {
  const deadline = trialDeadline(trialEndsAt);
  if (!/^[a-z][a-z0-9-]{0,30}$/.test(id) || !/^\/opt\/abservice-github-auth\/[a-f0-9]{64}$/.test(installed) || deadline === Infinity) throw new Error('INVALID_TRIAL_CONFIG');
  const calendar = new Date(deadline).toISOString().replace('T', ' ').replace('Z', ' UTC');
  return {
    service: `[Unit]\nDescription=End scoped authentication trial (${id})\n[Service]\nType=oneshot\nExecStart=${installed}/node ${installed}/manager.mjs stop ${id}\nTimeoutStartSec=90\n`,
    timer: `[Unit]\nDescription=Fixed authentication trial deadline (${id})\n[Timer]\nOnCalendar=${calendar}\nAccuracySec=1s\nRandomizedDelaySec=0\nPersistent=true\nUnit=abservice-auth-deadline-${id}.service\n[Install]\nWantedBy=timers.target\n`,
  };
}

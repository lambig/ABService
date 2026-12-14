import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, renameSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export const tasks = ['spotlessCheck', 'checkstyleMain', 'checkstyleTest', 'checkstyleIntegrationTest', 'pmdMain', 'pmdTest', 'pmdIntegrationTest', 'test'];
export const affectsQuality = (path) => /^(backend\/|docker\/workspace\/|\.githooks\/|scripts\/(publication-(quality|check)|setup-workspace-hooks|jj-git)\.|package(-lock)?\.json$|\.nvmrc$)/.test(path);
const digest = (value) => createHash('sha256').update(value).digest('hex');
const ownFile = fileURLToPath(import.meta.url);
function call(command, args, options = {}) {
  const result = spawnSync(command, args, { encoding: 'utf8', maxBuffer: 32 * 1024 * 1024, ...options });
  if (result.error || result.status !== 0) throw new Error(`Quality command failed (${result.status ?? result.error?.code}): ${command}`);
  return result;
}

// The receipt is an optimization within the developer's trust boundary, not a
// signature or a defence against code running as that same OS user.
export function checkQuality({ repo, base, head, paths, cacheRoot = join(repo, '.dev-env/quality') }) {
  if (![base, head].every((sha) => /^[a-f0-9]{40}$/.test(sha))) throw new Error('Quality checks require full commit IDs.');
  if (!paths.some(affectsQuality)) return { skipped: true };
  const git = (args, options) => call('/usr/bin/git', ['--no-replace-objects', '-C', repo, ...args], options).stdout;
  const hasWrapper = (sha) => spawnSync('/usr/bin/git', ['--no-replace-objects', '-C', repo, 'cat-file', '-e', `${sha}:backend/gradlew`], { stdio: 'ignore' }).status === 0;
  // Repositories used by the Git/JJ transport fixtures do not have a backend.
  if (!hasWrapper(head) && !hasWrapper(base)) return { skipped: true };
  if (!hasWrapper(head)) throw new Error('Outgoing head has no backend Gradle wrapper.');
  const javaHome = process.env.JAVA_HOME;
  if (!javaHome) throw new Error('Quality checks require JAVA_HOME for the pinned JDK in the push environment.');
  const java = realpathSync(join(javaHome, 'bin/java'));
  const env = {
    PATH: `${join(javaHome, 'bin')}:/usr/local/bin:/usr/bin:/bin`, JAVA_HOME: javaHome,
    LANG: 'C.UTF-8', LC_ALL: 'C.UTF-8', TZ: 'UTC', CI: 'true',
  };
  const javaVersion = call(java, ['-version'], { env });
  const fingerprint = {
    version: 1, tree: git(['rev-parse', `${head}^{tree}`]).trim(),
    runner: digest(readFileSync(ownFile)), tasks,
    java, javaBinary: digest(readFileSync(java)),
    javaVersion: javaVersion.stdout + javaVersion.stderr,
    javaRelease: existsSync(join(javaHome, 'release')) ? digest(readFileSync(join(javaHome, 'release'))) : null,
    javaSecurity: existsSync(join(javaHome, 'conf/security/java.security')) ? digest(readFileSync(join(javaHome, 'conf/security/java.security'))) : null,
    node: process.version, platform: process.platform, arch: process.arch, environment: { ...env },
    args: ['--no-daemon', '--no-build-cache', '--no-configuration-cache', '--console=plain', ...tasks],
  };
  const key = digest(JSON.stringify(fingerprint));
  cacheRoot = resolve(cacheRoot);
  mkdirSync(cacheRoot, { recursive: true, mode: 0o700 });
  const receipt = join(cacheRoot, `${key}.json`);
  try {
    const previous = JSON.parse(readFileSync(receipt, 'utf8'));
    const log = join(cacheRoot, previous.log);
    if (previous.result === 'passed' && JSON.stringify(previous.fingerprint) === JSON.stringify(fingerprint) &&
        /^run-[A-Za-z0-9]+\.log$/.test(previous.log) &&
        previous.logSha256 === digest(readFileSync(log))) {
      console.error(`Quality check reused: ${head} (${key})`);
      return { cached: true, key, log };
    }
  } catch { /* Missing, interrupted or mismatched evidence is never a success. */ }
  rmSync(receipt, { force: true });
  const runRoot = mkdtempSync(join(cacheRoot, 'run-'));
  const log = runRoot + '.log';
  const source = join(runRoot, 'source');
  mkdirSync(source);
  // A fresh checkout is fixed to the outgoing tree, independent of the working copy.
  // HOME is fresh, with no host credentials, Gradle init scripts or Maven-local jars.
  env.HOME = join(runRoot, 'home');
  env.GRADLE_USER_HOME = join(runRoot, 'gradle');
  mkdirSync(env.HOME);
  mkdirSync(env.GRADLE_USER_HOME, { recursive: true });
  for (const folder of ['caches', 'wrapper']) {
    const shared = join(cacheRoot, 'gradle', folder);
    mkdirSync(shared, { recursive: true });
    symlinkSync(shared, join(env.GRADLE_USER_HOME, folder), 'dir');
  }
  try {
    const gitEnv = { ...env, GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: '/dev/null' };
    // git archive would honor export-ignore/export-subst and test different bytes.
    call('/usr/bin/git', ['clone', '--quiet', '--shared', '--no-checkout', '--', repo, source], { env: gitEnv });
    call('/usr/bin/git', ['-C', source, '-c', 'core.hooksPath=/dev/null', '-c', 'core.autocrlf=false',
      '-c', 'core.attributesFile=/dev/null', 'checkout', '--quiet', '--detach', head], { env: gitEnv });
    console.error(`Quality check running: ${head}`);
    const result = spawnSync('bash', [join(source, 'backend/gradlew'), '-p', join(source, 'backend'), ...fingerprint.args], {
      cwd: source, env, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024,
    });
    writeFileSync(log, (result.stdout ?? '') + (result.stderr ?? ''), { mode: 0o600 });
    if (result.error || result.status !== 0) {
      throw new Error(`Outgoing head quality failed (${result.status ?? result.error?.code}): ${head}; log: ${log}`);
    }
    const tempReceipt = join(runRoot, 'receipt.json');
    writeFileSync(tempReceipt, JSON.stringify({ result: 'passed', head, fingerprint, log: log.slice(cacheRoot.length + 1), logSha256: digest(readFileSync(log)) }) + '\n', { mode: 0o600 });
    renameSync(tempReceipt, receipt);
    console.error(`Quality check passed: ${head}; log: ${log}`);
    return { cached: false, key, log };
  } finally {
    rmSync(runRoot, { recursive: true, force: true });
  }
}

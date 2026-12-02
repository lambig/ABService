import assert from 'node:assert/strict';
import test from 'node:test';
import { chmodSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { readTrustedConfig } from './trusted-config.mjs';

test('root-owned configuration rejects writable ancestors and symlink substitution', { skip: process.getuid?.() !== 0 }, () => {
  const dir = mkdtempSync('/run/auth-config-fixture-');
  try {
    const file = join(dir, 'config.json');
    writeFileSync(file, '{"fixture":true}', { mode: 0o644 });
    assert.deepEqual(readTrustedConfig(file), { fixture: true });
    chmodSync(dir, 0o777);
    assert.throws(() => readTrustedConfig(file), /UNTRUSTED_CONFIG/);
    chmodSync(dir, 0o700);
    symlinkSync(file, join(dir, 'alias.json'));
    assert.throws(() => readTrustedConfig(join(dir, 'alias.json')), /UNTRUSTED_CONFIG/);
    chmodSync(file, 0o666);
    assert.throws(() => readTrustedConfig(file), /UNTRUSTED_CONFIG/);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

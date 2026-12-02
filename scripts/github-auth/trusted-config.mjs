import { lstatSync, readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';

// Every ancestor matters: an immutable file in a replaceable directory is mutable.
export function readTrustedConfig(value) {
  const path = resolve(value);
  for (let current = path; ; current = dirname(current)) {
    const stat = lstatSync(current);
    if (stat.isSymbolicLink() || stat.uid !== 0 || (stat.mode & 0o022) !== 0 ||
        (current === path ? !stat.isFile() : !stat.isDirectory())) throw new Error('UNTRUSTED_CONFIG');
    if (current === dirname(current)) break;
  }
  return JSON.parse(readFileSync(path, 'utf8'));
}

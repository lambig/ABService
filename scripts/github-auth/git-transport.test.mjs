import assert from 'node:assert/strict';
import test from 'node:test';
import { createServer } from 'node:http';
import { spawn } from 'node:child_process';
import { mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

test('scoped Git suppresses inherited HTTP and trace diagnostics before sending fixture headers', {
  skip: process.platform !== 'linux', timeout: 15000,
}, async () => {
  const directory = mkdtempSync(join(tmpdir(), 'git-trace-fixture-'));
  const marker = 'deliberately-invalid-trace-fixture';
  const received = [];
  const server = createServer((request, response) => {
    received.push(request.headers['x-auth-fixture']);
    response.writeHead(404, { 'content-type': 'text/plain' });
    response.end('fixture repository unavailable');
  });
  try {
    await new Promise(done => server.listen(0, '127.0.0.1', done));
    const endpoint = `http://127.0.0.1:${server.address().port}/fixture.git`;
    for (const scoped of [false, true]) {
      const env = { ...process.env, GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: '/dev/null',
        GIT_CURL_VERBOSE: '0', GIT_TRACE_REDACT: '0', GIT_TERMINAL_PROMPT: '0' };
      for (const key of Object.keys(env)) {
        if (key.startsWith('AB_AUTH_') || key.startsWith('GIT_TRACE')) delete env[key];
      }
      env.GIT_TRACE_REDACT = '0';
      for (const name of ['GIT_TRACE', 'GIT_TRACE_CURL', 'GIT_TRACE_PACKET', 'GIT_TRACE2', 'GIT_TRACE2_EVENT', 'GIT_TRACE2_PERF']) {
        env[name] = join(directory, `${scoped}-${name}.log`);
      }
      if (scoped) Object.assign(env, { AB_AUTH_SOCKET: '/fixture/no-credentials.sock',
        AB_AUTH_REPOSITORY: 'fixture/project', AB_AUTH_REPOSITORY_ID: '3' });
      const result = await new Promise((accept, reject) => {
        const child = spawn(process.execPath, [fileURLToPath(new URL('../jj-git.mjs', import.meta.url)),
          '-c', 'http.proxy=', '-c', `http.extraHeader=X-Auth-Fixture: ${marker}`, 'ls-remote', endpoint],
        { cwd: directory, env, stdio: ['ignore', 'pipe', 'pipe'] });
        let output = '';
        child.stdout.on('data', data => { output += data; });
        child.stderr.on('data', data => { output += data; });
        child.on('error', reject);
        child.on('close', code => accept({ code, output }));
      });
      assert.equal(result.code, 128);
      assert.equal(received.at(-1), marker, 'real Git must reach the loopback fixture');
      const traceFiles = readdirSync(directory).filter(name => name.startsWith(`${scoped}-`));
      const diagnostics = result.output + traceFiles.map(name => readFileSync(join(directory, name), 'utf8')).join('');
      if (scoped) {
        assert.equal(traceFiles.length, 0, 'scoped Git must not create diagnostic files');
        assert.ok(!diagnostics.includes(marker), 'scoped Git must not log request headers');
        assert.doesNotMatch(diagnostics, /== Info:|Send header:|Recv header:/);
      } else {
        assert.ok(diagnostics.includes(marker), 'control must reproduce Git diagnostics with a false-looking value');
      }
    }
  } finally {
    await new Promise(done => server.close(done));
    rmSync(directory, { recursive: true, force: true });
  }
});

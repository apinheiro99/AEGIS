import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const script = fileURLToPath(new URL('../ci/validation-summary.mjs', import.meta.url));
const node = process.execPath;
const tmp = () => mkdtempSync(path.join(tmpdir(), 'vsum-'));
const run = (args, { env = {}, cwd = tmp() } = {}) => {
  const r = spawnSync(node, [script, ...args], { cwd, encoding: 'utf8', env: { PATH: process.env.PATH, ...env } });
  const read = (file) => readFileSync(path.join(cwd, 'ci-summary', file), 'utf8');
  return { ...r, cwd, read, json: (name) => JSON.parse(read(`${name}.json`)) };
};

test('success writes JSON and TXT with CI metadata and no output excerpt', () => {
  const r = run(['Backend Tests', node, '-e', 'console.log("hello")'], {
    env: { CI_PIPELINE_ID: '11', CI_JOB_ID: '22', CI_COMMIT_SHA: 'abc123' },
  });
  assert.equal(r.status, 0);
  assert.match(r.stdout, /hello/);
  const s = r.json('backend-tests');
  assert.deepEqual([s.gate, s.pipeline_id, s.job_id, s.commit_sha, s.exit_code], ['Backend Tests', '11', '22', 'abc123', 0]);
  assert.ok(Date.parse(s.finished_at) >= Date.parse(s.started_at));
  assert.equal(typeof s.duration_ms, 'number');
  assert.equal(s.output_excerpt, undefined);
  assert.match(r.read('backend-tests.txt'), /gate: Backend Tests[\s\S]*exit_code: 0/);
});

test('failure preserves the exit code and keeps the end of the output', () => {
  const r = run(['Lint', node, '-e', 'for (let i = 0; i < 500; i++) console.log("line " + i); console.error("boom"); process.exitCode = 7']);
  assert.equal(r.status, 7);
  const s = r.json('lint');
  assert.equal(s.exit_code, 7);
  assert.match(s.output_excerpt, /line 499/);
  assert.match(s.output_excerpt, /boom/);
  assert.doesNotMatch(s.output_excerpt, /line 0\n/);
  assert.match(r.read('lint.txt'), /boom/);
});

test('runs without a shell', () => {
  const r = run(['noshell', node, '-e', 'console.log(process.argv[1])', '$(echo pwned); true']);
  assert.match(r.stdout, /\$\(echo pwned\); true/);
});

test('spawn failure still writes a summary', () => {
  const r = run(['missing', 'definitely-not-a-command-xyz']);
  assert.equal(r.status, 127);
  assert.match(r.json('missing').output_excerpt, /ENOENT/);
});

test('signal termination maps to 128+n', () => {
  const r = run(['sig', node, '-e', 'process.kill(process.pid, "SIGKILL")']);
  assert.equal(r.status, 137);
  assert.equal(r.json('sig').signal, 'SIGKILL');
});

test('SIGTERM to the wrapper is forwarded and the summary is written', async () => {
  const cwd = tmp();
  const child = spawn(node, [script, 'term', node, '-e', 'console.log("up"); setInterval(() => {}, 1000)'], { cwd });
  await new Promise((resolve, reject) => {
    child.stdout.once('data', resolve);
    child.once('close', () => reject(new Error('wrapper exited before the command printed')));
  });
  child.kill('SIGTERM');
  const code = await new Promise((resolve) => child.on('close', resolve));
  assert.equal(code, 143);
  assert.equal(JSON.parse(readFileSync(path.join(cwd, 'ci-summary/term.json'), 'utf8')).exit_code, 143);
});

test('never persists secrets', () => {
  // Fake values, assembled at runtime so no scanner-shaped literal lives in the repo.
  const envSecret = ['s3cr3t', 'value', 'from', 'env'].join('-');
  const pat = ['glpat', 'x'.repeat(20)].join('-');
  const body = [
    'console.log(process.env.DEPLOY_TOKEN)',
    `console.log("${pat}")`,
    'console.log("Authorization: Bearer abc.def.ghi")',
    'console.log("https://user:hunter22@host/repo")',
    'console.log("DB_PASSWORD=topsecret99")',
    'console.log("-----BEGIN OPENSSH PRIVATE " + "KEY-----\\nAAAAkeybody\\n-----END OPENSSH PRIVATE " + "KEY-----")',
    'process.exitCode = 1',
  ].join(';');
  const r = run([`gate ${envSecret}`, node, '-e', body], { env: { DEPLOY_TOKEN: envSecret } });
  assert.equal(r.status, 1);
  const files = r.read('gate-redacted.json') + r.read('gate-redacted.txt');
  for (const leak of [envSecret, pat, 'abc.def.ghi', 'hunter22', 'topsecret99', 'AAAAkeybody']) {
    assert.ok(!files.includes(leak), `leaked ${leak}`);
  }
});

test('unwritable summary fails a passing command but keeps a failing code', () => {
  for (const [code, expected] of [[0, 1], [5, 5]]) {
    const cwd = tmp();
    writeFileSync(path.join(cwd, 'ci-summary'), 'not a directory');
    assert.equal(run(['w', node, '-e', `process.exitCode = ${code}`], { cwd }).status, expected);
  }
});

test('missing arguments is a usage error', () => {
  const r = run(['only-name']);
  assert.equal(r.status, 2);
  assert.ok(!existsSync(path.join(r.cwd, 'ci-summary')));
});

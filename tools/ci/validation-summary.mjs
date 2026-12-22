#!/usr/bin/env node
// Usage: node tools/ci/validation-summary.mjs "<gate>" <command> [args...]
// Runs the command without a shell, preserves its exit code and writes
// ci-summary/<gate>.json and .txt. Output excerpts are redacted on a best-effort basis.
import { spawn } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { constants } from 'node:os';
import { stripVTControlCharacters } from 'node:util';

const TAIL_BYTES = 64 * 1024;
const LOG_BYTES = 1024 * 1024;
const EXCERPT_LINES = 40;
const EXCERPT_CHARS = 4000;
const SECRET_NAME = /TOKEN|SECRET|PASS|KEY|CREDENTIAL|AUTH|COOKIE|PRIVATE|_B64$/i;

const envSecrets = Object.entries(process.env)
  .filter(([name]) => SECRET_NAME.test(name))
  .flatMap(([, value]) => [value, ...value.split(/\r?\n/)])
  .filter((value) => value.length >= 6)
  .sort((a, b) => b.length - a.length);

function redact(text) {
  let out = stripVTControlCharacters(text);
  for (const secret of envSecrets) out = out.replaceAll(secret, '[redacted]');
  return out
    .replace(/-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?(-----END [A-Z ]*PRIVATE KEY-----|$)/g, '[redacted]')
    .replace(/^[\s\S]*-----END [A-Z ]*PRIVATE KEY-----/, '[redacted]')
    .replace(/\b(?:gl[a-z]{2,5}-|gh[pousr]_|sk-)[A-Za-z0-9_.-]{16,}/g, '[redacted]')
    .replace(/\beyJ[\w-]+\.[\w-]+\.[\w-]+/g, '[redacted]')
    .replace(/(authorization|cookie)(["']?\s*[:=]\s*).+/gi, '$1$2[redacted]')
    .replace(/\b(bearer|basic)\s+[\w.+/=~-]{8,}/gi, '$1 [redacted]')
    .replace(/(\w+:\/\/)[^\s/@]+@/g, '$1[redacted]@')
    .replace(/([\w-]*(?:token|secret|password|passwd|api[_-]?key)["']?\s*[:=]\s*)("[^"]*"|'[^']*'|[^\s,;&]+)/gi, '$1[redacted]');
}

const [gate, command, ...args] = process.argv.slice(2);
if (!gate || !command) {
  console.error('usage: validation-summary.mjs "<gate>" <command> [args...]');
  process.exit(2);
}

let tail = Buffer.alloc(0);
let truncated = false;
let log = Buffer.alloc(0);
function capture(chunk) {
  log = Buffer.concat([log, chunk]).subarray(-LOG_BYTES);
  tail = Buffer.concat([tail, chunk]);
  if (tail.length > TAIL_BYTES) {
    tail = tail.subarray(-TAIL_BYTES);
    truncated = true;
  }
}

function excerpt() {
  let text = tail.toString('utf8');
  // A cut first line could hold half a secret that no pattern would match.
  if (truncated) text = text.slice(text.indexOf('\n') + 1 || text.length);
  return redact(text).trimEnd().split('\n').slice(-EXCERPT_LINES).join('\n').slice(-EXCERPT_CHARS);
}

const started = new Date();
let finished = false;

function finish(exitCode, signal) {
  if (finished) return;
  finished = true;
  const ended = new Date();
  const safeGate = redact(gate);
  const summary = {
    gate: safeGate,
    pipeline_id: process.env.CI_PIPELINE_ID ?? null,
    job_id: process.env.CI_JOB_ID ?? null,
    commit_sha: process.env.CI_COMMIT_SHA ?? null,
    started_at: started.toISOString(),
    finished_at: ended.toISOString(),
    duration_ms: ended - started,
    exit_code: exitCode,
    signal: signal ?? null,
  };
  if (exitCode !== 0) summary.output_excerpt = excerpt();

  const slug = safeGate.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'gate';
  const { output_excerpt: output, ...fields } = summary;
  const text = Object.entries(fields).map(([key, value]) => `${key}: ${value ?? '-'}`).join('\n');
  process.exitCode = exitCode;
  try {
    mkdirSync('ci-summary', { recursive: true });
    writeFileSync(`ci-summary/${slug}.log`, redact(log.toString('utf8')));
    writeFileSync(`ci-summary/${slug}.json`, `${JSON.stringify(summary, null, 2)}\n`);
    writeFileSync(`ci-summary/${slug}.txt`, `${text}\n${output === undefined ? '' : `\n--- output ---\n${output}\n`}`);
  } catch (error) {
    console.error(`validation-summary: cannot write summary: ${error.message}`);
    process.exitCode = exitCode || 1;
  }
}

function fail(error) {
  const message = `validation-summary: cannot run command: ${error.code ?? error.message}\n`;
  process.stderr.write(message);
  capture(Buffer.from(message));
  finish(error.code === 'ENOENT' ? 127 : 126);
}

try {
  const child = spawn(command, args, { shell: false, stdio: ['inherit', 'pipe', 'pipe'] });
  for (const [source, sink] of [[child.stdout, process.stdout], [child.stderr, process.stderr]]) {
    source.on('data', (chunk) => {
      sink.write(chunk);
      capture(chunk);
    });
  }
  for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP']) process.on(signal, () => child.kill(signal));
  child.on('error', fail);
  // A surviving grandchild can hold the pipes open; do not wait for it forever.
  child.on('exit', () => setTimeout(() => { child.stdout.destroy(); child.stderr.destroy(); }, 5000).unref());
  child.on('close', (code, signal) => finish(code ?? 128 + (constants.signals[signal] ?? 0), signal));
} catch (error) {
  fail(error);
}

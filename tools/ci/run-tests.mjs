// Usage: node tools/ci/run-tests.mjs  (shard chosen by CI_NODE_INDEX / CI_NODE_TOTAL; history from CI_TEST_HISTORY)
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { relative } from 'node:path';
import { buildPlan } from './test-plan.mjs';

const vitest = 'node_modules/vitest/vitest.mjs';
const inventory = execFileSync(process.execPath, [vitest, 'list', '--filesOnly'], { encoding: 'utf8' })
  .split('\n').map((l) => l.trim()).filter((l) => /\.test\.tsx?$/.test(l)).map((l) => relative(process.cwd(), l.replace(/^\[.*?\]\s*/, '')));
let history = null;
try { history = JSON.parse(readFileSync(process.env.CI_TEST_HISTORY ?? 'ci-history/test-durations.json', 'utf8')); } catch { /* fallback */ }
const total = Number(process.env.CI_NODE_TOTAL ?? 1);
const index = Number(process.env.CI_NODE_INDEX ?? 1);
// Parallel nodes must agree on the split, so they only use history that the whole pipeline shares (CI_TEST_HISTORY).
const plan = buildPlan(inventory, total > 1 && !process.env.CI_TEST_HISTORY ? null : history, { shards: total });
const mine = plan.shards[index - 1]?.tests ?? [];
mkdirSync('ci-results', { recursive: true });
writeFileSync('ci-results/shard-manifest.json', JSON.stringify(plan, null, 2) + '\n');
console.log(`shard ${index}/${total}: ${mine.length}/${inventory.length} files (${plan.algorithm})`);

const tests = [];
let failed = false;
const save = () => writeFileSync(`ci-results/durations-${index}.json`, JSON.stringify({
  schema_version: '1.0', commit_sha: process.env.CI_COMMIT_SHA ?? null, pipeline_id: process.env.CI_PIPELINE_ID ?? null, runner_class: 'scope', tests,
}, null, 2) + '\n');
for (const path of mine) {
  const start = performance.now();
  const ok = spawnSync(process.execPath, [vitest, 'run', path], { stdio: 'inherit' }).status === 0;
  tests.push({ path, duration_ms: Math.max(1, Math.round(performance.now() - start)), outcome: ok ? 'passed' : 'failed' });
  failed ||= !ok;
  save();
}
save();
process.exitCode = failed ? 1 : 0;

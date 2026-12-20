// Writes ci-plan/child.yml: N test shards chosen from measured durations, plus a job that joins the timings.
// With REUSE_VALIDATION=true no test runs again; the child only republishes the timing history.
import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { relative } from 'node:path';
import { pathToFileURL } from 'node:url';
import { buildPlan } from './test-plan.mjs';

export function childYaml(shards, reuse) {
  const head = `default:
  tags: [aegis]
  image: node:26-bookworm

stages: [test, history]
`;
  const history = `
"test-history":
  stage: history
  needs:
    - pipeline: $PARENT_PIPELINE_ID
      job: test-plan
${reuse ? '' : `    - job: "Tests"
      artifacts: true
`}  script:
    - node tools/ci/merge-durations.mjs
  artifacts:
    when: always
    expire_in: 3 days
    paths: [ci-results/test-durations.json]
`;
  if (reuse) return head + history;
  return `${head}
"Tests":
  stage: test
  parallel: ${shards}
  needs:
    - pipeline: $PARENT_PIPELINE_ID
      job: test-plan
  variables:
    CI_TEST_HISTORY: ci-plan/history.json
  before_script:
    - npm ci --cache .npm --prefer-offline --no-audit --no-fund
  cache:
    key:
      files: [package-lock.json]
    paths: [.npm/]
  script:
    - node tools/ci/validation-summary.mjs "Tests $CI_NODE_INDEX-$CI_NODE_TOTAL" node tools/ci/run-tests.mjs
  artifacts:
    when: always
    expire_in: 3 days
    paths: [ci-summary/, ci-results/]
${history}`;
}

function main() {
  const reuse = process.env.REUSE_VALIDATION === 'true';
  mkdirSync('ci-plan', { recursive: true });
  let history = null;
  try { history = JSON.parse(readFileSync('ci-history/test-durations.json', 'utf8')); } catch { /* first run */ }
  writeFileSync('ci-plan/history.json', JSON.stringify(history ?? {}) + '\n');
  let shards = 1;
  if (!reuse) {
    const vitest = 'node_modules/vitest/vitest.mjs';
    const files = execFileSync(process.execPath, [vitest, 'list', '--filesOnly'], { encoding: 'utf8' })
      .split('\n').map((l) => l.trim()).filter((l) => /\.test\.tsx?$/.test(l)).map((l) => relative(process.cwd(), l.replace(/^\[.*?\]\s*/, '')));
    const plan = buildPlan(files, history);
    shards = plan.shard_count;
    writeFileSync('ci-plan/shard-manifest.json', JSON.stringify(plan, null, 2) + '\n');
  }
  writeFileSync('ci-plan/child.yml', childYaml(shards, reuse));
  console.log(reuse ? 'validation reused' : `${shards} test shard(s)`);
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) main();

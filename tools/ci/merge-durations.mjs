// Joins ci-results/durations-<shard>.json into test-durations.json. Without shard files, keeps the previous history.
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';

mkdirSync('ci-results', { recursive: true });
const parts = readdirSync('ci-results').filter((f) => /^durations-\d+\.json$/.test(f)).map((f) => JSON.parse(readFileSync(`ci-results/${f}`, 'utf8')));
const merged = parts.length
  ? { ...parts[0], tests: parts.flatMap((p) => p.tests).sort((a, b) => a.path.localeCompare(b.path)) }
  : JSON.parse(readFileSync('ci-plan/history.json', 'utf8'));
writeFileSync('ci-results/test-durations.json', JSON.stringify(merged, null, 2) + '\n');

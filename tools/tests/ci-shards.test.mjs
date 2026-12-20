import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildPlan } from '../ci/test-plan.mjs';

const inv = ['c.test.ts', 'a.test.ts', 'b.test.ts', 'd.test.ts'];
const hist = (ms) => ({ schema_version: '1.0', runner_class: 'scope', tests: Object.entries(ms).map(([path, duration_ms]) => ({ path, duration_ms, outcome: 'passed' })) });
const all = (p) => p.shards.flatMap((s) => s.tests).sort();

test('no history: deterministic round-robin over sorted paths', () => {
  const p = buildPlan(inv, null, { shards: 2 });
  assert.equal(p.algorithm, 'round-robin');
  assert.deepEqual(p.shards.map((s) => s.tests), [['a.test.ts', 'c.test.ts'], ['b.test.ts', 'd.test.ts']]);
});
test('history: LPT, identical input gives identical manifest, new test kept', () => {
  const h = hist({ 'a.test.ts': 100000, 'b.test.ts': 50000, 'c.test.ts': 40000 });
  const p = buildPlan(inv, h);
  assert.equal(p.algorithm, 'lpt');
  assert.equal(p.shard_count, 3);
  assert.deepEqual(all(p), [...inv].sort());
  assert.deepEqual(p, buildPlan([...inv].reverse(), h));
});
test('short suite gets a single shard, with or without history', () => {
  assert.equal(buildPlan(inv, hist({ 'a.test.ts': 500 })).shard_count, 1);
  assert.equal(buildPlan(inv, null).shard_count, 1);
});
test('invalid history falls back', () => {
  for (const h of [{}, { schema_version: '9' }, hist({ 'gone.test.ts': 5 }), hist({ 'a.test.ts': -1 })])
    assert.equal(buildPlan(inv, h).algorithm, 'round-robin');
});
test('duplicate inventory or empty inventory fails closed', () => {
  assert.throws(() => buildPlan(['a', 'a'], null));
  assert.throws(() => buildPlan([], null));
});

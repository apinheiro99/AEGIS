import { test } from 'node:test';
import assert from 'node:assert/strict';
import { childYaml } from '../ci/child-pipeline.mjs';

test('child pipeline has one parallel test job sized by the plan', () => {
  const y = childYaml(8, false);
  assert.match(y, /parallel: 8/);
  assert.match(y, /"test-history":/);
});
test('reused validation runs no test and still republishes history', () => {
  const y = childYaml(8, true);
  assert.doesNotMatch(y, /"Tests":/);
  assert.match(y, /"test-history":/);
});

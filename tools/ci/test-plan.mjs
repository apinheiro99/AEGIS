// Adapted from apinheiro99/gitlab-mcp scripts/ci-test-plan.ts: splits the suite (by file) across shards.
const TARGET_MS = 90_000;
const MAX_SHARDS = 16;
const byPath = (a, b) => (a < b ? -1 : a > b ? 1 : 0);

function estimates(inventory, history) {
  if (history?.schema_version !== '1.0' || history.runner_class !== 'scope' || !Array.isArray(history.tests)) return new Map();
  return new Map(history.tests
    .filter((t) => inventory.includes(t?.path) && Number.isFinite(t.duration_ms) && t.duration_ms > 0)
    .map((t) => [t.path, t.duration_ms]));
}

export function buildPlan(files, history, { shards: forced } = {}) {
  const inventory = [...files].sort(byPath);
  if (!inventory.length || new Set(inventory).size !== inventory.length) throw new Error('empty or duplicated test inventory');
  const known = estimates(inventory, history);
  const used = known.size > 0;
  const sorted = [...known.values()].sort((a, b) => a - b);
  const median = used ? sorted[Math.floor(sorted.length / 2)] : 0;
  const est = (p) => known.get(p) ?? median;
  const total = inventory.reduce((s, p) => s + est(p), 0);
  const longest = Math.max(...inventory.map(est));
  // Without history there is no evidence that more than one shard is justified.
  let n = forced ?? (used ? Math.ceil(total / TARGET_MS) : 1);
  if (!forced && used && longest > total * 0.6) n = Math.min(n, Math.ceil((total - longest) / TARGET_MS) + 1);
  n = Math.max(1, Math.min(n, inventory.length, MAX_SHARDS));
  const shards = Array.from({ length: n }, (_, i) => ({ index: i + 1, estimated_ms: 0, tests: [] }));
  const ordered = used ? [...inventory].sort((a, b) => est(b) - est(a) || byPath(a, b)) : inventory;
  ordered.forEach((path, i) => {
    const s = used ? shards.reduce((best, c) => (c.estimated_ms < best.estimated_ms ? c : best)) : shards[i % n];
    s.tests.push(path);
    s.estimated_ms += est(path);
  });
  assertCoverage(inventory, shards);
  return { schema_version: '1.0', algorithm: used ? 'lpt' : 'round-robin', history_used: used, shard_count: n, target_ms: TARGET_MS, inventory, shards };
}

export function assertCoverage(inventory, shards) {
  const union = shards.flatMap((s) => s.tests);
  if (union.length !== inventory.length || new Set(union).size !== inventory.length || inventory.some((p) => !union.includes(p))) {
    throw new Error('shard coverage invariant failed');
  }
}

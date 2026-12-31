import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type Database from 'better-sqlite3';
import { openMetricsDb } from '../src/metrics/db.js';
import { MetricsService } from '../src/metrics/service.js';

describe('metrics retention', () => {
  let dir: string;
  let db: Database.Database;
  let service: MetricsService;
  beforeEach(async () => {
    dir = await mkdtemp(path.join(tmpdir(), 'aegis-metrics-retention-'));
    db = openMetricsDb(path.join(dir, 'metrics.db'));
    service = new MetricsService(db);
  });
  afterEach(async () => {
    db.close();
    await rm(dir, { recursive: true, force: true });
  });

  it('removes only samples strictly older than the configured cutoff', () => {
    const now = 10 * 24 * 60 * 60 * 1000;
    const cutoff = now - 2 * 24 * 60 * 60 * 1000;
    service.recordBatch([
      { metric: 'cpu_percent', key: 'total', value: 1 },
    ], cutoff - 1);
    service.recordBatch([
      { metric: 'cpu_percent', key: 'total', value: 2 },
    ], cutoff);
    service.recordBatch([
      { metric: 'cpu_percent', key: 'total', value: 3 },
    ], cutoff + 1);

    service.prune(2, now);

    expect(service.query('cpu_percent', cutoff).flatMap(({ points }) => points.map(({ value }) => value))).toEqual([2, 3]);
  });
});

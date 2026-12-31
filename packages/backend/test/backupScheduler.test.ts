import { mkdtemp, readdir, rm, utimes, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { pruneBackupArchives } from '../src/system/backupScheduler.js';
import { scheduleFireKey, scheduleMatches } from '../src/settings/scheduleMatch.js';

describe('daily configuration backup retention', () => {
  let dir: string;

  beforeEach(async () => {
    dir = await mkdtemp(path.join(tmpdir(), 'aegis-backup-retention-'));
  });

  afterEach(async () => rm(dir, { recursive: true, force: true }));

  it('matches the configured daily hour once per local date', () => {
    const schedule = { enabled: true, frequency: 'daily' as const, dayOfWeek: 0, dayOfMonth: 1, hour: 3, cronExpression: '' };
    const before = new Date(2026, 11, 29, 2, 59);
    const during = new Date(2026, 11, 29, 3, 15);
    const nextDate = new Date(2026, 11, 30, 3, 1);

    expect(scheduleMatches(schedule, before)).toBe(false);
    expect(scheduleMatches(schedule, during)).toBe(true);
    expect(scheduleFireKey(schedule, during)).not.toBe(scheduleFireKey(schedule, nextDate));
  });

  it('removes only owned archives older than the retention age and their metadata', async () => {
    const now = new Date(2026, 11, 29, 12).getTime();
    const expired = 'nonraid-config-backup-expired.nrb';
    const boundary = 'nonraid-config-backup-boundary.nrb';
    const recent = 'nonraid-config-backup-recent.tar.gz';
    const unrelated = 'customer-export.nrb';
    for (const name of [expired, boundary, recent, unrelated]) {
      await writeFile(path.join(dir, name), name);
      await writeFile(path.join(dir, name.replace(/\.(nrb|tar\.gz)$/, '.meta.json')), '{}');
    }
    await utimes(path.join(dir, expired), (now - 8 * 24 * 60 * 60 * 1000) / 1000, (now - 8 * 24 * 60 * 60 * 1000) / 1000);
    await utimes(path.join(dir, boundary), (now - 7 * 24 * 60 * 60 * 1000) / 1000, (now - 7 * 24 * 60 * 60 * 1000) / 1000);
    await utimes(path.join(dir, recent), (now - 2 * 24 * 60 * 60 * 1000) / 1000, (now - 2 * 24 * 60 * 60 * 1000) / 1000);

    await pruneBackupArchives(dir, 7, now);

    const remaining = await readdir(dir);
    expect(remaining).not.toContain(expired);
    expect(remaining).not.toContain(expired.replace(/\.(nrb|tar\.gz)$/, '.meta.json'));
    expect(remaining).toContain(boundary);
    expect(remaining).toContain(boundary.replace(/\.(nrb|tar\.gz)$/, '.meta.json'));
    expect(remaining).toContain(recent);
    expect(remaining).toContain(unrelated);
    expect(remaining).toContain(unrelated.replace(/\.(nrb|tar\.gz)$/, '.meta.json'));
  });

  it('rejects an invalid retention period without deleting archives', async () => {
    const archive = 'nonraid-config-backup-kept.nrb';
    await writeFile(path.join(dir, archive), 'data');

    await expect(pruneBackupArchives(dir, 0, Date.now())).rejects.toThrow(/positive integer/);
    await expect(readdir(dir)).resolves.toContain(archive);
  });
});

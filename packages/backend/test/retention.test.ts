import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { SettingsStore } from '../src/settings/store.js';
import { RetentionService } from '../src/system/retention.js';

describe('retention coordinator', () => {
  let dir: string;
  let settings: SettingsStore;
  let metrics: { prune: ReturnType<typeof vi.fn> };
  let activity: { prune: ReturnType<typeof vi.fn> };
  let journal: { apply: ReturnType<typeof vi.fn> };
  let service: RetentionService;
  beforeEach(async () => {
    dir = await mkdtemp(path.join(tmpdir(), 'aegis-retention-'));
    settings = new SettingsStore(path.join(dir, 'settings.json'));
    metrics = { prune: vi.fn() };
    activity = { prune: vi.fn().mockResolvedValue(undefined) };
    journal = { apply: vi.fn().mockResolvedValue(undefined) };
    service = new RetentionService(settings, metrics as never, activity as never, journal as never, true, 60_000);
  });
  afterEach(async () => {
    service.stop();
    await rm(dir, { recursive: true, force: true });
  });

  it('applies current policy and prunes both application stores after startup and settings updates', async () => {
    service.start();
    await vi.waitFor(() => expect(journal.apply).toHaveBeenCalledTimes(1));
    expect(metrics.prune).toHaveBeenLastCalledWith(30);
    expect(activity.prune).toHaveBeenLastCalledWith(30);

    await settings.update({ retention: { metricsDays: 8, activityDays: 9, systemLogDays: 10 } });
    await service.apply();
    expect(journal.apply).toHaveBeenLastCalledWith(expect.objectContaining({ systemLogDays: 10 }));
    expect(metrics.prune).toHaveBeenLastCalledWith(8);
    expect(activity.prune).toHaveBeenLastCalledWith(9);
  });

  it('continues an application-store sweep when journald is not managed in development', async () => {
    service = new RetentionService(settings, metrics as never, activity as never, journal as never, false, 60_000);
    await service.apply();
    expect(journal.apply).not.toHaveBeenCalled();
    expect(metrics.prune).toHaveBeenCalledOnce();
    expect(activity.prune).toHaveBeenCalledOnce();
  });

  it('does not restart journald when only metrics or activity retention changes', async () => {
    await service.apply();
    await settings.update({ retention: { metricsDays: 20, activityDays: 18 } });
    await service.apply();
    expect(journal.apply).toHaveBeenCalledOnce();
    expect(metrics.prune).toHaveBeenLastCalledWith(20);
    expect(activity.prune).toHaveBeenLastCalledWith(18);
  });

  it('queues a settings change behind an active sweep and applies the newest values immediately', async () => {
    let finishFirstSweep!: () => void;
    activity.prune.mockImplementationOnce(() => new Promise<void>((resolve) => { finishFirstSweep = resolve; }));
    const first = service.sweep();
    await vi.waitFor(() => expect(activity.prune).toHaveBeenCalledOnce());
    await settings.update({ retention: { activityDays: 7 } });
    const second = service.apply();
    await vi.waitFor(() => expect(journal.apply).toHaveBeenCalledOnce());

    finishFirstSweep();
    await Promise.all([first, second]);

    expect(activity.prune).toHaveBeenNthCalledWith(1, 30);
    expect(activity.prune).toHaveBeenNthCalledWith(2, 7);
  });
});

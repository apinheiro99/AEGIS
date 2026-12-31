import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { SettingsStore } from '../src/settings/store.js';
import type { AppSettingsUpdate } from '../src/settings/types.js';

const OBSOLETE = ['cache', 'cloudflared', 'tailscale', 'lxcStorage', 'remoteBackup', 'containerWebUiUrls', 'appLinkHost', 'encryption', 'apprise'];
const legacy = {
  timeFormat: '12h',
  cache: { enabled: true },
  cloudflared: { publicUrl: 'https://share.example.com', token: 'x' },
  tailscale: { authKey: 'x' },
  lxcStorage: '/mnt/x',
  remoteBackup: { jobs: [] },
  containerWebUiUrls: { a: 'b' },
  appLinkHost: 'host',
  diskLabels: { DISK_1: 'movies' },
  trustProxy: true,
  trustProxyAddress: '192.0.2.10',
  notifications: { apprise: { url: 'x' }, eventTypes: { tempAlertCpu: { webui: false, apprise: true } } },
  backupSchedule: { enabled: true, hour: 5, encryption: { password: 'x' } },
};

describe('SettingsStore legacy keys', () => {
  let dir: string;
  let file: string;
  beforeEach(async () => {
    dir = await mkdtemp(path.join(tmpdir(), 'settings-'));
    file = path.join(dir, 'settings.json');
    await writeFile(file, JSON.stringify(legacy));
  });
  afterEach(() => rm(dir, { recursive: true, force: true }));

  const expectClean = (value: unknown) => {
    for (const key of OBSOLETE) expect(JSON.stringify(value)).not.toContain(`"${key}"`);
  };

  it('drops removed keys on load and save, keeping supported settings', async () => {
    const store = new SettingsStore(file);
    const loaded = await store.get();
    expectClean(loaded);
    expect(JSON.stringify(loaded)).not.toContain('shareLinks');

    await store.update({ timeFormat: '24h' });
    const saved = JSON.parse(await readFile(file, 'utf8'));
    expectClean(saved);
    expect(saved).toMatchObject({
      timeFormat: '24h',
      trustProxy: true,
      trustProxyAddress: '192.0.2.10',
      diskLabels: { DISK_1: 'movies' },
      backupSchedule: { enabled: true, hour: 5, frequency: 'daily', retentionDays: 7 },
      notifications: { eventTypes: { tempAlertCpu: { webui: false } } },
    });
  });

  it('does not let a patch bring removed keys back', async () => {
    const store = new SettingsStore(file);
    expectClean(await store.update(legacy as unknown as AppSettingsUpdate));
    expectClean(JSON.parse(await readFile(file, 'utf8')));
  });

  it('provides and persists independent retention defaults and partial updates', async () => {
    const store = new SettingsStore(file);
    expect((await store.get()).retention).toMatchObject({
      metricsDays: 30,
      activityDays: 30,
      systemLogDays: 5,
      systemLogMaxUseBytes: null,
    });

    await store.update({ retention: { systemLogDays: 12, systemLogMaxUseBytes: 1_073_741_824 } });
    const reopened = new SettingsStore(file);
    expect((await reopened.get()).retention).toEqual({
      metricsDays: 30,
      activityDays: 30,
      systemLogDays: 12,
      systemLogMaxUseBytes: 1_073_741_824,
    });
  });
});

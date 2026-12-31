import { mkdtemp, rm } from 'node:fs/promises';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import path from 'node:path';
import express from 'express';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { settingsRouter } from '../src/routes/settings.js';
import { SettingsStore } from '../src/settings/store.js';

describe('settings retention API', () => {
  let dir: string;
  let store: SettingsStore;
  let server: Server;
  let base: string;
  let apply: ReturnType<typeof vi.fn>;

  beforeEach(async () => {
    dir = await mkdtemp(path.join(tmpdir(), 'aegis-settings-route-'));
    store = new SettingsStore(path.join(dir, 'settings.json'));
    apply = vi.fn().mockResolvedValue(undefined);
    const app = express();
    app.use(express.json());
    const unused = {} as never;
    app.use(settingsRouter(store, unused, unused, unused, app, { apply } as never));
    server = app.listen(0, '127.0.0.1');
    await new Promise((resolve) => server.once('listening', resolve));
    base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  });

  afterEach(async () => {
    await new Promise<void>((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
    await rm(dir, { recursive: true, force: true });
  });

  it('persists a valid partial retention update and applies it', async () => {
    const response = await fetch(`${base}/settings`, {
      method: 'PUT',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ retention: { systemLogDays: 11, systemLogMaxUseBytes: 1_073_741_824 } }),
    });

    expect(response.status).toBe(200);
    expect((await response.json()).retention).toMatchObject({ systemLogDays: 11, systemLogMaxUseBytes: 1_073_741_824 });
    expect(apply).toHaveBeenCalledOnce();
  });

  it('rejects invalid values without persisting or applying them', async () => {
    const response = await fetch(`${base}/settings`, {
      method: 'PUT',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ retention: { activityDays: 0 } }),
    });

    expect(response.status).toBe(502);
    expect((await store.get()).retention.activityDays).toBe(30);
    expect(apply).not.toHaveBeenCalled();
  });

  it('reports an apply failure instead of returning a false success', async () => {
    apply.mockRejectedValueOnce(new Error('journalctl failed'));
    const response = await fetch(`${base}/settings`, {
      method: 'PUT',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ retention: { systemLogDays: 8 } }),
    });

    expect(response.status).toBe(502);
    expect(await response.json()).toEqual({ error: 'journalctl failed' });
    expect((await store.get()).retention.systemLogDays).toBe(8);
  });
});

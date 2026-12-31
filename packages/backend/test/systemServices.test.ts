import { EventEmitter } from 'node:events';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import express from 'express';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

const { runSudoMaybe, spawnMaybeSudo } = vi.hoisted(() => ({ runSudoMaybe: vi.fn(), spawnMaybeSudo: vi.fn() }));

vi.mock('../src/system/procUtil.js', () => ({
  runSudoMaybe,
  spawnMaybeSudo,
}));

import { reloadSmbdConfig, SERVICE_DEFS } from '../src/system/services.js';
import { servicesRouter } from '../src/routes/services.js';
import type { ActivityStore } from '../src/activity/index.js';

beforeEach(() => {
  runSudoMaybe.mockReset();
  spawnMaybeSudo.mockReset();
});

describe('managed system services', () => {
  it('keeps only the application-managed SMB and NFS services', () => {
    expect(SERVICE_DEFS.map(({ id }) => id)).toEqual(['smb', 'nfs']);
  });

  it('does not start services when smbd reload succeeds', async () => {
    runSudoMaybe.mockResolvedValueOnce({ stdout: '', stderr: '' });

    await reloadSmbdConfig();

    expect(runSudoMaybe).toHaveBeenCalledExactlyOnceWith('smbcontrol', ['smbd', 'reload-config']);
  });

  it('starts the managed SMB service and retries when smbd is unavailable', async () => {
    runSudoMaybe
      .mockRejectedValueOnce(new Error('smbcontrol: smbd not running'))
      .mockResolvedValueOnce({ stdout: '', stderr: '' })
      .mockResolvedValueOnce({ stdout: '', stderr: '' });

    await reloadSmbdConfig();

    expect(runSudoMaybe.mock.calls).toEqual([
      ['smbcontrol', ['smbd', 'reload-config']],
      ['systemctl', ['start', 'smbd.service', 'nmbd.service']],
      ['smbcontrol', ['smbd', 'reload-config']],
    ]);
  });

  it('preserves reload, service-start and retry errors when recovery fails', async () => {
    runSudoMaybe
      .mockRejectedValueOnce(new Error('smbcontrol reload failed'))
      .mockResolvedValueOnce({ stdout: '', stderr: '' })
      .mockRejectedValueOnce(new Error('smbcontrol retry failed'));

    await expect(reloadSmbdConfig()).rejects.toThrow(
      'reload: smbcontrol reload failed; retry: smbcontrol retry failed',
    );
  });

  it('preserves the reload and systemd start errors when start fails', async () => {
    runSudoMaybe
      .mockRejectedValueOnce(new Error('smbcontrol reload failed'))
      .mockRejectedValueOnce(new Error('systemd start failed'));

    await expect(reloadSmbdConfig()).rejects.toThrow(
      'reload: smbcontrol reload failed; systemd start: systemd start failed',
    );
  });

  describe('service API', () => {
    let server: Server;
    let base: string;

    beforeAll(async () => {
      const app = express();
      app.use(express.json());
      const activity = { log: vi.fn().mockResolvedValue(undefined) } as unknown as ActivityStore;
      app.use(servicesRouter(activity));
      server = app.listen(0, '127.0.0.1');
      await new Promise((resolve) => server.once('listening', resolve));
      base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    });

    afterAll(async () => {
      await new Promise<void>((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
    });

    it('lists only the managed SMB and NFS services', async () => {
      spawnMaybeSudo.mockImplementation(() => {
        const child = new EventEmitter() as EventEmitter & { stdout: EventEmitter };
        child.stdout = new EventEmitter();
        queueMicrotask(() => {
          child.stdout.emit('data', Buffer.from('active\nactive\n'));
          child.emit('close', 0);
        });
        return child;
      });

      const response = await fetch(`${base}/services`);

      expect(response.status).toBe(200);
      expect((await response.json()).map(({ id }: { id: string }) => id)).toEqual(['smb', 'nfs']);
    });

    it('rejects AEGIS as a managed service without invoking systemctl', async () => {
      for (const action of ['start', 'stop', 'restart']) {
        const response = await fetch(`${base}/services/webui/${action}`, { method: 'POST' });
        expect(response.status).toBe(404);
      }

      expect(runSudoMaybe).not.toHaveBeenCalled();
      expect(spawnMaybeSudo).not.toHaveBeenCalled();
    });

    it('restarts the requested managed service through its existing systemd adapter', async () => {
      runSudoMaybe.mockResolvedValue({ stdout: '', stderr: '' });

      const response = await fetch(`${base}/services/nfs/restart`, { method: 'POST' });

      expect(response.status).toBe(200);
      expect(runSudoMaybe.mock.calls).toEqual([
        ['systemctl', ['stop', 'nfs-server']],
        ['systemctl', ['start', 'nfs-server']],
      ]);
    });

    it('starts and stops SMB through its existing systemd adapter', async () => {
      runSudoMaybe.mockResolvedValue({ stdout: '', stderr: '' });

      const startResponse = await fetch(`${base}/services/smb/start`, { method: 'POST' });
      const stopResponse = await fetch(`${base}/services/smb/stop`, { method: 'POST' });

      expect(startResponse.status).toBe(200);
      expect(stopResponse.status).toBe(200);
      expect(runSudoMaybe.mock.calls).toEqual([
        ['systemctl', ['start', 'smbd.service', 'nmbd.service']],
        ['systemctl', ['stop', 'smbd.service', 'nmbd.service']],
      ]);
    });
  });
});

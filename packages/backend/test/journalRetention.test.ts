import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { JournalRetentionService } from '../src/system/journalRetention.js';

describe('systemd journal retention', () => {
  let dir: string;
  let dropIn: string;
  let run: ReturnType<typeof vi.fn>;
  let service: JournalRetentionService;
  beforeEach(async () => {
    dir = await mkdtemp(path.join(tmpdir(), 'aegis-journald-retention-'));
    dropIn = path.join(dir, 'journald.conf.d', '60-aegis-retention.conf');
    run = vi.fn().mockResolvedValue({ stdout: '', stderr: '' });
    service = new JournalRetentionService(dropIn, run);
  });
  afterEach(() => rm(dir, { recursive: true, force: true }));

  it('writes one AEGIS drop-in and immediately rotates/vacuums to the configured limits', async () => {
    await service.apply({ systemLogDays: 5, systemLogMaxUseBytes: 1_073_741_824 });

    expect(await readFile(dropIn, 'utf8')).toBe(
      '# Managed by AEGIS. Edit through Settings > System Logs.\n[Journal]\nMaxRetentionSec=5d\nSystemMaxUse=1073741824\nRuntimeMaxUse=1073741824\n',
    );
    expect(run.mock.calls).toEqual([
      ['systemctl', ['restart', 'systemd-journald.service']],
      ['journalctl', ['--rotate', '--vacuum-time=5d', '--vacuum-size=1073741824']],
    ]);
  });

  it('leaves systemd size policy unchanged when the maximum is null', async () => {
    await service.apply({ systemLogDays: 5, systemLogMaxUseBytes: null });

    expect(await readFile(dropIn, 'utf8')).not.toContain('SystemMaxUse=');
    expect(run).toHaveBeenLastCalledWith('journalctl', ['--rotate', '--vacuum-time=5d']);
  });

  it('serializes concurrent settings updates so the newest journal policy wins', async () => {
    await Promise.all([
      service.apply({ systemLogDays: 4, systemLogMaxUseBytes: null }),
      service.apply({ systemLogDays: 9, systemLogMaxUseBytes: 2_147_483_648 }),
    ]);

    expect(await readFile(dropIn, 'utf8')).toContain('MaxRetentionSec=9d');
    expect(await readFile(dropIn, 'utf8')).toContain('SystemMaxUse=2147483648');
    expect(await readFile(dropIn, 'utf8')).toContain('RuntimeMaxUse=2147483648');
  });

  it('surfaces command failure and rejects invalid limits before host commands', async () => {
    run.mockRejectedValueOnce(new Error('journald restart failed'));
    await expect(service.apply({ systemLogDays: 5, systemLogMaxUseBytes: null })).rejects.toThrow('journald restart failed');
    await expect(service.apply({ systemLogDays: 0, systemLogMaxUseBytes: null })).rejects.toThrow('positive integer');
    expect(run).toHaveBeenCalledTimes(1);
  });
});

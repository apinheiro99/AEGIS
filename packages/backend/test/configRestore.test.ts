import { createHash } from 'node:crypto';
import { execFile } from 'node:child_process';
import { mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { NmdClient } from '../src/nmd/client.js';
import { getRestoreArrayState, recoverInterruptedConfigRestore, restoreArchiveMembers } from '../src/system/configRestore.js';

const execFileAsync = promisify(execFile);

describe('configuration restore transaction', () => {
  let dir: string;
  let rootDir: string;
  let stateDir: string;

  beforeEach(async () => {
    dir = await mkdtemp(path.join(tmpdir(), 'aegis-config-restore-'));
    rootDir = path.join(dir, 'root');
    stateDir = path.join(dir, 'state');
    await mkdir(rootDir, { recursive: true });
  });

  afterEach(async () => rm(dir, { recursive: true, force: true }));

  async function makeArchive(entries: Record<string, string>): Promise<string> {
    const source = path.join(dir, `source-${Math.random().toString(16).slice(2)}`);
    await mkdir(source, { recursive: true });
    for (const [member, content] of Object.entries(entries)) {
      const file = path.join(source, member);
      await mkdir(path.dirname(file), { recursive: true });
      await writeFile(file, content);
    }
    const archive = `${source}.tar.gz`;
    await execFileAsync('tar', ['-czf', archive, '-C', source, ...Object.keys(entries)]);
    return archive;
  }

  it('fails closed when the current array status cannot be read', async () => {
    const nmd = {
      getStatus: async () => {
        throw new Error('NMD unavailable');
      },
    } as unknown as NmdClient;

    await expect(getRestoreArrayState(nmd)).rejects.toMatchObject({ status: 503 });
  });

  it('derives blank and stopped state from the same live status snapshot', async () => {
    let reads = 0;
    const nmd = {
      getStatus: async () => {
        reads++;
        return { array: { state: 'STARTED' }, disks: [] };
      },
    } as unknown as NmdClient;

    await expect(getRestoreArrayState(nmd)).resolves.toEqual({ arrayIsBlank: true, arrayStopped: false });
    expect(reads).toBe(1);
  });

  it('keeps a stopped array with assigned disks nonblank', async () => {
    const nmd = {
      getStatus: async () => ({ array: { state: 'STOPPED' }, disks: [{ disk_id: 'disk-1' }] }),
    } as unknown as NmdClient;

    await expect(getRestoreArrayState(nmd)).resolves.toEqual({ arrayIsBlank: false, arrayStopped: true });
  });

  it('stages and commits selected regular files under the test root', async () => {
    const archive = await makeArchive({ 'etc/aegis/settings.json': '{"restored":true}' });

    await restoreArchiveMembers(archive, ['etc/aegis/settings.json'], { rootDir, stateDir });

    await expect(readFile(path.join(rootDir, 'etc/aegis/settings.json'), 'utf8')).resolves.toBe('{"restored":true}');
  });

  it('rejects traversal members before changing live files', async () => {
    const outside = path.join(dir, 'outside.txt');
    const archive = await makeArchive({ 'etc/aegis/settings.json': 'new' });
    await writeFile(path.join(rootDir, 'etc-aegis-placeholder'), 'old');

    await expect(restoreArchiveMembers(archive, ['../outside.txt'], { rootDir, stateDir })).rejects.toThrow(/unsafe archive member/i);

    await expect(readFile(outside, 'utf8')).rejects.toThrow();
    await expect(readFile(path.join(rootDir, 'etc-aegis-placeholder'), 'utf8')).resolves.toBe('old');
  });

  it('rejects a staged symlink used as a parent before changing live files', async () => {
    const source = path.join(dir, 'symlink-source');
    await mkdir(path.join(source, 'etc'), { recursive: true });
    await mkdir(path.join(source, 'payload'));
    await writeFile(path.join(source, 'payload', 'escape.txt'), 'must-not-write');
    await execFileAsync('ln', ['-s', '../payload', path.join(source, 'etc', 'linked')]);
    const archive = path.join(dir, 'symlink.tar.gz');
    await execFileAsync('tar', ['-czf', archive, '-C', source, 'etc/linked', 'etc/linked/escape.txt']);
    const liveEscape = path.join(rootDir, 'etc', 'payload', 'escape.txt');
    await mkdir(path.dirname(liveEscape), { recursive: true });
    await writeFile(liveEscape, 'old-live-data');

    await expect(restoreArchiveMembers(archive, ['etc/linked', 'etc/linked/escape.txt'], { rootDir, stateDir })).rejects.toThrow(/symbolic link/i);

    await expect(readFile(liveEscape, 'utf8')).resolves.toBe('old-live-data');
    await expect(readFile(path.join(rootDir, 'etc', 'linked', 'escape.txt'), 'utf8')).rejects.toThrow();
  });

  it('rolls back a persisted interrupted commit idempotently at startup', async () => {
    const target = path.join(rootDir, 'etc', 'aegis', 'settings.json');
    await mkdir(path.dirname(target), { recursive: true });
    await writeFile(target, 'new-value');
    await mkdir(path.join(stateDir, 'undo-transaction-1'), { recursive: true });
    await writeFile(path.join(stateDir, 'undo-transaction-1', '0'), 'old-value');
    const hash = (value: string) => createHash('sha256').update(value).digest('hex');
    await writeFile(
      path.join(stateDir, 'restore-journal.json'),
      JSON.stringify({
        version: 1,
        transactionId: 'transaction-1',
        undoDirectory: 'undo-transaction-1',
        createdDirectories: [],
        entries: [
          {
            target,
            old: { kind: 'file', sha256: hash('old-value'), mode: 0o600, uid: process.getuid?.() ?? 0, gid: process.getgid?.() ?? 0 },
            backupFile: '0',
            next: { kind: 'file', sha256: hash('new-value'), mode: 0o644, uid: process.getuid?.() ?? 0, gid: process.getgid?.() ?? 0 },
          },
        ],
      }),
      { mode: 0o600 },
    );

    await recoverInterruptedConfigRestore({ rootDir, stateDir });
    await recoverInterruptedConfigRestore({ rootDir, stateDir });

    await expect(readFile(target, 'utf8')).resolves.toBe('old-value');
  });
});

import { chmod, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { config } from '../src/config.js';
import { RealShareApplier } from '../src/shares/applier/realApplier.js';

describe('unmounting an NFS-exported share', () => {
  let temp: string | undefined;
  afterEach(async () => {
    vi.unstubAllEnvs();
    if (temp) await rm(temp, { recursive: true, force: true });
  });

  it('unexports every client of that share, in the client:path form exportfs accepts', async () => {
    temp = await mkdtemp(path.join(os.tmpdir(), 'aegis-unexport-'));
    const log = path.join(temp, 'calls');
    const share = `${config.shareMountRoot}/media`;
    const stubs = {
      mountpoint: 'exit 0',
      smbcontrol: 'exit 0',
      umount: `echo "umount $*" >> ${log}`,
      // -s lists the current exports; -u rejects a bare path, like the real exportfs.
      exportfs: `case "$1" in
-s) printf '%s\\n' '${share}  127.0.0.1(rw,sync)' '${share}  *(ro,sync)' '${share}-other  *(rw,sync)' ;;
-u) case "$2" in /*) exit 1 ;; esac; echo "unexport $2" >> ${log} ;;
esac`,
    };
    for (const [name, body] of Object.entries(stubs)) {
      await writeFile(path.join(temp, name), `#!/bin/sh\n${body}\n`);
      await chmod(path.join(temp, name), 0o755);
    }
    vi.stubEnv('PATH', `${temp}:${process.env.PATH}`);

    await new RealShareApplier().unmountShare('media');

    expect((await readFile(log, 'utf8')).trim().split('\n')).toEqual([
      `unexport 127.0.0.1:${share}`,
      `unexport *:${share}`,
      `umount ${share}`,
    ]);
  });

  it('propagates failure to inspect active exports', async () => {
    temp = await mkdtemp(path.join(os.tmpdir(), 'aegis-unexport-'));
    const stubs = {
      mountpoint: 'exit 0',
      smbcontrol: 'exit 0',
      umount: 'exit 0',
      exportfs: 'echo "exportfs listing failed" >&2; exit 1',
    };
    for (const [name, body] of Object.entries(stubs)) {
      await writeFile(path.join(temp, name), `#!/bin/sh\n${body}\n`);
      await chmod(path.join(temp, name), 0o755);
    }
    vi.stubEnv('PATH', `${temp}:${process.env.PATH}`);

    await expect(new RealShareApplier().unmountShare('media')).rejects.toThrow('exportfs listing failed');
  });

  it('propagates failure to remove an active export', async () => {
    temp = await mkdtemp(path.join(os.tmpdir(), 'aegis-unexport-'));
    const share = `${config.shareMountRoot}/media`;
    const stubs = {
      mountpoint: 'exit 0',
      smbcontrol: 'exit 0',
      umount: 'exit 0',
      exportfs: `case "$1" in
-s) printf '%s\\n' '${share}  127.0.0.1(rw,sync)' ;;
-u) echo "exportfs unexport failed" >&2; exit 1 ;;
esac`,
    };
    for (const [name, body] of Object.entries(stubs)) {
      await writeFile(path.join(temp, name), `#!/bin/sh\n${body}\n`);
      await chmod(path.join(temp, name), 0o755);
    }
    vi.stubEnv('PATH', `${temp}:${process.env.PATH}`);

    await expect(new RealShareApplier().unmountShare('media')).rejects.toThrow('exportfs unexport failed');
  });

  it('rejects a malformed matching export record before issuing an unexport', async () => {
    temp = await mkdtemp(path.join(os.tmpdir(), 'aegis-unexport-'));
    const log = path.join(temp, 'calls');
    const share = `${config.shareMountRoot}/media`;
    const stubs = {
      mountpoint: 'exit 0',
      smbcontrol: 'exit 0',
      umount: 'exit 0',
      exportfs: `case "$1" in
-s) printf '%s\\n' '${share}  127.0.0.1' ;;
-u) echo "$2" >> ${log} ;;
esac`,
    };
    for (const [name, body] of Object.entries(stubs)) {
      await writeFile(path.join(temp, name), `#!/bin/sh\n${body}\n`);
      await chmod(path.join(temp, name), 0o755);
    }
    vi.stubEnv('PATH', `${temp}:${process.env.PATH}`);

    await expect(new RealShareApplier().unmountShare('media')).rejects.toThrow(/malformed.*export/i);
    await expect(readFile(log, 'utf8')).rejects.toThrow();
  });

  // knfsd keeps the mount referenced for some seconds after the unexport (seen on staging).
  it('retries while the target is still busy, and not on any other umount error', async () => {
    temp = await mkdtemp(path.join(os.tmpdir(), 'aegis-umount-'));
    const log = path.join(temp, 'calls');
    const stubs = {
      mountpoint: 'exit 0',
      smbcontrol: 'exit 0',
      exportfs: 'exit 0',
      umount: `echo x >> ${log}
[ -z "$UMOUNT_ERROR" ] || { echo "$UMOUNT_ERROR" >&2; exit 32; }
[ $(wc -l < ${log}) -ge 3 ] || { echo "umount: $1: target is busy." >&2; exit 32; }`,
    };
    for (const [name, body] of Object.entries(stubs)) {
      await writeFile(path.join(temp, name), `#!/bin/sh\n${body}\n`);
      await chmod(path.join(temp, name), 0o755);
    }
    vi.stubEnv('PATH', `${temp}:${process.env.PATH}`);
    const attempts = async () => (await readFile(log, 'utf8')).trim().split('\n').length;

    await expect(new RealShareApplier().unmountShare('media')).resolves.toMatchObject({ ok: true });
    expect(await attempts()).toBe(3);

    await rm(log);
    vi.stubEnv('UMOUNT_ERROR', 'umount: permission denied');
    await expect(new RealShareApplier().unmountShare('media')).rejects.toThrow('permission denied');
    expect(await attempts()).toBe(1);
  }, 15_000);
});

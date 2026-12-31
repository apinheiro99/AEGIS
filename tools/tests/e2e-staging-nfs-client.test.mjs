import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtemp, mkdir, readFile, rm, writeFile, chmod } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';

test('staging NFS helper bounds a stalled mount and attempts cleanup', async () => {
  const temp = await mkdtemp(path.join(os.tmpdir(), 'aegis-nfs-timeout-test-'));
  const bin = path.join(temp, 'bin');
  const log = path.join(temp, 'commands.log');
  await mkdir(bin);
  const mount = path.join(bin, 'mount');
  const mountpoint = path.join(bin, 'mountpoint');
  const umount = path.join(bin, 'umount');
  await writeFile(mount, '#!/bin/sh\nsleep 30\n');
  await writeFile(mountpoint, '#!/bin/sh\necho mountpoint >> "$E2E_STUB_LOG"\nexit 0\n');
  await writeFile(umount, '#!/bin/sh\necho umount >> "$E2E_STUB_LOG"\n');
  await Promise.all([mount, mountpoint, umount].map((file) => chmod(file, 0o755)));

  try {
    const started = Date.now();
    const result = spawnSync('bash', ['tools/ci/e2e-staging-nfs-client.sh', 'aegis-e2e-timeout', '/mnt/user'], {
      cwd: path.resolve(import.meta.dirname, '../..'),
      env: {
        ...process.env,
        PATH: `${bin}:${process.env.PATH}`,
        E2E_STUB_LOG: log,
        AEGIS_E2E_NFS_MOUNT_TIMEOUT: '1s',
      },
      encoding: 'utf8',
      timeout: 7_000,
    });
    const elapsed = Date.now() - started;

    assert.equal(result.error, undefined, result.error?.message);
    assert.equal(result.status, 124, 'a stalled NFS mount must fail with timeout status');
    assert.ok(elapsed < 5_000, `stalled mount exceeded bound: ${elapsed}ms`);
    assert.match(await readFile(log, 'utf8'), /mountpoint[\s\S]*umount/);
  } finally {
    await rm(temp, { recursive: true, force: true });
  }
});

for (const [title, stored, effective, expected] of [
  ['accepts rwx entries narrowed to read-write by the mask', 'rwx', 'rw-', 0],
  ['accepts entries stored as read-write', 'rw-', 'rw-', 0],
  ['rejects entries the mask narrows to read-only', 'rwx', 'r--', 1],
]) test(`staging NFS helper ${title}`, async () => {
  const temp = await mkdtemp(path.join(os.tmpdir(), 'aegis-nfs-acl-test-'));
  const stubs = {
    mount: 'exit 0',
    mountpoint: 'exit 1',
    mktemp: 'mkdir "$0.d" && echo "$0.d"',
    rmdir: 'exit 0',
    stat: 'echo 99:100',
    id: 'echo 99',
    getent: 'echo users:x:100:',
    getfacl: `case "$2" in
  /tmp/*.txt|${temp}/*) printf '%s\\n' user::rw- group::rw- other::r-- ;;
  *.txt) printf '%s\\t#effective:${effective}\\n' user:user:${stored} group:users:${stored} ;;
  *) printf '%s\\n' user:user:rwx group:users:rwx default:user:user:rwx default:group:users:rwx ;;
esac`,
  };
  try {
    for (const [name, body] of Object.entries(stubs)) {
      await writeFile(path.join(temp, name), `#!/bin/sh\n${body}\n`);
      await chmod(path.join(temp, name), 0o755);
    }
    const result = spawnSync('bash', ['tools/ci/e2e-staging-nfs-client.sh', 'aegis-e2e-acl', '/mnt/user'], {
      cwd: path.resolve(import.meta.dirname, '../..'),
      env: { ...process.env, PATH: `${temp}:${process.env.PATH}` },
      encoding: 'utf8',
      timeout: 7_000,
    });
    assert.equal(result.status, expected, result.stderr);
  } finally {
    await rm(temp, { recursive: true, force: true });
  }
});

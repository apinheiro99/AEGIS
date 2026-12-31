import { createHash } from 'node:crypto';
import { chmod, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { config } from '../src/config.js';
import { applyDriverUpdate, applyWebuiUpdate } from '../src/update/apply.js';

const sha = 'b'.repeat(40);
const packageBytes = Buffer.from('CI-built AEGIS package fixture');
const hash = createHash('sha256').update(packageBytes).digest('hex');
const manifestBytes = Buffer.from(JSON.stringify({ commit_sha: sha, artifact: `aegis-${sha}.tar.gz`, sha256: hash }));
const asset = (name: string, bytes: Buffer) => ({
  name,
  state: 'uploaded',
  digest: `sha256:${createHash('sha256').update(bytes).digest('hex')}`,
  browser_download_url: `https://github.com/assets/${name}`,
});

describe('manual AEGIS package staging', () => {
  let temporary: string | undefined;
  let previousInstaller: string;

  afterEach(async () => {
    vi.unstubAllGlobals();
    if (previousInstaller) config.updateInstallScriptPath = previousInstaller;
    if (temporary) await rm(temporary, { recursive: true, force: true });
  });

  it('verifies GitHub digests and manifest before asking the app-only installer to prepare', async () => {
    temporary = await mkdtemp(path.join(os.tmpdir(), 'aegis-update-test-'));
    previousInstaller = config.updateInstallScriptPath;
    const invocationFile = path.join(temporary, 'installer-args');
    const installer = path.join(temporary, 'installer.sh');
    await writeFile(installer, `#!/bin/sh\nprintf '%s\\n' "$@" > '${invocationFile}'\n`, { mode: 0o700 });
    config.updateInstallScriptPath = installer;
    const assets = [
      asset(`aegis-${sha}.tar.gz`, packageBytes),
      asset(`aegis-${sha}.tar.gz.sha256`, Buffer.from(`${hash}  aegis-${sha}.tar.gz\n`)),
      asset(`aegis-${sha}.manifest.json`, manifestBytes),
    ];
    vi.stubGlobal('fetch', vi.fn(async (url: string | URL | Request) => {
      if (String(url).endsWith('/releases/latest')) {
        return new Response(JSON.stringify({ tag_name: 'v2026.12.000030', draft: false, prerelease: false, assets }), { status: 200 });
      }
      const found = assets.find((entry) => entry.browser_download_url === String(url));
      return found ? new Response(found.name.endsWith('.manifest.json') ? manifestBytes : found.name.endsWith('.sha256') ? Buffer.from(`${hash}  aegis-${sha}.tar.gz\n`) : packageBytes) : new Response('', { status: 404 });
    }));

    const result = await applyWebuiUpdate();

    expect(result.ok).toBe(true);
    expect((await readFile(invocationFile, 'utf8')).trim().split('\n')).toEqual(['prepare', sha, expect.stringMatching(/^\/tmp\/aegis-update-/), 'v2026.12.000030']);
  });

  it('does not invoke the installer when the downloaded package digest fails', async () => {
    temporary = await mkdtemp(path.join(os.tmpdir(), 'aegis-update-test-'));
    previousInstaller = config.updateInstallScriptPath;
    const invocationFile = path.join(temporary, 'installer-args');
    const installer = path.join(temporary, 'installer.sh');
    await writeFile(installer, `#!/bin/sh\nprintf called > '${invocationFile}'\n`, { mode: 0o700 });
    config.updateInstallScriptPath = installer;
    const assets = [asset(`aegis-${sha}.tar.gz`, packageBytes), asset(`aegis-${sha}.tar.gz.sha256`, Buffer.from('wrong')), asset(`aegis-${sha}.manifest.json`, manifestBytes)];
    vi.stubGlobal('fetch', vi.fn(async (url: string | URL | Request) => {
      if (String(url).endsWith('/releases/latest')) return new Response(JSON.stringify({ tag_name: 'v2026.12.000030', draft: false, prerelease: false, assets }), { status: 200 });
      return new Response(String(url).endsWith('.sha256') ? Buffer.from('wrong') : packageBytes, { status: 200 });
    }));

    const result = await applyWebuiUpdate();

    expect(result.ok).toBe(false);
    expect(result.message).toContain('SHA-256 mismatch');
    await expect(readFile(invocationFile, 'utf8')).rejects.toThrow();
  });

  it('rechecks the array after package downloads and refuses dpkg if it became active', async () => {
    temporary = await mkdtemp(path.join(os.tmpdir(), 'aegis-update-test-'));
    const marker = path.join(temporary, 'dpkg-called');
    const dpkg = path.join(temporary, 'dpkg');
    await writeFile(dpkg, '#!/bin/sh\nprintf called > "$AEGIS_TEST_MARKER"\nexit 42\n');
    await chmod(dpkg, 0o700);
    vi.stubEnv('PATH', `${temporary}:${process.env.PATH}`);
    vi.stubEnv('AEGIS_TEST_MARKER', marker);
    const dkms = Buffer.from('official DKMS package');
    const tools = Buffer.from('official tools package');
    vi.stubGlobal('fetch', vi.fn(async (url: string | URL | Request) => {
      if (String(url).endsWith('/releases?per_page=100')) {
        return new Response(JSON.stringify([
          { tag_name: 'nonraid-dkms-1.4.1', draft: false, prerelease: false, body: 'Compatible with kernel versions 6.1 - 6.8 and 6.11 and later', assets: [asset('nonraid-dkms_1.4.1_all.deb', dkms)] },
          { tag_name: 'nonraid-tools-1.23.0', draft: false, prerelease: false, body: '', assets: [asset('nonraid-tools_1.23.0_amd64.deb', tools)] },
        ]), { status: 200 });
      }
      if (String(url).endsWith('nonraid-dkms_1.4.1_all.deb')) return new Response(dkms, { status: 200 });
      if (String(url).endsWith('nonraid-tools_1.23.0_amd64.deb')) return new Response(tools, { status: 200 });
      return new Response('', { status: 404 });
    }));
    const nmd = { getStatus: vi.fn().mockResolvedValue({ array: { state: 'STARTED' } }) };

    const result = await applyDriverUpdate(nmd as never);

    expect(result.ok).toBe(false);
    expect(result.message).toContain('Array state changed');
    expect(nmd.getStatus).toHaveBeenCalledOnce();
    await expect(readFile(marker, 'utf8')).rejects.toThrow();
  });
});

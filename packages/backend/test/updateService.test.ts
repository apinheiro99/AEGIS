import { afterEach, describe, expect, it, vi } from 'vitest';
import { getUpdateRelease, isSupportedNonraidKernel } from '../src/update/service.js';

const digest = `sha256:${'a'.repeat(64)}`;
const asset = (name: string) => ({ name, state: 'uploaded', digest, browser_download_url: `https://github.com/assets/${name}` });
const response = (value: unknown) => new Response(JSON.stringify(value), { status: 200 });

afterEach(() => vi.unstubAllGlobals());

describe('official update release discovery', () => {
  it('accepts only a published AEGIS release with unique package, checksum and manifest assets', async () => {
    const fetchMock = vi.fn().mockResolvedValue(response({
      tag_name: 'v2026.12.000030', draft: false, prerelease: false, body: 'release notes',
      assets: [asset(`aegis-${'b'.repeat(40)}.tar.gz`), asset(`aegis-${'b'.repeat(40)}.tar.gz.sha256`), asset(`aegis-${'b'.repeat(40)}.manifest.json`)],
    }));
    vi.stubGlobal('fetch', fetchMock);

    const release = await getUpdateRelease('aegis');

    expect(release.version).toBe('v2026.12.000030');
    expect(release.assets).toHaveLength(3);
    expect(fetchMock).toHaveBeenCalledWith('https://api.github.com/repos/apinheiro99/AEGIS/releases/latest', expect.any(Object));
  });

  it('rejects missing package digest and unsupported NonRAID kernel declarations', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(response({
      tag_name: 'v2026.12.000030', draft: false, prerelease: false, assets: [
        { ...asset(`aegis-${'b'.repeat(40)}.tar.gz`), digest: null },
        asset(`aegis-${'b'.repeat(40)}.tar.gz.sha256`), asset(`aegis-${'b'.repeat(40)}.manifest.json`),
      ],
    })));
    await expect(getUpdateRelease('aegis')).rejects.toThrow('no valid GitHub SHA-256 digest');

    expect(await isSupportedNonraidKernel('6.8.12-aegis', 'Compatible with kernel versions 6.1 - 6.8 and 6.11 and later')).toBe(true);
    expect(await isSupportedNonraidKernel('6.10.0-aegis', 'Compatible with kernel versions 6.1 - 6.8 and 6.11 and later')).toBe(false);
    expect(await isSupportedNonraidKernel('6.12.0-aegis', 'kernel support unknown')).toBe(false);
  });

  it('combines the official NonRAID DKMS and tools releases with their package assets', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(response([
      { tag_name: 'nonraid-dkms-1.4.1', draft: false, prerelease: false, body: 'Compatible with kernel versions 6.1 - 6.8 and 6.11 and later', assets: [asset('nonraid-dkms_1.4.1_all.deb')] },
      { tag_name: 'nonraid-tools-1.23.0', draft: false, prerelease: false, body: 'tools', assets: [asset('nonraid-tools_1.23.0_amd64.deb')] },
    ])));

    const release = await getUpdateRelease('nonraid');

    expect(release.version).toBe('DKMS 1.4.1 / tools 1.23.0');
    expect(release.assets.map(({ name }) => name)).toEqual(['nonraid-dkms_1.4.1_all.deb', 'nonraid-tools_1.23.0_amd64.deb']);
    expect(await isSupportedNonraidKernel('6.9.0-aegis', release.body)).toBe(false);
  });
});

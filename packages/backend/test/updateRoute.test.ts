import { createServer } from 'node:http';
import express from 'express';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { updateRouter } from '../src/routes/update.js';

const digest = `sha256:${'a'.repeat(64)}`;
const asset = (name: string) => ({ name, state: 'uploaded', digest, browser_download_url: `https://github.com/assets/${name}` });
const aegisSha = 'b'.repeat(40);
const releases = {
  aegis: { tag_name: 'v2026.12.000030', draft: false, prerelease: false, assets: [asset(`aegis-${aegisSha}.tar.gz`), asset(`aegis-${aegisSha}.tar.gz.sha256`), asset(`aegis-${aegisSha}.manifest.json`)] },
  nonraid: [
    { tag_name: 'nonraid-dkms-1.4.1', draft: false, prerelease: false, body: 'Compatible with kernel versions 6.1 - 6.8 and 6.11 and later', assets: [asset('nonraid-dkms_1.4.1_all.deb')] },
    { tag_name: 'nonraid-tools-1.23.0', draft: false, prerelease: false, body: '', assets: [asset('nonraid-tools_1.23.0_amd64.deb')] },
  ],
};

afterEach(() => vi.unstubAllGlobals());

describe('NonRAID update route preconditions', () => {
  it('refuses installation while the live array is started', async () => {
    const realFetch = globalThis.fetch;
    const githubRequests: string[] = [];
    vi.stubGlobal('fetch', async (input: string | URL | Request, init?: RequestInit) => {
      const url = String(input);
      if (url.startsWith('https://api.github.com/')) {
        githubRequests.push(url);
        return new Response(JSON.stringify(url.includes('/qvr/nonraid/') ? releases.nonraid : releases.aegis), { status: 200 });
      }
      return realFetch(input, init);
    });
    const app = express();
    app.use(express.json());
    app.use('/api', updateRouter({ log: vi.fn().mockResolvedValue(undefined) } as never, { getStatus: vi.fn().mockResolvedValue({ array: { state: 'STARTED' } }) } as never));
    const server = createServer(app);
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    try {
      const address = server.address();
      if (!address || typeof address === 'string') throw new Error('test HTTP server did not bind');
      const response = await realFetch(`http://127.0.0.1:${address.port}/api/update/apply`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ component: 'nonraid' }),
      });
      expect(response.status).toBe(409);
      expect(await response.json()).toMatchObject({ error: expect.stringContaining('Stop the array') });
      expect(githubRequests).toHaveLength(2);
      expect(githubRequests.some((url) => url.startsWith('https://github.com/assets/'))).toBe(false);
    } finally {
      await new Promise<void>((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
    }
  });
});

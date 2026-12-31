import { mkdir, mkdtemp, rm, symlink, writeFile } from 'node:fs/promises';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import path from 'node:path';
import express from 'express';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { config } from '../src/config.js';
import { settingsRouter } from '../src/routes/settings.js';
import { suggestDirectories } from '../src/settings/pathSuggestions.js';

describe('settings path suggestions', () => {
  const originalRoot = config.browseRoot;
  let root: string;
  let outside: string;
  let server: Server;
  let base: string;

  beforeAll(async () => {
    root = await mkdtemp(path.join(tmpdir(), 'suggest-root-'));
    outside = await mkdtemp(path.join(tmpdir(), 'suggest-outside-'));
    await mkdir(path.join(root, 'backup-b'));
    await mkdir(path.join(root, 'Backup-a'));
    await mkdir(path.join(root, 'media'));
    await writeFile(path.join(root, 'backup.txt'), 'x');
    await mkdir(path.join(outside, 'secret'));
    await symlink(outside, path.join(root, 'escape'));
    config.browseRoot = root;

    const app = express();
    const unused = {} as never;
    app.use('/api', settingsRouter(unused, unused, unused, unused, app, { apply: async () => {} } as never));
    server = app.listen(0, '127.0.0.1');
    await new Promise((resolve) => server.once('listening', resolve));
    base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  });

  afterAll(async () => {
    config.browseRoot = originalRoot;
    await new Promise((resolve) => server.close(resolve));
    await rm(root, { recursive: true, force: true });
    await rm(outside, { recursive: true, force: true });
  });

  it('suggests sorted directories matching the prefix, never files', async () => {
    await expect(suggestDirectories(`${root}/back`, [root])).resolves.toStrictEqual([
      path.join(root, 'Backup-a'),
      path.join(root, 'backup-b'),
    ]);
  });

  it('returns nothing for traversal or a symlink leaving the root', async () => {
    await expect(suggestDirectories(`${root}/../`, [root])).resolves.toStrictEqual([]);
    await expect(suggestDirectories(`${root}/escape/`, [root])).resolves.toStrictEqual([]);
  });

  it('serves suggestions from the settings endpoint', async () => {
    const res = await fetch(`${base}/api/settings/path-suggestions?path=${encodeURIComponent(`${root}/med`)}`);
    expect(res.status).toBe(200);
    await expect(res.json()).resolves.toStrictEqual({ suggestions: [path.join(root, 'media')] });
  });

  it('does not expose the former browse routes', async () => {
    for (const [method, route] of [['GET', '/api/browse'], ['GET', '/api/browse/suggest'], ['POST', '/api/browse/upload']]) {
      expect((await fetch(`${base}${route}`, { method })).status).toBe(404);
    }
  });
});

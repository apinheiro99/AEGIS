import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { copyAndVerify } from '../src/fileMove/service.js';

describe('FileMoveService copy verification', () => {
  let dir: string;
  let source: string;
  let destination: string;

  beforeEach(async () => {
    dir = await mkdtemp(path.join(tmpdir(), 'file-move-'));
    source = path.join(dir, 'source');
    destination = path.join(dir, 'destination');
  });

  afterEach(() => rm(dir, { recursive: true, force: true }));

  it('replaces same-sized stale destination content with current source content', async () => {
    await writeFile(source, 'current source');
    await writeFile(destination, 'stale content!');

    await copyAndVerify(source, destination, Buffer.byteLength('current source'));

    expect(await readFile(destination, 'utf8')).toBe('current source');
    expect(await readFile(source, 'utf8')).toBe('current source');
  });

  it('fails verification without removing the source when copied size does not match', async () => {
    await writeFile(source, 'current source');

    await expect(copyAndVerify(source, destination, Buffer.byteLength('current source') + 1)).rejects.toThrow(
      'leaving source in place',
    );

    expect(await readFile(source, 'utf8')).toBe('current source');
  });
});

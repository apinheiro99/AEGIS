import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { ActivityStore } from '../src/activity/store.js';

describe('activity retention', () => {
  let dir: string;
  let file: string;
  beforeEach(async () => {
    dir = await mkdtemp(path.join(tmpdir(), 'aegis-activity-retention-'));
    file = path.join(dir, 'activity.json');
  });
  afterEach(() => rm(dir, { recursive: true, force: true }));

  it('removes only entries strictly older than the cutoff and preserves the 500-entry cap', async () => {
    const now = 10 * 24 * 60 * 60 * 1000;
    const cutoff = now - 2 * 24 * 60 * 60 * 1000;
    await writeFile(file, JSON.stringify([
      { id: 'new', timestamp: cutoff + 1, text: 'new', color: 'blue' },
      { id: 'edge', timestamp: cutoff, text: 'edge', color: 'blue' },
      { id: 'old', timestamp: cutoff - 1, text: 'old', color: 'blue' },
    ]));
    const store = new ActivityStore(file);

    await store.prune(2, now);

    expect((await store.list(10)).map(({ id }) => id)).toEqual(['new', 'edge']);
    expect(JSON.parse(await readFile(file, 'utf8'))).toHaveLength(2);
  });

  it('serializes pruning with concurrent activity writes', async () => {
    const store = new ActivityStore(file);
    await Promise.all([
      store.log('first'),
      store.prune(30, 40 * 24 * 60 * 60 * 1000),
      store.log('last'),
    ]);

    const entries = await store.list(10);
    expect(entries.map(({ text }) => text)).toEqual(['last', 'first']);
    expect(JSON.parse(await readFile(file, 'utf8'))).toHaveLength(2);
  });
});

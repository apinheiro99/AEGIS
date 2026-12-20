import { describe, expect, it } from 'vitest';
import { BlockIoTracker } from '../src/metrics/blockIo.ts';

function stat({ reads = 0, sectorsRead = 0, readMs = 0, writes = 0, sectorsWritten = 0, writeMs = 0, ioMs = 0 } = {}) {
  return `${reads} 0 ${sectorsRead} ${readMs} ${writes} 0 ${sectorsWritten} ${writeMs} 0 ${ioMs} 0`;
}

describe('BlockIoTracker', () => {
  it('returns an unready baseline on the first sample and rates on the second', async () => {
    let now = 1_000;
    const samples = [
      stat({ reads: 10, sectorsRead: 100, readMs: 20, writes: 20, sectorsWritten: 200, writeMs: 40, ioMs: 100 }),
      stat({ reads: 14, sectorsRead: 300, readMs: 40, writes: 26, sectorsWritten: 600, writeMs: 70, ioMs: 600 }),
    ];
    const tracker = new BlockIoTracker({ readStat: async () => samples.shift()!, now: () => now });
    const first = await tracker.sample([{ slot: 1, device: '/dev/sdb' }]);
    expect(first[0]).toMatchObject({ ready: false, device: 'sdb' });
    now = 3_000;
    const second = await tracker.sample([{ slot: 1, device: '/dev/sdb' }]);
    expect(second[0]).toMatchObject({ ready: true, readIops: 2, writeIops: 3, utilPct: 25 });
    expect(second[0]!.readBytesPerSec).toBe(51_200);
    expect(second[0]!.writeBytesPerSec).toBe(102_400);
    expect(second[0]!.latencyMs).toBe(5);
  });

  it('caps utilization at 100 percent', async () => {
    let now = 0;
    const samples = [stat(), stat({ ioMs: 5_000 })];
    const tracker = new BlockIoTracker({ readStat: async () => samples.shift()!, now: () => now });
    await tracker.sample([{ slot: 0, device: 'sdb' }]);
    now = 1_000;
    const [sample] = await tracker.sample([{ slot: 0, device: 'sdb' }]);
    expect(sample!.utilPct).toBe(100);
  });

  it('clamps counter resets instead of producing negative rates', async () => {
    let now = 0;
    const samples = [stat({ reads: 100, sectorsRead: 1000, writes: 100, sectorsWritten: 1000 }), stat({ reads: 1, sectorsRead: 1, writes: 1, sectorsWritten: 1 })];
    const tracker = new BlockIoTracker({ readStat: async () => samples.shift()!, now: () => now });
    await tracker.sample([{ slot: 0, device: 'sdb' }]);
    now = 1_000;
    const [sample] = await tracker.sample([{ slot: 0, device: 'sdb' }]);
    expect(sample).toMatchObject({ readBytesPerSec: 0, writeBytesPerSec: 0, readIops: 0, writeIops: 0 });
  });

  it('ignores missing or unreadable block devices without breaking the status response', async () => {
    const tracker = new BlockIoTracker({ readStat: async () => { throw new Error('gone'); }, now: () => 1_000 });
    await expect(tracker.sample([{ slot: 4, device: '/dev/sdz' }])).resolves.toEqual([]);
  });

  it('rejects unsafe device names before touching sysfs', async () => {
    let called = false;
    const tracker = new BlockIoTracker({ readStat: async () => { called = true; return stat(); }, now: () => 1_000 });
    const result = await tracker.sample([{ slot: 4, device: '/dev/../evil name' }]);
    expect(result).toEqual([]);
    expect(called).toBe(false);
  });
});

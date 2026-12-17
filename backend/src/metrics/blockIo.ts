import path from 'node:path';
import { readFile } from 'node:fs/promises';

export interface BlockIoSample {
  slot: number;
  device: string;
  ready: boolean;
  readBytesPerSec: number;
  writeBytesPerSec: number;
  readIops: number;
  writeIops: number;
  latencyMs: number;
  utilPct: number;
}

interface BlockStat {
  readsCompleted: number;
  sectorsRead: number;
  readMs: number;
  writesCompleted: number;
  sectorsWritten: number;
  writeMs: number;
  ioMs: number;
}

interface PreviousSample {
  stat: BlockStat;
  ts: number;
}

function parseBlockStat(raw: string): BlockStat {
  const v = raw.trim().split(/\s+/).map(Number);
  if (v.length < 11 || v.some((n) => !Number.isFinite(n))) throw new Error('Invalid block stat payload');
  return {
    readsCompleted: v[0]!,
    sectorsRead: v[2]!,
    readMs: v[3]!,
    writesCompleted: v[4]!,
    sectorsWritten: v[6]!,
    writeMs: v[7]!,
    ioMs: v[9]!,
  };
}

function delta(next: number, prev: number): number {
  return next >= prev ? next - prev : 0;
}

export interface BlockIoTrackerOptions {
  readStat?: (device: string) => Promise<string>;
  now?: () => number;
}

export class BlockIoTracker {
  private previous = new Map<string, PreviousSample>();
  private readonly readStat: (device: string) => Promise<string>;
  private readonly now: () => number;

  constructor(options: BlockIoTrackerOptions = {}) {
    this.readStat = options.readStat ?? ((device) => readFile(`/sys/class/block/${device}/stat`, 'utf8'));
    this.now = options.now ?? Date.now;
  }

  async sample(disks: Array<{ slot: number; device: string }>): Promise<BlockIoSample[]> {
    const now = this.now();
    const out: BlockIoSample[] = [];

    for (const disk of disks) {
      const device = path.basename(disk.device.replace(/^\/dev\//, ''));
      if (!/^[A-Za-z0-9._-]+$/.test(device)) continue;

      try {
        const stat = parseBlockStat(await this.readStat(device));
        const prev = this.previous.get(device);
        this.previous.set(device, { stat, ts: now });

        if (!prev || now <= prev.ts) {
          out.push({
            slot: disk.slot,
            device,
            ready: false,
            readBytesPerSec: 0,
            writeBytesPerSec: 0,
            readIops: 0,
            writeIops: 0,
            latencyMs: 0,
            utilPct: 0,
          });
          continue;
        }

        const dtMs = now - prev.ts;
        const dtSec = dtMs / 1000;
        const reads = delta(stat.readsCompleted, prev.stat.readsCompleted);
        const writes = delta(stat.writesCompleted, prev.stat.writesCompleted);
        const ops = reads + writes;
        const readMs = delta(stat.readMs, prev.stat.readMs);
        const writeMs = delta(stat.writeMs, prev.stat.writeMs);
        const ioMs = delta(stat.ioMs, prev.stat.ioMs);

        out.push({
          slot: disk.slot,
          device,
          ready: true,
          readBytesPerSec: (delta(stat.sectorsRead, prev.stat.sectorsRead) * 512) / dtSec,
          writeBytesPerSec: (delta(stat.sectorsWritten, prev.stat.sectorsWritten) * 512) / dtSec,
          readIops: reads / dtSec,
          writeIops: writes / dtSec,
          latencyMs: ops > 0 ? (readMs + writeMs) / ops : 0,
          utilPct: Math.min(100, (ioMs / dtMs) * 100),
        });
      } catch {
        // Best-effort telemetry only. A missing/vanished block device must never break /status.
      }
    }

    return out;
  }
}

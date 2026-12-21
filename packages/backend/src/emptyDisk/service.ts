import { FileMoveService } from '../fileMove/service.js';
import { HttpError } from '../httpError.js';
import type { NmdClient } from '../nmd/index.js';
import type { ShareStore } from '../shares/index.js';
import type { EmptyDiskBatchJobState, EmptyDiskJobState, EmptyDiskPlanSummary } from './types.js';

const SOURCE_PREFIX = 'disk:';
const sourceId = (slot: number) => `${SOURCE_PREFIX}${slot}`;
const slotFromSourceId = (id: string | null) => (id?.startsWith(SOURCE_PREFIX) ? Number(id.slice(SOURCE_PREFIX.length)) : null);

/**
 * Moves a disk's real files off onto the array's other disks, so the disk can
 * then be safely unassigned via the existing Unassign/Restore/Replace flow -
 * this service only ever handles the data-movement half. Thin wrapper around
 * the generic FileMoveService (shared with the cache mover): resolves "slot N"
 * to a mountpoint + relevant shares + destination candidates (every other
 * mounted data disk), and translates between the engine's generic
 * sourceId-shaped types and this module's slot-shaped public API - the routes
 * and frontend consume EmptyDiskPlanSummary/EmptyDiskJobState directly and
 * are unchanged by this refactor.
 */
export class EmptyDiskService {
  private engine = new FileMoveService();
  private batch: EmptyDiskBatchJobState = { slots: [], currentSlot: null, status: 'idle', totalBytes: 0, movedBytes: 0, totalFiles: 0, movedFiles: 0, error: null, startedAt: null, finishedAt: null };

  constructor(
    private nmd: NmdClient,
    private shareStore: ShareStore,
  ) {}

  private async dataDiskMountpoints(): Promise<Map<number, string>> {
    const status = await this.nmd.getStatus();
    const mounts = new Map<number, string>();
    for (const d of status.disks) {
      if (d.type !== 'data') continue;
      const mp = d.filesystem?.mountpoint;
      if (mp && mp !== '-' && mp !== 'unmounted') mounts.set(d.slot, mp);
    }
    return mounts;
  }

  async plan(slot: number, excludeSlots: number[] = [slot]): Promise<EmptyDiskPlanSummary> {
    const [mounts, shares] = await Promise.all([this.dataDiskMountpoints(), this.shareStore.list()]);
    const sourceMountpoint = mounts.get(slot);
    if (!sourceMountpoint) throw new HttpError(400, `Slot ${slot} isn't a mounted data disk.`);

    const relevantShares = shares.filter((s) => s.disks.includes(slot));

    const result = await this.engine.plan({
      sourceId: sourceId(slot),
      sourceMountpoint,
      shares: relevantShares,
      destMounts: mounts,
      excludeDestSlot: slot,
      excludeDestSlots: excludeSlots,
    });

    return {
      slot,
      fits: result.fits,
      fileCount: result.fileCount,
      totalBytes: result.totalBytes,
      perDestinationBytes: result.perDestinationBytes,
      unfitExamples: result.unfitExamples,
      unfitReason: result.unfitReason,
      unmanagedBytes: result.unmanagedBytes,
    };
  }

  status(): EmptyDiskJobState {
    const job = this.engine.status();
    return {
      slot: slotFromSourceId(job.sourceId),
      status: job.status,
      totalBytes: job.totalBytes,
      movedBytes: job.movedBytes,
      totalFiles: job.totalFiles,
      movedFiles: job.movedFiles,
      currentFile: job.currentFile,
      error: job.error,
      startedAt: job.startedAt,
      finishedAt: job.finishedAt,
    };
  }

  async start(slot: number): Promise<void> {
    const mounts = await this.dataDiskMountpoints();
    await this.engine.start(sourceId(slot), mounts);
  }

  batchStatus(): EmptyDiskBatchJobState {
    const current = this.engine.status();
    if (this.batch.status === 'running' && this.batch.currentSlot !== null) {
      return { ...this.batch, movedBytes: this.batch.movedBytes + current.movedBytes, movedFiles: this.batch.movedFiles + current.movedFiles };
    }
    return { ...this.batch };
  }

  async startBatch(slots: number[]): Promise<void> {
    const unique = [...new Set(slots)].sort((a, b) => a - b);
    if (!unique.length || unique.some((slot) => slot < 1 || slot > 28)) {
      throw new HttpError(400, 'Slots must be data disks (1-28).');
    }
    if (this.batch.status === 'running' || this.engine.status().status === 'running') {
      throw new HttpError(409, 'Another disk evacuation is already running.');
    }
    this.batch = {
      slots: unique, currentSlot: unique[0] ?? null, status: 'running',
      totalBytes: 0, movedBytes: 0, totalFiles: 0, movedFiles: 0,
      error: null, startedAt: Date.now(), finishedAt: null,
    };
    this.runBatch(unique).catch((err) => {
      this.batch = { ...this.batch, status: 'failed', error: (err as Error).message, finishedAt: Date.now(), currentSlot: null };
    });
  }

  private async runBatch(slots: number[]): Promise<void> {
    for (const slot of slots) {
      this.batch.currentSlot = slot;
      const plan = await this.plan(slot, slots);
      if (!plan.fits) throw new Error(plan.unfitReason ?? ('Slot ' + slot + ' cannot be evacuated safely.'));
      if (plan.unmanagedBytes > 0) throw new Error('Slot ' + slot + ' has unmanaged data; refusing automatic removal.');
      this.batch.totalBytes += plan.totalBytes;
      this.batch.totalFiles += plan.fileCount;
      const mounts = await this.dataDiskMountpoints();
      await this.engine.start(sourceId(slot), mounts);
      for (;;) {
        const state = this.engine.status();
        if (state.status === 'done') {
          if (state.error) throw new Error(state.error);
          this.batch.movedBytes += state.movedBytes;
          this.batch.movedFiles += state.movedFiles;
          break;
        }
        if (state.status === 'failed' || state.status === 'cancelled') {
          throw new Error(state.error ?? ('Evacuation of slot ' + slot + ' ' + state.status + '.'));
        }
        await new Promise((resolve) => setTimeout(resolve, 1000));
      }
    }
    this.batch = { ...this.batch, status: 'done', currentSlot: null, finishedAt: Date.now() };
  }

  cancel(): void {
    this.engine.cancel();
    if (this.batch.status === 'running') {
      this.batch = { ...this.batch, status: 'cancelled', finishedAt: Date.now(), currentSlot: null };
    }
  }
}

import { Router } from 'express';
import type { ActivityStore } from '../activity/index.js';
import type { EmptyDiskService } from '../emptyDisk/index.js';
import type { NmdClient } from '../nmd/index.js';
import type { ShareService } from '../shares/index.js';
import type { LxcClient } from '../lxc/index.js';
import { mountArrayDisksBestEffort, restoreDockerAndAutostartLxc, restoreStoppedContainers, stoppedContainersFromError, unmountArrayWithContainerRetry, type StoppedContainers } from '../system/arrayLifecycle.js';

function parseSlot(param: string): number | null {
  const slot = Number(param);
  return Number.isInteger(slot) && slot >= 1 && slot <= 28 ? slot : null;
}

export function emptyDiskRouter(emptyDisk: EmptyDiskService, activity: ActivityStore, nmd: NmdClient, shares: ShareService, lxc: LxcClient): Router {
  const router = Router();

  const commitEvacuatedSlots = async (slots: number[]) => {
    const wanted = [...new Set(slots)].sort((a, b) => a - b);
    let stopped: StoppedContainers = { dockerStopped: false, stoppedLxcNames: [] };
    try {
      await shares.unmountAll();
      stopped = await unmountArrayWithContainerRetry({ nmd, shares, lxc, activity }, true);
      const result = await nmd.shrinkArray(wanted, { allowActiveData: true });
      await shares.dropDiskSlots(wanted);
      await mountArrayDisksBestEffort({ nmd, shares, activity }, 'Disk removal completed');
      await restoreDockerAndAutostartLxc({ lxc, activity });
      activity.log('Removed evacuated disk slots ' + wanted.join(', '), 'amber').catch(() => {});
      return result;
    } catch (err) {
      await restoreStoppedContainers(lxc, stoppedContainersFromError(err, stopped));
      throw err;
    }
  };


  router.post('/disks/:slot/empty/plan', async (req, res) => {
    const slot = parseSlot(req.params.slot);
    if (slot === null) {
      res.status(400).json({ error: 'Slot must be a data disk (1-28).' });
      return;
    }
    try {
      const summary = await emptyDisk.plan(slot);
      res.json(summary);
    } catch (err) {
      const status = (err as { status?: number }).status ?? 502;
      res.status(status).json({ error: (err as Error).message });
    }
  });

  router.post('/disks/:slot/empty/start', async (req, res) => {
    const slot = parseSlot(req.params.slot);
    if (slot === null) {
      res.status(400).json({ error: 'Slot must be a data disk (1-28).' });
      return;
    }
    try {
      await emptyDisk.start(slot);
      activity.log(`Emptying disk ${slot} started`, 'amber').catch(() => {});
      res.json({ ok: true, message: `Emptying slot ${slot} started.` });
    } catch (err) {
      const status = (err as { status?: number }).status ?? 502;
      res.status(status).json({ error: (err as Error).message });
    }
  });


  router.post('/disks/empty/batch/start', async (req, res) => {
    const slots = req.body?.slots;
    if (!Array.isArray(slots) || !slots.length || !slots.every((slot) => Number.isInteger(slot) && slot >= 1 && slot <= 28)) {
      res.status(400).json({ error: 'slots must be a non-empty array of data disk slots (1-28).' });
      return;
    }
    try {
      await emptyDisk.startBatch(slots);
      activity.log('Batch disk evacuation started: slots ' + slots.join(', '), 'amber').catch(() => {});
      res.json({ ok: true, message: 'Batch evacuation started.' });
    } catch (err) {
      const status = (err as { status?: number }).status ?? 502;
      res.status(status).json({ error: (err as Error).message });
    }
  });

  router.get('/disks/empty/batch/status', (_req, res) => {
    res.json(emptyDisk.batchStatus());
  });

  router.post('/disks/empty/batch/commit', async (req, res) => {
    const slots = req.body?.slots;
    const batch = emptyDisk.batchStatus();
    if (!Array.isArray(slots) || !slots.length || !slots.every((slot) => Number.isInteger(slot) && slot >= 1 && slot <= 28)) {
      res.status(400).json({ error: 'slots must be a non-empty array of data disk slots (1-28).' });
      return;
    }
    const wanted = [...new Set(slots)].sort((a,b) => a-b);
    if (batch.status !== 'done' || JSON.stringify(batch.slots) !== JSON.stringify(wanted)) {
      res.status(409).json({ error: 'Complete a successful batch evacuation for exactly these slots first.' });
      return;
    }
    try {
      res.json(await commitEvacuatedSlots(wanted));
    } catch (err) {
      res.status(502).json({ error: (err as Error).message });
    }
  });

  router.post('/disks/:slot/remove/start', async (req, res) => {
    const slot = parseSlot(req.params.slot);
    if (slot === null) {
      res.status(400).json({ error: 'Slot must be a data disk (1-28).' });
      return;
    }
    try {
      const plan = await emptyDisk.plan(slot);
      if (!plan.fits) {
        res.status(409).json({ error: plan.unfitReason ?? 'Disk cannot be evacuated safely.' });
        return;
      }
      if (plan.unmanagedBytes > 0) {
        res.status(409).json({ error: 'Disk has unmanaged data outside configured shares; refusing automatic removal.' });
        return;
      }

      if (plan.fileCount === 0) {
        const result = await commitEvacuatedSlots([slot]);
        res.json({ ok: true, message: result.message ?? ('Disk ' + slot + ' removed.') });
        return;
      }

      await emptyDisk.start(slot);
      activity.log('Automatic remove started for disk ' + slot, 'amber').catch(() => {});
      void (async () => {
        try {
          for (;;) {
            const state = emptyDisk.status();
            if (state.status === 'done') break;
            if (state.status === 'failed' || state.status === 'cancelled') {
              throw new Error(state.error ?? ('Empty Disk ' + state.status + '.'));
            }
            await new Promise((resolve) => setTimeout(resolve, 1000));
          }
          await commitEvacuatedSlots([slot]);
          activity.log('Automatic remove completed for disk ' + slot, 'green').catch(() => {});
        } catch (err) {
          activity.log('Automatic remove failed for disk ' + slot + ': ' + (err as Error).message, 'red').catch(() => {});
        }
      })();

      res.status(202).json({ ok: true, message: 'Disk evacuation started; it will be removed automatically when empty.' });
    } catch (err) {
      const status = (err as { status?: number }).status ?? 502;
      res.status(status).json({ error: (err as Error).message });
    }
  });

  router.post('/disks/empty/cancel', (_req, res) => {
    emptyDisk.cancel();
    res.json({ ok: true, message: 'Cancelling - finishing the current file first.' });
  });

  router.get('/disks/empty/status', (_req, res) => {
    res.json(emptyDisk.status());
  });

  return router;
}

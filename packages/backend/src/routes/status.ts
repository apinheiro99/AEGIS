import { Router } from 'express';
import { BlockIoTracker } from '../metrics/blockIo.js';
import { ArrayNotConfiguredError, type NmdClient } from '../nmd/index.js';

export function statusRouter(nmd: NmdClient): Router {
  const router = Router();
  // Independent fast tracker for the existing 2s /status poll. It only reads kernel sysfs counters;
  // no subprocess, SMART query, database write, or extra client-side poll is introduced.
  const blockIo = new BlockIoTracker();

  router.get('/status', async (_req, res) => {
    try {
      const status = await nmd.getStatus();
      const disks = status.disks.filter((d) => d.device && d.device !== 'none');
      const io = await blockIo.sample(disks);
      res.json({ ...status, io });
    } catch (err) {
      // A genuinely fresh install (no array ever created) is a well-known, expected state, not a
      // real failure - 404 ("this resource doesn't exist yet") plus a `code` the frontend can key
      // off of, rather than the generic 502 every other getStatus() failure gets, so the dashboard
      // can route into onboarding instead of showing an error banner.
      if (err instanceof ArrayNotConfiguredError) {
        res.status(404).json({ error: err.message, code: 'ARRAY_NOT_CONFIGURED' });
        return;
      }
      res.status(502).json({ error: (err as Error).message });
    }
  });

  return router;
}

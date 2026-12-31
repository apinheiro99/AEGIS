import { Router } from 'express';
import type { ActivityStore } from '../activity/index.js';
import { getServiceState, restartService, SERVICE_DEFS, startService, stopService, type ServiceState } from '../system/services.js';

export function servicesRouter(activity: ActivityStore): Router {
  const router = Router();

  router.get('/services', async (_req, res) => {
    try {
      const rows: Array<{ id: string; label: string; state: ServiceState }> = await Promise.all(
        SERVICE_DEFS.map(async (def) => ({ id: def.id, label: def.label, state: await getServiceState(def) })),
      );
      res.json(rows);
    } catch (err) {
      res.status(502).json({ error: (err as Error).message });
    }
  });

  router.post('/services/:id/start', async (req, res) => {
    const def = SERVICE_DEFS.find((d) => d.id === req.params.id);
    if (!def) {
      res.status(404).json({ error: 'Unknown service.' });
      return;
    }
    try {
      await startService(def);
      activity.log(`${def.label} started`, 'blue').catch(() => {});
      res.json({ ok: true, message: `${def.label} started.` });
    } catch (err) {
      res.status(502).json({ error: (err as Error).message });
    }
  });

  router.post('/services/:id/stop', async (req, res) => {
    const def = SERVICE_DEFS.find((d) => d.id === req.params.id);
    if (!def) {
      res.status(404).json({ error: 'Unknown service.' });
      return;
    }
    try {
      await stopService(def);
      activity.log(`${def.label} stopped`, 'amber').catch(() => {});
      res.json({ ok: true, message: `${def.label} stopped.` });
    } catch (err) {
      res.status(502).json({ error: (err as Error).message });
    }
  });

  router.post('/services/:id/restart', async (req, res) => {
    const def = SERVICE_DEFS.find((d) => d.id === req.params.id);
    if (!def) {
      res.status(404).json({ error: 'Unknown service.' });
      return;
    }
    try {
      await restartService(def);
      activity.log(`${def.label} restarted`, 'amber').catch(() => {});
      res.json({ ok: true, message: `${def.label} restarted.` });
    } catch (err) {
      res.status(502).json({ error: (err as Error).message });
    }
  });

  return router;
}

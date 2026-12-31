import { Router } from 'express';
import type { ActivityStore } from '../activity/index.js';
import type { NmdClient } from '../nmd/index.js';
import { activatePreparedWebuiUpdate, applyComponentUpdate } from '../update/apply.js';
import {
  checkForUpdates,
  fetchReleaseNotes,
  hasUpdateAvailable,
  lastKnownUpdateStatus,
  repoUrlForComponent,
  type ComponentUpdateStatus,
  type UpdateStatus,
} from '../update/service.js';

const COMPONENT_LABELS = { nonraid: 'NonRAID driver', aegis: 'AEGIS' } as const;
type ComponentKey = keyof typeof COMPONENT_LABELS;

function isComponentKey(value: unknown): value is ComponentKey {
  return value === 'nonraid' || value === 'aegis';
}

export function updateRouter(activity: ActivityStore, nmd: NmdClient): Router {
  const router = Router();

  // Cheap, never touches the network - whatever the last check() found (or the all-null/unknown
  // shape if one has never run yet). Safe to poll on every dashboard load.
  router.get('/update/status', (_req, res) => {
    res.json(lastKnownUpdateStatus());
  });

  // Explicit "Check for updates now" - the only route that actually hits GitHub.
  router.post('/update/check', async (_req, res) => {
    const status = await checkForUpdates(true);
    res.json(status);
  });

  // On-demand only (Settings > Update's "Changelog" link) - not part of checkForUpdates' own
  // cached/polled check, see fetchReleaseNotes's own comment. `tag` comes from the client's own
  // already-fetched status (component.latest) rather than being re-derived here, so this can
  // fetch notes for whatever tag is actually shown, not just always "the latest known right now".
  router.get('/update/changelog', async (req, res) => {
    const component = req.query.component;
    const tag = req.query.tag;
    if (!isComponentKey(component) || typeof tag !== 'string' || !tag) {
      res.status(400).json({ error: "component must be 'nonraid' or 'aegis', and tag is required" });
      return;
    }
    try {
      const body = await fetchReleaseNotes(repoUrlForComponent(component), tag);
      res.json({ tag, body });
    } catch (err) {
      res.status(502).json({ error: (err as Error).message });
    }
  });

  // Re-checks live rather than trusting the frontend's cached status. The apply owner verifies the
  // selected release again and enforces the package-specific mutation preconditions.
  router.post('/update/apply', async (req, res) => {
    const component = req.body?.component;
    if (!isComponentKey(component)) {
      res.status(400).json({ error: "component must be 'nonraid' or 'aegis'" });
      return;
    }

    const status: UpdateStatus = await checkForUpdates(true);
    const target: ComponentUpdateStatus = status[component];
    if (!hasUpdateAvailable(target)) {
      res.status(409).json({ error: 'No update available for this component.' });
      return;
    }

    const label = COMPONENT_LABELS[component];
    activity.log(`Applying ${label} update to ${target.latest}`, 'amber').catch(() => {});

    if (component === 'nonraid') {
      let state: string;
      try {
        state = (await nmd.getStatus()).array.state;
      } catch (err) {
        res.status(503).json({ error: `Could not verify array state; NonRAID update refused: ${(err as Error).message}` });
        return;
      }
      if (state !== 'STOPPED') {
        res.status(409).json({ error: `Stop the array before installing a NonRAID update (current state: ${state}).` });
        return;
      }
      const result = await applyComponentUpdate(component, nmd);
      activity
        .log(
          result.ok ? `${label} updated to ${target.latest} - reload it from Settings > Services to activate.` : `${label} update failed: ${result.message}`,
          result.ok ? 'green' : 'red',
        )
        .catch(() => {});
      res.json(result);
      return;
    }

    // Prepare before responding; activate from a detached child after the response is flushed so
    // the installer can restart this service without truncating the update result.
    const result = await applyComponentUpdate(component, nmd);
    if (!result.ok) {
      activity.log(`${label} update failed: ${result.message}`, 'red').catch(() => {});
      res.json(result);
      return;
    }
    activity.log(`${label} package staged at ${target.latest}; activation is starting.`, 'amber').catch(() => {});
    res.json({ ...result, message: 'Update staged - restarting now. This page will reconnect automatically in a few seconds.' });
    res.on('finish', () => setTimeout(activatePreparedWebuiUpdate, 200));
  });

  return router;
}

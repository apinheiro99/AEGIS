import { Router, type Express } from 'express';
import type { ActivityStore } from '../activity/index.js';
import { resolveTrustProxyValue } from '../auth/index.js';
import { config } from '../config.js';
import type { NmdClient } from '../nmd/index.js';
import { validateCronExpression } from '../settings/cronMatch.js';
import { suggestDirectories } from '../settings/pathSuggestions.js';
import { NOTIFICATION_EVENTS, type SettingsStore } from '../settings/index.js';
import type { ShareService } from '../shares/index.js';
import { applySpinDownTimeout } from '../system/hdIdle.js';
import type { RetentionService } from '../system/retention.js';

const KNOWN_EVENT_TYPES = new Set<string>(NOTIFICATION_EVENTS.map((e) => e.id));

/** Shared by paritySchedule and backupSchedule - both are RecurringSchedule
 *  patches. Parity/Cache never actually send frequency: 'cron' (their own ScheduleFields usage
 *  doesn't offer that option), but the shape allows it structurally the same as Backups, so it's validated here too rather than only for backupSchedule. */
function validateSchedulePatch(fieldName: string, schedule: Record<string, unknown>): void {
  const { enabled, frequency, dayOfWeek, dayOfMonth, hour, cronExpression } = schedule;
  if ('enabled' in schedule && typeof enabled !== 'boolean') {
    throw new Error(`${fieldName}.enabled must be a boolean.`);
  }
  if ('frequency' in schedule && frequency !== 'daily' && frequency !== 'weekly' && frequency !== 'monthly' && frequency !== 'cron') {
    throw new Error(`${fieldName}.frequency must be "daily", "weekly", "monthly", or "cron".`);
  }
  if ('dayOfWeek' in schedule && (!Number.isInteger(dayOfWeek) || (dayOfWeek as number) < 0 || (dayOfWeek as number) > 6)) {
    throw new Error(`${fieldName}.dayOfWeek must be an integer 0-6 (Sunday-Saturday).`);
  }
  if ('dayOfMonth' in schedule && (!Number.isInteger(dayOfMonth) || (dayOfMonth as number) < 1 || (dayOfMonth as number) > 28)) {
    throw new Error(`${fieldName}.dayOfMonth must be an integer 1-28.`);
  }
  if ('hour' in schedule && (!Number.isInteger(hour) || (hour as number) < 0 || (hour as number) > 23)) {
    throw new Error(`${fieldName}.hour must be an integer 0-23.`);
  }
  if ('cronExpression' in schedule) {
    if (typeof cronExpression !== 'string') {
      throw new Error(`${fieldName}.cronExpression must be a string.`);
    }
    if (frequency === 'cron' || (frequency === undefined && cronExpression)) {
      validateCronExpression(cronExpression);
    }
  }
}

function validateBackupDestination(fieldName: string, destination: Record<string, unknown>): void {
  const { mode, diskSlot, customPath } = destination;
  if ('mode' in destination && mode !== 'boot' && mode !== 'array' && mode !== 'custom') {
    throw new Error(`${fieldName}.mode must be "boot", "array", or "custom".`);
  }
  if ('diskSlot' in destination && diskSlot !== null && !Number.isInteger(diskSlot)) {
    throw new Error(`${fieldName}.diskSlot must be an integer or null.`);
  }
  if (mode === 'array' && (diskSlot === null || diskSlot === undefined)) {
    throw new Error(`${fieldName}.diskSlot is required when mode is "array".`);
  }
  if ('customPath' in destination && typeof customPath !== 'string') {
    throw new Error(`${fieldName}.customPath must be a string.`);
  }
  if (mode === 'custom' && !(customPath as string | undefined)?.trim()) {
    throw new Error(`${fieldName}.customPath is required when mode is "custom".`);
  }
}

export function settingsRouter(store: SettingsStore, nmd: NmdClient, activity: ActivityStore, shares: ShareService, app: Express, retention: RetentionService): Router {
  const router = Router();

  router.get('/settings', async (_req, res) => {
    try {
      res.json(await store.get());
    } catch (err) {
      res.status(502).json({ error: (err as Error).message });
    }
  });

  // Directory-name completion for host-path textboxes, limited to config.browseRoot.
  router.get('/settings/path-suggestions', async (req, res) => {
    try {
      const partial = typeof req.query.path === 'string' ? req.query.path : '';
      res.json({ suggestions: await suggestDirectories(partial, [config.browseRoot]) });
    } catch (err) {
      res.status(502).json({ error: (err as Error).message });
    }
  });

  router.get('/settings/notification-events', (_req, res) => {
    res.json(NOTIFICATION_EVENTS);
  });

  // Applies turboWrite live before persisting it, so a failed apply (e.g. the
  // array isn't started, or the driver module isn't loaded) doesn't silently
  // save a setting nothing actually honored - the whole request fails
  // together rather than partially succeeding.
  router.put('/settings', async (req, res) => {
    try {
      const patch = req.body ?? {};
      if (typeof patch.turboWrite === 'boolean') {
        await nmd.setWriteMethod(patch.turboWrite);
        activity.log(patch.turboWrite ? 'Turbo write enabled' : 'Turbo write disabled', 'blue').catch(() => {});
      }
      // Express re-reads 'trust proxy' on every request, so this takes effect immediately -
      // no restart needed. Runs before
      // store.update() below persists anything, so an address that fails to resolve (bad
      // hostname) rejects the whole request rather than saving a value that wouldn't actually work.
      if (typeof patch.trustProxy === 'boolean' || typeof patch.trustProxyAddress === 'string') {
        const current = await store.get();
        const trustProxy = typeof patch.trustProxy === 'boolean' ? patch.trustProxy : current.trustProxy;
        const trustProxyAddress = typeof patch.trustProxyAddress === 'string' ? patch.trustProxyAddress : current.trustProxyAddress;
        app.set('trust proxy', trustProxy ? (await resolveTrustProxyValue(trustProxyAddress)) ?? true : false);
        config.trustProxy = trustProxy;
        activity.log(trustProxy ? 'Trust reverse proxy enabled' : 'Trust reverse proxy disabled', 'blue').catch(() => {});
      }
      if ('minFreeSpaceGb' in patch) {
        if (typeof patch.minFreeSpaceGb !== 'number' || !Number.isInteger(patch.minFreeSpaceGb) || patch.minFreeSpaceGb < 0) {
          throw new Error('minFreeSpaceGb must be a non-negative integer (GB).');
        }
      }
      if ('moveOnEnospc' in patch && typeof patch.moveOnEnospc !== 'boolean') {
        throw new Error('moveOnEnospc must be a boolean.');
      }
      if ('spinDownTimeoutMinutes' in patch) {
        if (typeof patch.spinDownTimeoutMinutes !== 'number' || !Number.isInteger(patch.spinDownTimeoutMinutes) || patch.spinDownTimeoutMinutes < 0) {
          throw new Error('spinDownTimeoutMinutes must be a non-negative integer.');
        }
      }
      if (patch.diskLabels) {
        if (typeof patch.diskLabels !== 'object') {
          throw new Error('diskLabels must be an object mapping disk_id to a label.');
        }
        for (const [key, value] of Object.entries(patch.diskLabels)) {
          if (typeof value !== 'string' || value.length > 40) {
            throw new Error(`diskLabels.${key} must be a string of 40 characters or fewer.`);
          }
        }
      }
      if (patch.paritySchedule) {
        validateSchedulePatch('paritySchedule', patch.paritySchedule);
      }
      if (patch.backupSchedule) {
        validateSchedulePatch('backupSchedule', patch.backupSchedule);
        const { scope, destination, retentionDays } = patch.backupSchedule;
        if ('frequency' in patch.backupSchedule && patch.backupSchedule.frequency !== 'daily') {
          throw new Error('backupSchedule.frequency must be "daily".');
        }
        if ('scope' in patch.backupSchedule && scope !== 'config' && scope !== 'configAppdata') {
          throw new Error('backupSchedule.scope must be "config" or "configAppdata".');
        }
        if (destination) {
          validateBackupDestination('backupSchedule.destination', destination);
        }
        if ('retentionDays' in patch.backupSchedule && (!Number.isInteger(retentionDays) || (retentionDays as number) < 1)) {
          throw new Error('backupSchedule.retentionDays must be a positive integer.');
        }
      }
      if (patch.notifications?.eventTypes) {
        for (const [key, channels] of Object.entries(patch.notifications.eventTypes)) {
          if (!KNOWN_EVENT_TYPES.has(key)) {
            throw new Error(`Unknown notification event type "${key}".`);
          }
          if (typeof channels !== 'object' || channels === null) {
            throw new Error(`notifications.eventTypes.${key} must be an object with a webui boolean.`);
          }
          const { webui } = channels as Record<string, unknown>;
          if ('webui' in channels && typeof webui !== 'boolean') {
            throw new Error(`notifications.eventTypes.${key}.webui must be a boolean.`);
          }
        }
      }
      if (patch.tempAlerts) {
        const { cpuWarnAboveCelsius, diskWarnAboveCelsius } = patch.tempAlerts;
        const isValidThreshold = (v: unknown) => typeof v === 'number' && Number.isFinite(v) && v >= 0 && v <= 100;
        if ('cpuWarnAboveCelsius' in patch.tempAlerts && !isValidThreshold(cpuWarnAboveCelsius)) {
          throw new Error('tempAlerts.cpuWarnAboveCelsius must be a number 0-100.');
        }
        if ('diskWarnAboveCelsius' in patch.tempAlerts && !isValidThreshold(diskWarnAboveCelsius)) {
          throw new Error('tempAlerts.diskWarnAboveCelsius must be a number 0-100.');
        }
      }
      if ('retention' in patch) {
        if (!patch.retention || typeof patch.retention !== 'object' || Array.isArray(patch.retention)) {
          throw new Error('retention must be an object.');
        }
        for (const key of ['metricsDays', 'activityDays', 'systemLogDays'] as const) {
          if (key in patch.retention && (!Number.isSafeInteger(patch.retention[key]) || (patch.retention[key] as number) < 1)) {
            throw new Error(`retention.${key} must be a positive integer number of days.`);
          }
        }
        if ('systemLogMaxUseBytes' in patch.retention && patch.retention.systemLogMaxUseBytes !== null &&
          (!Number.isSafeInteger(patch.retention.systemLogMaxUseBytes) || (patch.retention.systemLogMaxUseBytes as number) < 1)) {
          throw new Error('retention.systemLogMaxUseBytes must be a positive safe integer number of bytes or null.');
        }
      }
      const updated = await store.update(patch);
      if ('retention' in patch) await retention.apply();
      if ('minFreeSpaceGb' in patch || 'moveOnEnospc' in patch) {
        // Both are mergerfs mount options and only take effect on (re)mount.
        await shares.remountAll();
        if ('minFreeSpaceGb' in patch) activity.log(`Minimum free space set to ${patch.minFreeSpaceGb} GB`, 'blue').catch(() => {});
        if ('moveOnEnospc' in patch) activity.log(patch.moveOnEnospc ? 'Move on ENOSPC enabled' : 'Move on ENOSPC disabled', patch.moveOnEnospc ? 'green' : 'red').catch(() => {});
      }
      if ('spinDownTimeoutMinutes' in patch) {
        // Best-effort, same as array-start/boot-time reapplication (see routes/array.ts,
        // index.ts) - a disk not responding to hdparm shouldn't fail the whole settings save.
        await applySpinDownTimeout(nmd, patch.spinDownTimeoutMinutes).catch(() => {});
        activity.log(patch.spinDownTimeoutMinutes > 0 ? `Idle spin-down set to ${patch.spinDownTimeoutMinutes} min` : 'Idle spin-down disabled', 'blue').catch(() => {});
      }
      res.json(updated);
    } catch (err) {
      res.status(502).json({ error: (err as Error).message });
    }
  });

  return router;
}

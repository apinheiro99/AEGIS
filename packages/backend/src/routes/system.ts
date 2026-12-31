import { randomUUID } from 'node:crypto';
import { copyFile, unlink } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { Router } from 'express';
import multer from 'multer';
import type { ActivityStore } from '../activity/store.js';
import { config } from '../config.js';
import { HttpError } from '../httpError.js';
import { NetRateTracker } from '../metrics/net.js';
import type { NmdClient } from '../nmd/client.js';
import type { MetricsService } from '../metrics/service.js';
import type { ShareService } from '../shares/index.js';
import { resolveConfigBackupPaths, streamConfigBackup } from '../system/backupStream.js';
import type { BackupScheduler } from '../system/backupScheduler.js';
import { categoryForMember, resolveBackupCategories, type BackupCategoryId } from '../system/backupCatalog.js';
import {
  buildRestorePreview,
  dropStagedRestore,
  getStagedRestore,
  getRestoreArrayState,
  listArchiveMembers,
  restoreArchiveMembers,
  stageRestoreFile,
  sweepStagedRestores,
} from '../system/configRestore.js';
import type { SystemStatsService } from '../system/service.js';
import { restartService, SERVICE_DEFS } from '../system/services.js';
import type { SettingsStore } from '../settings/store.js';
import type { UsersClient } from '../users/client.js';
import { restoreUsersExport, writeUsersExport } from '../users/backupExport.js';
import type { UsersRestoreResult } from '../users/types.js';

// Config backups are small text files plus the 4KB superblock, but a long-lived activity log or
// many shares' worth of config could add up - generous but bounded, matching the same "don't
// silently truncate, reject clearly" intent as array.ts's own superblock upload limit.
const restoreUpload = multer({ dest: os.tmpdir(), limits: { fileSize: 200 * 1024 * 1024 } });

export function systemRouter(
  system: SystemStatsService,
  nmd: NmdClient,
  activity: ActivityStore,
  backupScheduler: BackupScheduler,
  metrics: MetricsService,
  settingsStore: SettingsStore,
  users: UsersClient,
  shares: ShareService,
): Router {
  const router = Router();

  router.get('/system', (_req, res) => {
    res.json(system.getStats());
  });

  // Own NetRateTracker instance, independent of the 60s history sampler's (see metrics/sampler.ts)
  // - the History page's Live mode polls this every 3s while open, so it needs its own delta
  // cadence rather than sharing/perturbing the sampler's. Stateless per request otherwise: no DB
  // writes, just a read of /proc/net/dev and a diff against the last call.
  const liveNetRate = new NetRateTracker();
  router.get('/system/net-live', async (_req, res) => {
    const rate = await liveNetRate.sample();
    res.json(rate ?? { rxKbS: null, txKbS: null });
  });

  router.get('/system/boot-disk/backup/config', async (_req, res) => {
    try {
      metrics.checkpointForBackup();
      await writeUsersExport(users, config.usersExportPath);
      const existing = await resolveConfigBackupPaths(nmd, settingsStore);
      if (existing.length === 0) {
        throw new HttpError(400, 'No NonRAID config files were found to back up.');
      }
      streamConfigBackup(existing, res, activity);
    } catch (err) {
      if (err instanceof HttpError) {
        res.status(err.status).json({ error: err.message });
      } else {
        res.status(502).json({ error: (err as Error).message });
      }
    }
  });

  // Runs the exact same backup the schedule would, on demand, against the already-saved
  // destination directory in Settings -> Backups - save the destination there first. Distinct
  // from /system/boot-disk/backup/config above: that one streams a one-off download straight to
  // the browser and never touches the array; this one writes to the array like every scheduled
  // run, so it's covered by the same retention pruning.
  router.post('/system/backup/run-now', async (_req, res) => {
    try {
      const result = await backupScheduler.runNow();
      res.json(result);
    } catch (err) {
      res.status(400).json({ error: (err as Error).message });
    }
  });

  // Uploads a config backup archive (same format streamConfigBackup/writeConfigBackupToFile
  // produce) and lists what's in it - nothing is extracted here, same "preview reads only, commit
  // acts" shape as /array/import/preview. Flags which member (if any) is the array superblock and
  // whether restoring it is currently allowed: only when the array has nothing assigned yet (see
  // configRestore.ts's isArrayBlank doc comment) - restoring an already-configured array's
  // superblock from a raw file, with no disk-matching preview the way ImportArrayWizard has, is a
  // different and much riskier operation than this endpoint is meant for.
  router.post('/system/backup/restore/preview', restoreUpload.single('file'), async (req, res) => {
    sweepStagedRestores();
    const file = req.file;
    if (!file) {
      res.status(400).json({ error: 'No file uploaded.' });
      return;
    }
    try {
      const preview = await buildRestorePreview(nmd, settingsStore, file.path);
      const token = randomUUID();
      stageRestoreFile(token, file.path);
      res.json({ token, ...preview });
    } catch (err) {
      await unlink(file.path).catch(() => {});
      if (err instanceof HttpError) {
        res.status(err.status).json({ error: err.message });
      } else {
        res.status(502).json({ error: (err as Error).message });
      }
    }
  });

  // Lists what's already sitting at the configured Local Backups destination (Settings -> Local
  // Backups' own destination picker) - lets "Recover from a local backup" offer a pick-from-list
  // step instead of making the admin manually re-locate and re-upload a file their own browser
  // never had a reason to have a local copy of. `destDir: null` covers both "no destination
  // configured yet" and a destination picker (the 'array' mode) that can't resolve without a disk
  // slot saved - either way there's nothing to list, not an error.
  router.get('/system/backup/local/list', async (_req, res) => {
    try {
      res.json(await backupScheduler.listBackups());
    } catch (err) {
      res.status(502).json({ error: (err as Error).message });
    }
  });

  // Same preview shape and staging as the upload route above, sourced from a file already sitting
  // at the Local Backups destination instead of a fresh browser upload - `name` must be exactly
  // one of listBackups()'s own entries (backupScheduler.resolveBackupPath() enforces this, no
  // path traversal accepted). Copied into a private tmp location first, same reasoning as
  // array.ts's preview-from-path: /system/backup/restore/commit's cleanup unlinks the staged copy
  // when it's done, and that must never be the admin's own backup file.
  router.post('/system/backup/local/restore/preview', async (req, res) => {
    sweepStagedRestores();
    const name = typeof req.body?.name === 'string' ? req.body.name : '';
    if (!name) {
      res.status(400).json({ error: 'name is required.' });
      return;
    }
    let tmpPath: string | null = null;
    try {
      const sourcePath = await backupScheduler.resolveBackupPath(name);
      tmpPath = path.join(os.tmpdir(), `nonraid-restore-${randomUUID()}.tar.gz`);
      await copyFile(sourcePath, tmpPath);
      const preview = await buildRestorePreview(nmd, settingsStore, tmpPath);
      const token = randomUUID();
      stageRestoreFile(token, tmpPath);
      res.json({ token, ...preview });
    } catch (err) {
      if (tmpPath) await unlink(tmpPath).catch(() => {});
      if (err instanceof HttpError) {
        res.status(err.status).json({ error: err.message });
      } else {
        res.status(400).json({ error: (err as Error).message });
      }
    }
  });

  // Re-validates everything fresh against live state rather than trusting the preview response -
  // same discipline as /array/import/commit - since time may have passed (the array could have
  // been started, or gained a disk) between preview and this call.
  router.post('/system/backup/restore/commit', async (req, res) => {
    const token = typeof req.body?.token === 'string' ? req.body.token : '';
    const staged = token ? getStagedRestore(token) : undefined;
    if (!staged) {
      res.status(400).json({ error: 'This restore has expired or was already used - upload the file again.' });
      return;
    }
    try {
      const { arrayIsBlank, arrayStopped } = await getRestoreArrayState(nmd);
      if (!arrayStopped) {
        throw new HttpError(400, 'Stop the array before restoring config.');
      }

      const members = await listArchiveMembers(staged.filePath);
      const superblockPath = await nmd.getSuperblockPath();
      const superblockMember = superblockPath.replace(/^\//, '');
      // includeAppdata always on here, matching buildRestorePreview() - see its own doc comment
      // for why an appdata member with no matching category would otherwise never get restored.
      const categories = await resolveBackupCategories(nmd, settingsStore, true);

      // Missing/malformed `categories` means "everything" (the field didn't exist before this
      // selection feature - old clients, or a plain re-POST of a preview response, still restore
      // the full archive rather than silently restoring nothing).
      const requestedCategories = Array.isArray(req.body?.categories) ? (req.body.categories as unknown[]) : null;
      const selected: Set<BackupCategoryId> = requestedCategories
        ? new Set(requestedCategories.filter((c): c is BackupCategoryId => categories.some((cat) => cat.id === c)))
        : new Set(categories.map((c) => c.id));

      const toRestore = members.filter((m) => {
        if (m === superblockMember && !arrayIsBlank) return false; // the existing safety gate, independent of selection
        const cat = categoryForMember(m, categories);
        return cat !== null && selected.has(cat);
      });
      const skippedSuperblock = members.includes(superblockMember) && !arrayIsBlank;
      // restoreArchiveMembers() itself drops bare directory members before extracting (see its own
      // doc comment) - mirrored here so the reported count matches what was actually written, not
      // what was merely requested.
      const restoredCount = toRestore.filter((m) => !m.endsWith('/')).length;

      await restoreArchiveMembers(staged.filePath, toRestore);
      dropStagedRestore(token);
      await unlink(staged.filePath).catch(() => {});

      // The archived metrics.db is a complete, checkpointed snapshot on its own (see
      // MetricsService.checkpointForBackup) - but the *current* database this just overwrote may
      // still have its own -wal/-shm sidecars sitting next to it from live activity since the last
      // checkpoint. Left in place, SQLite would try to replay that leftover WAL against the freshly
      // restored (unrelated) .db file the next time it's opened, misapplying old transactions onto
      // data from a different point in time entirely. Only the restored .db file itself should be
      // trusted going forward - AEGIS's own restart (part of Restart Services) is what
      // actually reopens the connection and needs these gone before that happens.
      const graphHistoryMember = config.metricsDbPath.replace(/^\//, '');
      if (toRestore.includes(graphHistoryMember)) {
        await unlink(`${config.metricsDbPath}-wal`).catch(() => {});
        await unlink(`${config.metricsDbPath}-shm`).catch(() => {});
      }

      // restoreArchiveMembers() only writes the file - the already-running kernel module has no
      // way to know its superblock file changed underneath it (confirmed live: the array stayed
      // reporting blank, and the onboarding wizard kept bouncing back to its very first screen,
      // no matter how many times status was re-fetched, since that was genuinely accurate live
      // driver state, not stale frontend data). Only needed when the superblock was actually
      // restored (skippedSuperblock covers "wasn't in the archive" and "already had disks" both);
      // a reload failure doesn't undo the file restore, so it's reported alongside success rather
      // than turned into a 502 - the files are safely on disk either way, only the running
      // module's own state needs a retry (or a reboot) to catch up.
      const superblockRestored = toRestore.includes(superblockMember);
      let superblockReloadError: string | null = null;
      if (superblockRestored) {
        // Defensive: the array is already not STARTED, but a disk filesystem may still be mounted.
        try {
          await shares.unmountAll().catch(() => {});
          await nmd.unmountDisks();
          await nmd.reloadModuleAndImport();
        } catch (err) {
          superblockReloadError = (err as Error).message;
        }
      }

      // restoreArchiveMembers() only wrote the snapshot file itself back to usersExportPath - this
      // is the follow-up materialization step (same "file restore, then a real action" shape as
      // the superblock reload above), recreating whatever managed users/groups are missing on this
      // host. Best-effort per account (see UsersClient.restoreSnapshot()'s own doc comment) - a
      // failure here doesn't undo anything else this restore already did.
      const usersExportMember = config.usersExportPath.replace(/^\//, '');
      let usersRestoreResult: UsersRestoreResult | null = null;
      let usersRestoreError: string | null = null;
      if (toRestore.includes(usersExportMember)) {
        try {
          usersRestoreResult = await restoreUsersExport(users, config.usersExportPath);
        } catch (err) {
          usersRestoreError = (err as Error).message;
        }
      }

      const text = `Config restored (${restoredCount} item${restoredCount === 1 ? '' : 's'}${skippedSuperblock ? ', array superblock skipped - array already has disks assigned' : ''})`;
      activity.log(text, 'blue').catch(() => {});
      if (superblockReloadError) {
        activity.log(`Config restore's superblock reload failed: ${superblockReloadError}`, 'red').catch(() => {});
      }
      if (usersRestoreResult) {
        activity.log(`Restored users/groups: ${usersRestoreResult.usersCreated.length} user(s), ${usersRestoreResult.groupsCreated.length} group(s) created`, 'blue').catch(() => {});
      }
      if (usersRestoreError) {
        activity.log(`Config restore's users/groups recreation failed: ${usersRestoreError}`, 'red').catch(() => {});
      }

      res.json({ restoredCount, skippedSuperblock, superblockReloadError, usersRestoreResult, usersRestoreError });
    } catch (err) {
      const message = err instanceof HttpError ? err.message : (err as Error).message;
      activity.log(`Config restore failed: ${message}`, 'red').catch(() => {});
      if (err instanceof HttpError) {
        res.status(err.status).json({ error: err.message });
      } else {
        res.status(502).json({ error: message });
      }
    }
  });

  // Manual retry for the reload restoreArchiveMembers's superblock member above already attempts
  // automatically - same operation, exposed on its own so a failed auto-reload (or any other case
  // where the superblock file on disk changed without the running module knowing, e.g. this route
  // itself only ever half-succeeding earlier) can be retried without redoing the whole restore.
  router.post('/system/reload-driver', async (_req, res) => {
    try {
      await shares.unmountAll().catch(() => {});
      await nmd.unmountDisks();
      const result = await nmd.reloadModuleAndImport();
      activity.log(`Driver reloaded, ${result.importedCount} disk(s) re-imported`, 'blue').catch(() => {});
      res.json({ result });
    } catch (err) {
      const message = (err as Error).message;
      activity.log(`Driver reload failed: ${message}`, 'red').catch(() => {});
      res.status(502).json({ error: message });
    }
  });

  // The config-restore result screen's single "make everything take effect" action - SMB, NFS,
  // driver reload, and AEGIS itself, instead of four separate buttons for
  // what's really one "apply what was just restored" step. Order matters: SMB/NFS/driver
  // run first so their own outcomes can still be reported in this response; the webui restart runs
  // last (self-exit, same pattern as /services/webui/restart) since it drops this connection. Each
  // step is independent and best-effort - one failing doesn't skip the rest, since e.g. a driver
  // reload failure shouldn't leave Samba serving a stale smb.conf just because it ran second.
  router.post('/system/restart-services', async (req, res) => {
    const runStep = async (label: string, step: () => Promise<string>): Promise<{ ok: boolean; message: string }> => {
      try {
        const message = await step();
        activity.log(message, 'blue').catch(() => {});
        return { ok: true, message };
      } catch (err) {
        const message = (err as Error).message;
        activity.log(`${label} failed: ${message}`, 'red').catch(() => {});
        return { ok: false, message };
      }
    };

    const smb = await runStep('SMB restart', async () => {
      const def = SERVICE_DEFS.find((d) => d.id === 'smb')!;
      await restartService(def);
      return 'SMB restarted';
    });
    const nfs = await runStep('NFS restart', async () => {
      const def = SERVICE_DEFS.find((d) => d.id === 'nfs')!;
      await restartService(def);
      return 'NFS restarted';
    });
    const driverReload = await runStep('Driver reload', async () => {
      await shares.unmountAll().catch(() => {});
      await nmd.unmountDisks();
      const result = await nmd.reloadModuleAndImport();
      return `Driver reloaded, ${result.importedCount} disk(s) re-imported`;
    });

    activity.log('Restarting AEGIS backend', 'amber').catch(() => {});
    res.json({
      smb,
      nfs,
      driverReload,
      message: 'Restarting AEGIS - this page will reconnect automatically in a few seconds.',
    });
    // Same self-exit pattern as /services/webui/restart: this unit's own Restart=on-failure
    // brings it back, and routing through `systemctl restart` here would just get killed by
    // systemd's stop phase before it could ever reach the start phase.
    res.on('finish', () => {
      setTimeout(() => process.exit(1), 200);
    });
  });

  return router;
}

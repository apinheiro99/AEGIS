import { readFileSync } from 'node:fs';
import cors from 'cors';
import express from 'express';
import { existsSync } from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { ActivityStore, ActivityWatcher } from './activity/index.js';
import { AuthService, AuthStore, requireAuth, resolveTrustProxyValue } from './auth/index.js';
import { config } from './config.js';
import { DiskQueueService } from './diskQueue/service.js';
import { EmptyDiskService } from './emptyDisk/index.js';
import { MetricsSampler, MetricsService, openMetricsDb } from './metrics/index.js';
import { createNmdClient } from './nmd/index.js';
import { ParityScheduler } from './parity/index.js';
import { activityRouter } from './routes/activity.js';
import { arrayRouter } from './routes/array.js';
import { authRouter } from './routes/auth.js';
import { diskQueueRouter } from './routes/diskQueue.js';
import { disksRouter } from './routes/disks.js';
import { emptyDiskRouter } from './routes/emptyDisk.js';
import { logsRouter } from './routes/logs.js';
import { metricsRouter } from './routes/metrics.js';
import { parityRouter } from './routes/parity.js';
import { servicesRouter } from './routes/services.js';
import { settingsRouter } from './routes/settings.js';
import { sharesRouter } from './routes/shares.js';
import { smartRouter } from './routes/smart.js';
import { statusRouter } from './routes/status.js';
import { systemRouter } from './routes/system.js';
import { recoverInterruptedConfigRestore } from './system/configRestore.js';
import { updateRouter } from './routes/update.js';
import { UpdateScheduler } from './update/scheduler.js';
import { usersRouter } from './routes/users.js';
import { SettingsStore } from './settings/index.js';
import { createShareApplier, ShareAccessStore, ShareService, ShareStore } from './shares/index.js';
import { createSmartClient, SmartService } from './smart/index.js';
import { BackupScheduler } from './system/backupScheduler.js';
import { applySpinDownTimeout } from './system/hdIdle.js';
import { JournalRetentionService } from './system/journalRetention.js';
import { RetentionService } from './system/retention.js';
import { SystemStatsService } from './system/service.js';
import { installShutdownHook } from './system/shutdownHook.js';
import { createUsersClient, UsersService } from './users/index.js';

async function main() {
  await recoverInterruptedConfigRestore();
  const nmd = createNmdClient();
  const smart = new SmartService(createSmartClient());
  const activity = new ActivityStore();
  const settingsStore = new SettingsStore();
  // shares/shareStore/etc. are constructed here, ahead of their other former call site further
  // down, purely so DiskQueueService can take a real ShareService - its own add-disk flow needs
  // shares.unmountAll() before stopping the array.
  const shareApplier = createShareApplier();
  const shareStore = new ShareStore();
  const shareAccessStore = new ShareAccessStore();
  const shares = new ShareService(shareStore, shareApplier, nmd, shareAccessStore, activity, settingsStore);
  const diskQueue = new DiskQueueService(nmd, activity, shares);
  new ActivityWatcher(nmd, smart, activity, settingsStore);
  new ParityScheduler(nmd, settingsStore, activity);
  // Unmounts shares on SIGTERM/SIGINT so nonraid.service's own ExecStop (which only knows about
  // the raw array disks, not this app's mergerfs/bind-mount share layer on top of them) can
  // actually stop the array cleanly on a real host reboot - see shutdownHook.ts's doc comment for
  // the full chain from a left-mounted share to a forced parity check on next boot.
  installShutdownHook({ shares });
  const metrics = new MetricsService(openMetricsDb());
  const retention = new RetentionService(settingsStore, metrics, activity, new JournalRetentionService());
  const usersClient = createUsersClient();
  const backupScheduler = new BackupScheduler(nmd, settingsStore, activity, metrics, usersClient);
  const authStore = new AuthStore();
  const authService = new AuthService(authStore);
  await authStore.get(); // fail fast at boot on a corrupt auth.json
  new UpdateScheduler(activity, settingsStore);
  if (config.serveFrontend && !existsSync(path.join(config.frontendDistPath, 'index.html'))) {
    throw new Error(`serveFrontend is true but no index.html at ${config.frontendDistPath} - did the frontend build run?`);
  }
  const emptyDisk = new EmptyDiskService(nmd, shareStore);
  const system = new SystemStatsService(smart);
  const users = new UsersService(usersClient, shareAccessStore, shareStore, shares, activity);

  void diskQueue.recover().catch(err => console.error('Disk queue recovery failed:', err));
  new MetricsSampler(metrics, system, nmd, smart).start();

  // The driver has no readback for write method (see nmd/client.ts), so on a
  // fresh backend start (independent of whether the array/driver itself was
  // just started), reapply whatever was last persisted - best-effort, since
  // the array might not be started yet, in which case there's nothing to
  // apply until /array/start does it.
  const persistedSettings = await settingsStore.get();
  retention.start();
  if (persistedSettings.turboWrite) {
    await nmd.setWriteMethod(true).catch(() => {});
  }
  // hdparm -S works directly on the block device regardless of array state, unlike setWriteMethod
  // - reapply unconditionally (applySpinDownTimeout already skips disks with no real device).
  if (persistedSettings.spinDownTimeoutMinutes > 0) {
    await applySpinDownTimeout(nmd, persistedSettings.spinDownTimeoutMinutes).catch(() => {});
  }

  // Either source enables it - lets a deployment force this on via the TRUST_PROXY env var
  // without touching the UI, while still letting the UI toggle (routes/settings.ts) turn it on/off live.
  if (persistedSettings.trustProxy) {
    config.trustProxy = true;
  }


  // Share mounts live in the OS mount table, not shares.json, so a real reboot (or a genuine array
  // stop/start) leaves /mnt/user/<name> an empty leftover directory until this reapplies them.
  // skipAlreadyMounted leaves an already-mounted share alone rather than tearing it down and
  // rebuilding it for nothing on a plain webui-only restart, where the mergerfs mount underneath
  // it never actually went anywhere - see ShareService.remountAll's own doc comment. Best-effort:
  // never block startup on one share's mount failing.
  await shares.remountAll({ skipAlreadyMounted: true });

  // nonraid.service never fails its unit even if nmdctl did (#10) - give startArray()'s own
  // recovery a chance here, since nothing else calls it at boot.
  const bootStatus = await nmd.getStatus().catch(() => null);
  if (bootStatus && bootStatus.array.state !== 'STARTED') {
    try {
      await nmd.startArray();
      activity.log('Array did not start automatically at boot - recovered it now.', 'amber', 'arrayStarted').catch(() => {});
    } catch {
      // best-effort - never block startup; the array state itself is visible in the UI
    }
  }

  const app = express();
  // Only set when config.trustProxy is explicitly opted into (see its doc comment in config.ts) -
  // makes req.secure/req.hostname/req.ip trust X-Forwarded-Proto/Host/For, which cookies.ts
  // relies on via requestOrigin.ts to auto-detect HTTPS behind a reverse proxy. When a
  // specific trusted proxy address is configured (Settings > Security), only requests actually
  // arriving via that address get their forwarded headers honored - address left blank falls back
  // to trusting every hop, same as before this existed. A resolution failure at boot (bad
  // hostname, DNS unavailable) falls open to blanket trust rather than crashing - same
  // "misconfiguration shouldn't brick the NAS" reasoning as the startup fallbacks above.
  if (config.trustProxy) {
    try {
      app.set('trust proxy', (await resolveTrustProxyValue(persistedSettings.trustProxyAddress)) ?? true);
    } catch (err) {
      console.error(`Trusted proxy address could not be resolved (${(err as Error).message}) - trusting any hop instead. Fix it in Settings > Security.`);
      app.set('trust proxy', true);
    }
  }
  app.use(cors({ origin: config.corsOrigin, credentials: true }));
  app.use(express.json());

  // Written next to the installed application by the installer; absent in development.
  const installed = (file: string): string => {
    try {
      return readFileSync(new URL(`../../${file}`, import.meta.url), 'utf8').trim();
    } catch {
      return '';
    }
  };
  const running = { commit: installed('current.sha'), release: installed('release') };
  app.get('/api/health', (_req, res) => {
    res.json({ ok: true, ...running });
  });

  // Auth routes handle their own access rules (setup/login/status/logout are
  // public by design, password-change checks the session itself) - mounted
  // before the gate below so none of them get blocked by it.
  app.use('/api', authRouter(authService, activity));

  // Production deployment shape (see tools/systemd/aegis.service):
  // this backend also serves the frontend's built static bundle and falls
  // back to index.html for client-side routes, so a logged-out browser can
  // still load the app shell (whose own JS renders the Login/Setup screen)
  // instead of getting a raw 401 on first load or on a hard refresh of a
  // route like /disks. Must stay before the requireAuth gate below for
  // exactly that reason. Both handlers are bare app.use()/app.get() with no
  // path scoping of their own, so they'd otherwise see every request
  // including ones meant for the /api/* routers mounted after the gate -
  // isApiPath keeps this scoped to non-API paths only. Relies on
  // express.static's default { fallthrough: true }; if that's ever
  // overridden, a missing static file 404s directly instead of falling
  // through to the SPA route below.
  if (config.serveFrontend) {
    const isApiPath = (req: express.Request): boolean => req.path === '/api' || req.path.startsWith('/api/');
    app.use((req, res, next) => {
      if (isApiPath(req)) return next();
      express.static(config.frontendDistPath)(req, res, next);
    });
    app.get('*', (req, res, next) => {
      if (isApiPath(req)) return next();
      res.sendFile(path.join(config.frontendDistPath, 'index.html'));
    });
  }

  // Everything mounted after this point requires a valid session.
  app.use(requireAuth(authService));

  app.use('/api', statusRouter(nmd));
  app.use('/api', arrayRouter(nmd, settingsStore, activity, shares));
  app.use('/api', parityRouter(nmd, activity));
  app.use('/api', settingsRouter(settingsStore, nmd, activity, shares, app, retention));
  app.use('/api', disksRouter(nmd, smart, activity, settingsStore, diskQueue));
  app.use('/api', emptyDiskRouter(emptyDisk, activity, nmd, shares));
  app.use('/api', diskQueueRouter(diskQueue, nmd));
  app.use('/api', logsRouter());
  app.use('/api', metricsRouter(metrics));
  app.use('/api', smartRouter(nmd, smart, system));
  app.use('/api', sharesRouter(shares));
  app.use('/api', systemRouter(system, nmd, activity, backupScheduler, metrics, settingsStore, usersClient, shares));
  app.use('/api', updateRouter(activity, nmd));
  app.use('/api', servicesRouter(activity));
  app.use('/api', usersRouter(users));
  app.use('/api', activityRouter(activity));
  const server = http.createServer(app);
  const listenPort = config.httpPort;
  server.listen(listenPort, () => {
    console.log(`AEGIS backend listening on http://localhost:${listenPort}`);
  });
}

main().catch((err) => {
  console.error('Fatal startup error:', err);
  process.exit(1);
});

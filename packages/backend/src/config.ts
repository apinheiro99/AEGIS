import path from 'node:path';

// Every config value resolves env var (if set) > hardcoded fallback - no
// config file, just environment variables, so there's exactly one place
// (this file's fallbacks) and one override mechanism (the environment) to
// reason about.
function str(envName: string, fallback: string): string {
  const envVal = process.env[envName];
  return envVal !== undefined ? envVal : fallback;
}
function num(envName: string, fallback: number): number {
  const envVal = process.env[envName];
  return envVal !== undefined ? Number(envVal) : fallback;
}
function bool(envName: string, fallback: boolean): boolean {
  const envVal = process.env[envName];
  if (envVal === undefined) return fallback;
  return envVal === '1' || envVal.toLowerCase() === 'true';
}
function strArray(envName: string, fallback: string[]): string[] {
  const envVal = process.env[envName];
  if (envVal === undefined) return fallback;
  return envVal
    .split(',')
    .map((p) => p.trim())
    .filter(Boolean);
}

// See appsBindRoots below - resolved once, ahead of the object literal, so
// both its own field and appsBindRoots's cross-key fallback can reuse the one
// already-resolved value instead of re-running the env lookup twice.
const shareMountRoot = str('SHARE_MOUNT_ROOT', '/mnt/user');

export const config = {
  // Standard HTTP port for the app process, typically reached through an external TLS proxy.
  httpPort: num('HTTP_PORT', 80),
  corsOrigin: str('CORS_ORIGIN', 'http://localhost:5183'),
  // When true, this backend also serves the frontend's built static files
  // (and falls back to index.html for client-side routes) from this same
  // Express instance - the production deployment shape, see
  // tools/systemd/aegis.service. Must stay false for today's dev
  // setup, where Vite's own dev server serves the frontend separately on
  // its own origin/port (see corsOrigin above).
  serveFrontend: bool('SERVE_FRONTEND', false),
  // Only enable when a reverse proxy is the *sole* way to reach this backend (it's firewalled off
  // from any other direct access) and that proxy always sets/overwrites X-Forwarded-Proto/Host/For
  // itself - otherwise a direct client could spoof those headers to fake an HTTPS connection or
  // dodge IP-based rate limiting. When true, Express trusts them (see index.ts's app.set('trust
  // proxy', ...)), which lets cookieSecure below be derived from the
  // real request instead of requiring COOKIE_SECURE to be set by
  // hand - see requestOrigin.ts.
  trustProxy: bool('TRUST_PROXY', false),
  // Absolute path to the frontend's built dist/ output (`npm run build` at
  // the repo root - Vite's default outDir, see vite.config.ts). Only read
  // when serveFrontend is true.
  frontendDistPath: str('FRONTEND_DIST_PATH', path.join(process.cwd(), 'frontend-dist')),
  // Single admin account - see backend/src/auth/.
  authConfigPath: str('AUTH_CONFIG_PATH', path.join(process.cwd(), 'data', 'auth.json')),
  // Set when TLS terminates upstream and Express is not configured to trust that proxy.
  // With trustProxy enabled, requestOrigin derives transport security per request.
  cookieSecure: bool('COOKIE_SECURE', false),
  sessionTtlMs: num('SESSION_TTL_MS', 30 * 24 * 60 * 60 * 1000),
  loginRateLimitWindowMs: num('LOGIN_RATE_LIMIT_WINDOW_MS', 15 * 60 * 1000),
  loginRateLimitMax: num('LOGIN_RATE_LIMIT_MAX', 10),
  reauthRateLimitWindowMs: num('REAUTH_RATE_LIMIT_WINDOW_MS', 15 * 60 * 1000),
  reauthRateLimitMax: num('REAUTH_RATE_LIMIT_MAX', 10),
  nmdBin: str('NMD_BIN', 'nmdctl'),
  nmdTimeoutMs: num('NMD_TIMEOUT_MS', 15_000),
  // nmdctl's own `unassign` has an unconditional interactive confirm prompt with
  // no unattended bypass, so unassign writes this driver command directly instead
  // (see docs/manual-management.md in the main nonraid repo).
  nmdCmdPath: str('NMD_CMD_PATH', '/proc/nmdcmd'),
  smartctlBin: str('SMARTCTL_BIN', 'smartctl'),
  smartTimeoutMs: num('SMART_TIMEOUT_MS', 10_000),
  smartCacheTtlMs: num('SMART_CACHE_TTL_MS', 60_000),
  // Attribute/self-test reads are on-demand (a disk's detail panel open), not
  // polled continuously like temperature - short TTL so self-test progress
  // (see smart/service.ts) shows up promptly without hammering smartctl.
  smartAttributesCacheTtlMs: num('SMART_ATTRIBUTES_CACHE_TTL_MS', 4_000),
  // Spin up/down actions (backend/src/system/hdparm.ts) - not bundled with this project, same
  // "clear error if missing" treatment smartctlBin gets rather than a hard crash.
  hdparmBin: str('HDPARM_BIN', 'hdparm'),
  // Automatic idle-timeout spin-down (backend/src/system/hdIdle.ts) - deliberately not hdparm's
  // own ATA standby timer, see that file's own doc comment for why. Debian's hd-idle package
  // default paths/unit name - not bundled with this project either.
  hdIdleConfigPath: str('HD_IDLE_CONFIG_PATH', '/etc/default/hd-idle'),
  hdIdleServiceName: str('HD_IDLE_SERVICE_NAME', 'hd-idle'),
  sharesConfigPath: str('SHARES_CONFIG_PATH', path.join(process.cwd(), 'data', 'shares.json')),
  shareMountRoot,
  // Root for administrative path suggestions, independent of shareMountRoot above (that one is
  // the Shares subsystem's root for mounted share paths).
  browseRoot: str('BROWSE_ROOT', '/mnt'),
  browseDefaultPath: str('BROWSE_DEFAULT_PATH', '/mnt/user'),
  smbConfPath: str('SMB_CONF_PATH', '/etc/samba/smb.conf'),
  exportsPath: str('EXPORTS_PATH', '/etc/exports'),
  shareAccessConfigPath: str('SHARE_ACCESS_CONFIG_PATH', path.join(process.cwd(), 'data', 'share-access.json')),
  systemStatsIntervalMs: num('SYSTEM_STATS_INTERVAL_MS', 2_000),
  // Managed users/groups live in [start, end], so they're clearly distinguishable
  // from real host system accounts (never touches anything outside this range).
  // The upper bound matters as much as the lower one: 65534/65535 are the
  // classic reserved "nobody"/"nogroup"/overflow uid-gid values on Linux, and
  // an open-ended ">= start" check would wrongly treat those as app-managed.
  usersUidRangeStart: num('USERS_UID_RANGE_START', 20_000),
  usersUidRangeEnd: num('USERS_UID_RANGE_END', 59_999),
  usersTimeoutMs: num('USERS_TIMEOUT_MS', 15_000),
  usersShellPath: str('USERS_SHELL_PATH', '/usr/sbin/nologin'),
  // A JSON snapshot of this host's managed users/groups (+ each user's own /etc/shadow hash),
  // regenerated fresh right before every config backup run (see users/backupExport.ts) - never
  // read by anything else this app does live, purely a backup/restore staging file. Restoring it
  // (backupCatalog.ts's 'users' category) recreates whatever's missing via the same useradd/
  // groupadd primitives users/realClient.ts's own createUser()/createGroup() use, implanting the
  // shadow hash directly (chpasswd -e) rather than needing the original plaintext password back.
  usersExportPath: str('USERS_EXPORT_PATH', path.join(process.cwd(), 'data', 'users-export.json')),
  // Samba's own private password database (NTLM hashes for every smbpasswd-added account) - a
  // self-contained file only this app's own setSambaPassword()/deleteUser() ever write into, so
  // it's safe to restore wholesale (unlike /etc/passwd or /etc/shadow themselves, which a plain
  // whole-file restore would overwrite system accounts with, restoring this just replaces the SMB
  // credentials for exactly the accounts already in it). Samba still needs the matching Unix
  // account to exist to authenticate against an entry here, which is what the 'users' category's
  // exported snapshot above (recreated via UsersClient.restoreSnapshot()) is for.
  sambaPasswdPath: str('SAMBA_PASSWD_PATH', '/var/lib/samba/private/passdb.tdb'),
  // Host directories holding application data - what the "appdata" backup scope covers.
  // Host directories holding application data - what the "appdata" backup scope covers.
  appsBindRoots: strArray('APPS_BIND_ROOTS', [shareMountRoot]),
  // App-level settings with no home elsewhere (turbo write's *desired* state,
  // notification config) - see backend/src/settings/.
  settingsConfigPath: str('SETTINGS_CONFIG_PATH', path.join(process.cwd(), 'data', 'settings.json')),
  // Dashboard activity feed - see backend/src/activity/.
  diskQueueConfigPath: str('DISK_QUEUE_CONFIG_PATH', path.join(process.cwd(), 'data', 'disk-queue.json')),
  activityConfigPath: str('ACTIVITY_CONFIG_PATH', path.join(process.cwd(), 'data', 'activity.json')),
  // How often the background watcher (backend/src/activity/watcher.ts) polls
  // for passive state changes (parity check completing on its own, a disk
  // erroring out, a SMART health check failing) worth logging on its own.
  activityWatcherIntervalMs: num('ACTIVITY_WATCHER_INTERVAL_MS', 30_000),
  // How often the weekly/monthly background schedulers (ParityScheduler,
  // BackupScheduler) check their stored schedule against the current time.
  // A 1-minute tick is plenty for an hour-granularity schedule - no cron
  // dependency needed for either.
  schedulerTickIntervalMs: num('SCHEDULER_TICK_INTERVAL_MS', 60_000),
  // First-party history (History page) - see backend/src/metrics/. Independent
  // of the live-UI poll intervals above: those are for "what's happening right
  // now", this is "what happened over time", sampled far less often on purpose.
  metricsDbPath: str('METRICS_DB_PATH', path.join(process.cwd(), 'data', 'metrics.db')),
  metricsSampleIntervalMs: num('METRICS_SAMPLE_INTERVAL_MS', 60_000),
  metricsRetentionDays: num('METRICS_RETENTION_DAYS', 30),
  journaldRetentionDropInPath: str('JOURNALD_RETENTION_DROP_IN_PATH', '/etc/systemd/journald.conf.d/60-aegis-retention.conf'),
  // Array/pool data ownership (see shares/applier/realApplier.ts's mountShare(),
  // and writeSmbBlock()/writeExportsBlock()'s force
  // user/group and anonuid/anongid) - the classic linuxserver.io nobody:users
  // (99:100) convention. Named "user" rather than "nobody" here since Debian's own nobody
  // account is a fixed uid 65534, not 99 - that name's already taken, so this app
  // provisions its own account for the 99 slot instead (see tools/install-webui.sh).
  // The numeric uid/gid are kept alongside the names since NFS's anonuid/anongid
  // export options only accept numbers, not account names.
  arrayDataOwner: 'user',
  arrayDataGroup: 'users',
  arrayDataUid: 99,
  arrayDataGid: 100,
  // How often UpdateScheduler re-checks GitHub for a newer tagged release of nonraid/AEGIS
  // (see update/service.ts) - a git ls-remote per component, not worth doing anywhere near as
  // often as the minute-granularity schedulers above; once a day is plenty for something a human
  // finds out about via a notification, not a live status they're staring at.
  updateSchedulerTickIntervalMs: num('UPDATE_SCHEDULER_TICK_INTERVAL_MS', 24 * 60 * 60 * 1000),
  // Packaged atomic release installer invoked by the manual AEGIS update path.
  updateInstallScriptPath: str('UPDATE_INSTALL_SCRIPT_PATH', '/opt/aegis/tools/ci/install-release.sh'),
  // Release marker written by the atomic installer after a GitLab-tagged package is activated.
  aegisReleasePath: str('AEGIS_RELEASE_PATH', '/opt/aegis/release'),
};

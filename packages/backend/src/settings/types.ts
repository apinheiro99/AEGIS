import type { NotificationChannelToggle, NotificationEventType } from './notificationCatalog.js';

export interface NotificationSettings {
  // Per-event opt-in - see notificationCatalog.ts for the full event list, severities and defaults.
  eventTypes: Record<NotificationEventType, NotificationChannelToggle>;
}

export interface RecurringSchedule {
  enabled: boolean;
  frequency: 'daily' | 'weekly' | 'monthly' | 'cron';
  dayOfWeek: number; // 0 (Sun) - 6 (Sat), server local time - used when frequency is 'weekly'
  // 1-28 rather than 1-31: every month has at least 28 days, so this sidesteps
  // "the 30th doesn't exist in February" without needing month-length logic.
  dayOfMonth: number; // 1-28, server local time - used when frequency is 'monthly'
  hour: number; // 0-23, server local time - the only field that matters when frequency is 'daily'
  // Standard 5-field cron ("minute hour day month weekday") - only meaningful when frequency is
  // 'cron'; '' otherwise. Shared onto every RecurringSchedule (rather than only BackupSchedule)
  // so the same shape/matcher (cronMatch.ts) works for the remote sync jobs' own per-job schedule
  // too - the parity schedule just never offers the 'cron' option in their own UI.
  cronExpression: string;
}

export type ParitySchedule = RecurringSchedule;

// What a backup covers: configuration only, or configuration plus appdata.
export type BackupScope = 'config' | 'configAppdata';

// resolveBackupDestDir() (system/backupDestination.ts) turns this into the actual absolute path
// BackupScheduler writes into.
export interface BackupDestination {
  mode: 'boot' | 'array' | 'custom';
  diskSlot: number | null; // meaningful only when mode === 'array'
  customPath: string; // meaningful only when mode === 'custom'
}

export interface BackupSchedule extends RecurringSchedule {
  scope: BackupScope;
  destination: BackupDestination;
  retentionDays: number; // age-based expiration after a successful backup
}

export interface TempAlertSettings {
  // Separate CPU/disk thresholds - disks and CPU packages run at genuinely different normal
  // temperatures, so one shared number meant either nuisance-tripping on the CPU or never
  // catching a hot disk. No RAM threshold: this host has no memory temperature sensor at all
  // (only CPU hwmon drivers and per-disk SMART are read anywhere in this app - see cpuTemp.ts
  // and smart/service.ts), so there's nothing to compare a RAM threshold against.
  cpuWarnAboveCelsius: number;
  diskWarnAboveCelsius: number;
  // Whether this actually notifies is controlled by notifications.eventTypes.tempAlert (see
  // notificationCatalog.ts) - deliberately no separate enabled flag here: temperature watching
  // itself always runs, same as every other monitored condition in this app, and the catalog
  // toggle is the one on/off switch users see.
}

// Tracks whether the first-run setup wizard (src/components/onboarding) has been dismissed or
// completed - a single flag rather than a per-step record, since resume position is always
// derived live from the array's actual state (see OnboardingWizard's deriveStartStep()), not
// stored here. Server-side rather than localStorage: this is a single-admin-account app, so
// "has this install been onboarded" is a property of the install, not the browser - it should
// stay resolved the same way from any device that logs in.
export interface OnboardingSettings {
  dismissed: boolean;
}

export interface RetentionSettings {
  metricsDays: number;
  activityDays: number;
  systemLogDays: number;
  /** null leaves systemd's existing persistent journal size policy in force. */
  systemLogMaxUseBytes: number | null;
}

export interface AppSettings {
  // Clock display in the header - purely a formatting preference, doesn't affect any stored
  // timestamp (those stay server-local time throughout, same as every RecurringSchedule's hour).
  timeFormat: '12h' | '24h';
  // Desired state for the array's write method (nmdctl's md_write_method /
  // "turbo write") - see nmd/client.ts's setWriteMethod doc comment for why
  // this has to be persisted here rather than read back from the driver.
  turboWrite: boolean;
  // Mirrors config.trustProxy (see its doc comment) - either one being true enables it (a
  // TRUST_PROXY env var can still force it on without touching the UI). Applied live
  // via app.set('trust proxy', ...) in routes/settings.ts's PUT handler, no restart needed -
  // Express re-reads this setting on every request.
  trustProxy: boolean;
  // Which upstream hop actually gets its X-Forwarded-* headers trusted - IPs/CIDR ranges/the
  // named subnet keywords Express's trust-proxy setting understands, or a hostname (resolved to
  // its current IP at apply time, see auth/trustProxy.ts), comma/space-separated for more than
  // one. Empty string (the default) falls back to trusting every hop, same as trustProxy always
  // has - this only narrows that once actually filled in.
  trustProxyAddress: string;
  notifications: NotificationSettings;
  // mergerfs's `minfreespace`, in MB, applied to every pooled share mount
  // (see shares/applier/realApplier.ts). mergerfs excludes any branch below
  // this threshold from create-policy consideration - its own default is
  // 4096 (4G), a sane margin on real multi-TB disks but one that silently
  // makes every branch ineligible (ENOSPC on every write) on small disks.
  minFreeSpaceGb: number;
  // mergerfs moveonenospc: when a write hits ENOSPC on the selected branch, mergerfs can move
  // the partially-written file to another eligible branch and continue instead of failing the
  // client write even though the pool still has free space elsewhere.
  moveOnEnospc: boolean;
  // ATA standby timeout for HDD array disks (parity + data), in minutes - 0 means never. Applied
  // via hdparm -S (system/hdparm.ts's applySpinDownTimeout), reapplied on save/array-start/boot
  // since the drive's own timer doesn't persist across a power cycle.
  spinDownTimeoutMinutes: number;
  // User-chosen nicknames, keyed by NmdDisk.disk_id (a udev Model_Serial-style string - the same
  // stable cross-reboot identity nmd/realClient.ts already uses for re-import matching), not by
  // slot/device - those change across device-letter churn and disk swaps. Unrelated to the
  // array-wide "Array label" setting below (nmdctl's own concept, more like a hostname).
  diskLabels: Record<string, string>;
  paritySchedule: ParitySchedule;
  backupSchedule: BackupSchedule;
  tempAlerts: TempAlertSettings;
  onboarding: OnboardingSettings;
  retention: RetentionSettings;
}

export type AppSettingsUpdate = Partial<{
  timeFormat: '12h' | '24h';
  turboWrite: boolean;
  trustProxy: boolean;
  trustProxyAddress: string;
  notifications: Partial<Omit<NotificationSettings, 'eventTypes'>> & {
    eventTypes?: Partial<Record<NotificationEventType, Partial<NotificationChannelToggle>>>;
  };
  minFreeSpaceGb: number;
  moveOnEnospc: boolean;
  spinDownTimeoutMinutes: number;
  // A key mapped to '' removes that disk's label - see mergeStringRecord() in store.ts.
  diskLabels: Partial<Record<string, string>>;
  paritySchedule: Partial<ParitySchedule>;
  backupSchedule: Partial<BackupSchedule>;
  tempAlerts: Partial<TempAlertSettings>;
  onboarding: Partial<OnboardingSettings>;
  retention: Partial<RetentionSettings>;
}>;

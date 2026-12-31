import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { config } from '../config.js';
import { DEFAULT_EVENT_TYPES, type NotificationChannelToggle, type NotificationEventType } from './notificationCatalog.js';
import type { AppSettings, AppSettingsUpdate } from './types.js';

// A per-key deep merge for eventTypes - a patch touching only one channel (e.g. { webui: false })
// must not blow away the other channel's already-persisted value, unlike a shallow top-level
// spread would do now that each value is an object instead of a bare boolean.
function mergeEventTypes(
  base: Record<NotificationEventType, NotificationChannelToggle>,
  patch: Partial<Record<NotificationEventType, Partial<NotificationChannelToggle>>> | undefined,
): Record<NotificationEventType, NotificationChannelToggle> {
  if (!patch) return { ...base };
  const merged = { ...base };
  for (const key of Object.keys(patch) as NotificationEventType[]) {
    merged[key] = { ...base[key], ...patch[key] };
  }
  return merged;
}

// Per-key merge for a flat string record (diskLabels) - same reasoning as mergeEventTypes above, a
// patch touching one key must not blow away every other already-persisted one. A patch value of ''
// removes that key's entry entirely, rather than persisting an empty-string value.
function mergeStringRecord(base: Record<string, string>, patch: Partial<Record<string, string>> | undefined): Record<string, string> {
  if (!patch) return { ...base };
  const merged = { ...base };
  for (const [key, value] of Object.entries(patch)) {
    if (!value) delete merged[key];
    else merged[key] = value;
  }
  return merged;
}

const DEFAULTS: AppSettings = {
  timeFormat: '12h',
  turboWrite: false,
  trustProxy: false,
  trustProxyAddress: '',
  notifications: { eventTypes: DEFAULT_EVENT_TYPES },
  minFreeSpaceGb: 4,
  moveOnEnospc: true,
  spinDownTimeoutMinutes: 0,
  diskLabels: {},
  paritySchedule: { enabled: false, frequency: 'weekly', dayOfWeek: 0, dayOfMonth: 1, hour: 2, cronExpression: '' },
  backupSchedule: {
    enabled: false,
    frequency: 'daily',
    dayOfWeek: 0,
    dayOfMonth: 1,
    hour: 3,
    cronExpression: '',
    scope: 'config',
    destination: { mode: 'custom', diskSlot: null, customPath: '' },
    retentionDays: 7,
  },
  tempAlerts: { cpuWarnAboveCelsius: 55, diskWarnAboveCelsius: 55 },
  onboarding: { dismissed: false },
  retention: {
    metricsDays: config.metricsRetentionDays,
    activityDays: 30,
    systemLogDays: 5,
    systemLogMaxUseBytes: null,
  },
};

// Keeps only the keys DEFAULTS knows, at every depth, so keys of removed features (from an older
// settings.json or a crafted PUT body) are never returned or written back. An empty object in
// DEFAULTS (diskLabels) is a free-form record and is kept as is.
function pickKnown<T>(shape: T, value: T): T {
  const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
  if (!isRecord(shape) || !isRecord(value) || Object.keys(shape).length === 0) return value;
  return Object.fromEntries(
    Object.keys(shape)
      .filter((key) => key in value)
      .map((key) => [key, pickKnown(shape[key], value[key])]),
  ) as T;
}

/**
 * Owns settings.json - mirrors shares/store.ts's pattern (in-memory cache,
 * writes serialized through one promise chain, atomic write-then-rename) for
 * the same reason: there's no external system that's authoritative for these
 * values, so this file is the only source of truth.
 */
export class SettingsStore {
  private cache: AppSettings | null = null;
  private writeQueue: Promise<void> = Promise.resolve();

  constructor(private filePath: string = config.settingsConfigPath) {}

  async get(): Promise<AppSettings> {
    const settings = await this.load();
    return {
      ...settings,
      notifications: { ...settings.notifications, eventTypes: { ...settings.notifications.eventTypes } },
      diskLabels: { ...settings.diskLabels },
      paritySchedule: { ...settings.paritySchedule },
      backupSchedule: { ...settings.backupSchedule },
      tempAlerts: { ...settings.tempAlerts },
      onboarding: { ...settings.onboarding },
      retention: { ...settings.retention },
    };
  }

  update(patch: AppSettingsUpdate): Promise<AppSettings> {
    this.writeQueue = this.writeQueue.then(async () => {
      const current = await this.load();
      const next: AppSettings = {
        ...current,
        ...patch,
        notifications: {
          ...current.notifications,
          ...patch.notifications,
          eventTypes: mergeEventTypes(current.notifications.eventTypes, patch.notifications?.eventTypes),
        },
        diskLabels: mergeStringRecord(current.diskLabels, patch.diskLabels),
        paritySchedule: { ...current.paritySchedule, ...patch.paritySchedule },
        backupSchedule: {
          ...current.backupSchedule,
          ...patch.backupSchedule,
          destination: { ...current.backupSchedule.destination, ...patch.backupSchedule?.destination },
        },
        tempAlerts: { ...current.tempAlerts, ...patch.tempAlerts },
        onboarding: { ...current.onboarding, ...patch.onboarding },
        retention: { ...current.retention, ...patch.retention },
      };
      await this.persistAtomic(pickKnown(DEFAULTS, next));
    });
    return this.writeQueue.then(() => this.get());
  }

  private async load(): Promise<AppSettings> {
    if (this.cache) return this.cache;
    try {
      const raw = await readFile(this.filePath, 'utf8');
      const parsed = JSON.parse(raw) as Partial<AppSettings>;
      // One-time migration from the pre-split shape ({ warnAboveCelsius, enabled }) - seed both
      // new thresholds from whatever single value was already configured, rather than silently
      // resetting an existing deployment back to the 55°C default.
      const legacyTempAlerts = parsed.tempAlerts as { warnAboveCelsius?: number } | undefined;
      const migratedTempAlerts =
        legacyTempAlerts && typeof legacyTempAlerts.warnAboveCelsius === 'number'
          ? { cpuWarnAboveCelsius: legacyTempAlerts.warnAboveCelsius, diskWarnAboveCelsius: legacyTempAlerts.warnAboveCelsius }
          : undefined;
      // One-time migration from the pre-restructure BackupSchedule shape (a bare `destDir: string`,
      // no `scope`/`destination`/`retainForever`) - an already-configured destination becomes the
      // equivalent 'custom' picker selection rather than silently resetting an existing install
      // back to an empty, unconfigured destination.
      const legacyBackupSchedule = parsed.backupSchedule as Partial<{ destDir: string }> | undefined;
      const migratedBackupDestination =
        typeof legacyBackupSchedule?.destDir === 'string' && legacyBackupSchedule.destDir
          ? { mode: 'custom' as const, diskSlot: null, customPath: legacyBackupSchedule.destDir }
          : undefined;
      const parsedBackupSchedule = parsed.backupSchedule;
      const parsedRetention = parsed.retention as Partial<AppSettings['retention']> | undefined;
      const retentionDays = (value: unknown, fallback: number) =>
        typeof value === 'number' && Number.isSafeInteger(value) && value > 0 ? value : fallback;
      const parsedSystemLogMaxUseBytes = parsedRetention?.systemLogMaxUseBytes;
      this.cache = pickKnown<AppSettings>(DEFAULTS, {
        ...DEFAULTS,
        ...parsed,
        notifications: {
          eventTypes: mergeEventTypes(DEFAULTS.notifications.eventTypes, parsed.notifications?.eventTypes),
        },
        paritySchedule: { ...DEFAULTS.paritySchedule, ...parsed.paritySchedule },
        backupSchedule: {
          ...DEFAULTS.backupSchedule,
          ...parsedBackupSchedule,
          frequency: 'daily',
          retentionDays: typeof parsedBackupSchedule?.retentionDays === 'number' && Number.isInteger(parsedBackupSchedule.retentionDays)
            ? parsedBackupSchedule.retentionDays
            : DEFAULTS.backupSchedule.retentionDays,
          destination: { ...DEFAULTS.backupSchedule.destination, ...migratedBackupDestination, ...parsedBackupSchedule?.destination },
        },
        tempAlerts: { ...DEFAULTS.tempAlerts, ...migratedTempAlerts, ...parsed.tempAlerts },
        onboarding: { ...DEFAULTS.onboarding, ...parsed.onboarding },
        retention: {
          metricsDays: retentionDays(parsedRetention?.metricsDays, DEFAULTS.retention.metricsDays),
          activityDays: retentionDays(parsedRetention?.activityDays, DEFAULTS.retention.activityDays),
          systemLogDays: retentionDays(parsedRetention?.systemLogDays, DEFAULTS.retention.systemLogDays),
          systemLogMaxUseBytes: parsedSystemLogMaxUseBytes === null
            ? null
            : typeof parsedSystemLogMaxUseBytes === 'number' && Number.isSafeInteger(parsedSystemLogMaxUseBytes) && parsedSystemLogMaxUseBytes > 0
              ? parsedSystemLogMaxUseBytes
              : DEFAULTS.retention.systemLogMaxUseBytes,
        },
      });
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code === 'ENOENT') {
        this.cache = { ...DEFAULTS };
      } else {
        throw err;
      }
    }
    return this.cache;
  }

  private async persistAtomic(settings: AppSettings): Promise<void> {
    await mkdir(path.dirname(this.filePath), { recursive: true });
    const tmp = `${this.filePath}.tmp-${process.pid}`;
    await writeFile(tmp, JSON.stringify(settings, null, 2), 'utf8');
    await rename(tmp, this.filePath);
    this.cache = settings;
  }
}

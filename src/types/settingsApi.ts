// Mirrors backend/src/settings/types.ts. Keep in sync.

export type NotificationEventType =
  | 'arrayError'
  | 'diskFailed'
  | 'diskErrors'
  | 'smartFailed'
  | 'parityErrors'
  | 'backupFailed'
  | 'backupSkipped'
  | 'driverAutoReload'
  | 'tempAlertCpu'
  | 'tempAlertDisk'
  | 'diskAdded'
  | 'arrayReconfigured'
  | 'diskNeedsFormat'
  | 'updateAvailable'
  | 'parityStarted'
  | 'parityCompleted'
  | 'backupCompleted'
  | 'arrayStarted'
  | 'arrayStopped';

export type NotificationSeverity = 'high' | 'medium' | 'low';

export interface NotificationEventDef {
  id: NotificationEventType;
  label: string;
  severity: NotificationSeverity;
  // Consecutive events sharing the same group render together inside one bordered box - see
  // NotificationEventToggles.
  group?: string;
}

export interface NotificationChannelToggle {
  webui: boolean;
}

export interface NotificationSettings {
  eventTypes: Record<NotificationEventType, NotificationChannelToggle>;
}

export interface RecurringSchedule {
  enabled: boolean;
  frequency: 'daily' | 'weekly' | 'monthly' | 'cron';
  dayOfWeek: number; // 0 (Sun) - 6 (Sat), server local time - used when frequency is 'weekly'
  dayOfMonth: number; // 1-28, server local time - used when frequency is 'monthly'
  hour: number; // 0-23, server local time - the only field that matters when frequency is 'daily'
  cronExpression: string; // 5-field cron, only meaningful when frequency is 'cron'
}

export type ParitySchedule = RecurringSchedule;

export type BackupScope = 'config' | 'configAppdata';

export interface BackupDestination {
  mode: 'boot' | 'array' | 'custom';
  diskSlot: number | null;
  customPath: string;
}

export interface BackupSchedule extends RecurringSchedule {
  scope: BackupScope;
  destination: BackupDestination;
  retentionDays: number;
}

export interface TempAlertSettings {
  cpuWarnAboveCelsius: number;
  diskWarnAboveCelsius: number;
}

export interface RetentionSettings {
  metricsDays: number;
  activityDays: number;
  systemLogDays: number;
  systemLogMaxUseBytes: number | null;
}

// Whether the first-run setup wizard has been dismissed/completed - see OnboardingGate.
export interface OnboardingSettings {
  dismissed: boolean;
}

export interface AppSettings {
  timeFormat: '12h' | '24h';
  turboWrite: boolean;
  trustProxy: boolean;
  trustProxyAddress: string;
  notifications: NotificationSettings;
  minFreeSpaceGb: number;
  moveOnEnospc: boolean;
  spinDownTimeoutMinutes: number;
  diskLabels: Record<string, string>;
  paritySchedule: ParitySchedule;
  backupSchedule: BackupSchedule;
  tempAlerts: TempAlertSettings;
  retention: RetentionSettings;
  onboarding: OnboardingSettings;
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
  // A key mapped to '' removes that disk's label.
  diskLabels: Partial<Record<string, string>>;
  paritySchedule: Partial<ParitySchedule>;
  backupSchedule: Partial<BackupSchedule>;
  tempAlerts: Partial<TempAlertSettings>;
  retention: Partial<RetentionSettings>;
  onboarding: Partial<OnboardingSettings>;
}>;

export interface CommandResult {
  ok: boolean;
  message: string;
}

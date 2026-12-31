export type NotificationEventType =
  | 'diskFailed'
  | 'diskErrors'
  | 'smartFailed'
  | 'parityErrors'
  | 'backupFailed'
  | 'tempAlertCpu'
  | 'tempAlertDisk'
  | 'diskAdded'
  | 'arrayReconfigured'
  | 'parityStarted'
  | 'parityCompleted'
  | 'backupCompleted'
  | 'arrayStarted'
  | 'arrayStopped'
  | 'arrayError'
  | 'diskNeedsFormat'
  | 'updateAvailable'
  | 'backupSkipped'
  | 'driverAutoReload';

export type NotificationSeverity = 'high' | 'medium' | 'low';

export interface NotificationEventDef {
  id: NotificationEventType;
  label: string;
  severity: NotificationSeverity;
  // Consecutive events sharing the same group render together inside one bordered box in the
  // frontend's toggle list, instead of as flat, unrelated-looking rows - e.g. CPU/Disk temperature.
  group?: string;
}

// webui gates whether the in-app bell/toast system surfaces an event (NotificationsProvider.tsx) -
// History (ActivityHistoryDialog) is never gated, it's always the complete record.
export interface NotificationChannelToggle {
  webui: boolean;
}

/**
 * Single source of truth for which array/storage-health events can trigger a notification, their
 * and severity grouping. Scoped deliberately to passive health events, not
 * management actions (share/user changes) - an admin already sees those the moment they
 * perform them. Both the settings defaults and the frontend's grouped toggle UI read from this same
 * list (via GET /settings/notification-events) so they can't drift apart.
 */
export const NOTIFICATION_EVENTS: NotificationEventDef[] = [
  { id: 'arrayError', label: 'Array in an error state', severity: 'high' },
  { id: 'diskFailed', label: 'Disk failed or went offline', severity: 'high' },
  { id: 'diskErrors', label: 'Disk reported new errors', severity: 'high' },
  { id: 'smartFailed', label: 'SMART health check failed', severity: 'high' },
  { id: 'parityErrors', label: 'Parity check finished with errors', severity: 'high' },
  { id: 'backupFailed', label: 'Scheduled backup failed', severity: 'high' },
  { id: 'backupSkipped', label: 'Backup skipped (misconfigured)', severity: 'high' },
  {
    id: 'driverAutoReload',
    label: 'Array driver refreshed automatically (briefly stops the array)',
    severity: 'high',
  },
  { id: 'tempAlertCpu', label: 'CPU temperature alert', severity: 'medium', group: 'Temperature' },
  { id: 'tempAlertDisk', label: 'Disk temperature alert', severity: 'medium', group: 'Temperature' },
  { id: 'diskAdded', label: 'Disk added or replaced', severity: 'medium' },
  { id: 'arrayReconfigured', label: 'Array reconfigured (disk dropped)', severity: 'medium' },
  { id: 'diskNeedsFormat', label: 'Disk needs formatting', severity: 'medium' },
  { id: 'updateAvailable', label: 'Software update available', severity: 'medium' },
  { id: 'parityStarted', label: 'Parity check started', severity: 'low' },
  { id: 'parityCompleted', label: 'Parity check finished with no errors', severity: 'low' },
  { id: 'backupCompleted', label: 'Scheduled backup completed', severity: 'low' },
  { id: 'arrayStarted', label: 'Array started', severity: 'low' },
  { id: 'arrayStopped', label: 'Array stopped', severity: 'low' },
];

export const DEFAULT_EVENT_TYPES: Record<NotificationEventType, NotificationChannelToggle> = Object.fromEntries(
  NOTIFICATION_EVENTS.map((e) => [e.id, { webui: true }]),
) as Record<NotificationEventType, NotificationChannelToggle>;

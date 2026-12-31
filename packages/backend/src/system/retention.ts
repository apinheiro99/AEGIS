import { config } from '../config.js';
import type { ActivityStore } from '../activity/store.js';
import type { MetricsService } from '../metrics/service.js';
import type { SettingsStore } from '../settings/store.js';
import type { RetentionSettings } from '../settings/types.js';
import { JournalRetentionService } from './journalRetention.js';

/** Coordinates the independent retention owners without moving their data or storage formats. */
export class RetentionService {
  private timer: NodeJS.Timeout | null = null;
  private applyQueue: Promise<void> = Promise.resolve();
  private sweepQueue: Promise<void> = Promise.resolve();
  private lastJournalPolicy: Pick<RetentionSettings, 'systemLogDays' | 'systemLogMaxUseBytes'> | null = null;

  constructor(
    private settings: SettingsStore,
    private metrics: MetricsService,
    private activity: ActivityStore,
    private journal: JournalRetentionService,
    private applyJournal: boolean = config.serveFrontend,
    private intervalMs: number = config.schedulerTickIntervalMs,
  ) {}

  start(): void {
    if (this.timer) return;
    void this.apply().catch((error) => console.error('Retention policy apply failed:', (error as Error).message));
    this.timer = setInterval(() => {
      void this.sweep().catch((error) => console.error('Retention sweep failed:', (error as Error).message));
    }, this.intervalMs);
    this.timer.unref();
  }

  stop(): void {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
  }

  apply(): Promise<void> {
    const operation = this.applyQueue.catch(() => {}).then(async () => {
      const retention = (await this.settings.get()).retention;
      const tasks: Promise<void>[] = [this.pruneStores(retention)];
      const journalPolicy = { systemLogDays: retention.systemLogDays, systemLogMaxUseBytes: retention.systemLogMaxUseBytes };
      if (this.applyJournal && (this.lastJournalPolicy?.systemLogDays !== journalPolicy.systemLogDays ||
        this.lastJournalPolicy?.systemLogMaxUseBytes !== journalPolicy.systemLogMaxUseBytes)) {
        tasks.push(this.journal.apply(journalPolicy).then(() => { this.lastJournalPolicy = journalPolicy; }));
      }
      await Promise.all(tasks);
    });
    this.applyQueue = operation;
    return operation;
  }

  sweep(): Promise<void> {
    return this.settings.get().then(({ retention }) => this.pruneStores(retention));
  }

  private pruneStores(retention: Awaited<ReturnType<SettingsStore['get']>>['retention']): Promise<void> {
    const operation = this.sweepQueue.catch(() => {}).then(async () => {
      this.metrics.prune(retention.metricsDays);
      await this.activity.prune(retention.activityDays);
    });
    this.sweepQueue = operation;
    return operation;
  }
}

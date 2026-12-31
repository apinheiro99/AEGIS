import { mkdir, rename, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { config } from '../config.js';
import type { RetentionSettings } from '../settings/types.js';
import { runSudoMaybe } from './procUtil.js';

type CommandRunner = (command: string, args: string[]) => Promise<{ stdout: string; stderr: string }>;

/** Owns the AEGIS drop-in and applies its host-wide journald policy. */
export class JournalRetentionService {
  private queue: Promise<void> = Promise.resolve();

  constructor(
    private dropInPath: string = config.journaldRetentionDropInPath,
    private runCommand: CommandRunner = runSudoMaybe,
  ) {}

  apply(retention: Pick<RetentionSettings, 'systemLogDays' | 'systemLogMaxUseBytes'>): Promise<void> {
    const operation = this.queue.catch(() => {}).then(() => this.applyNow(retention));
    this.queue = operation;
    return operation;
  }

  private async applyNow(retention: Pick<RetentionSettings, 'systemLogDays' | 'systemLogMaxUseBytes'>): Promise<void> {
    if (!Number.isSafeInteger(retention.systemLogDays) || retention.systemLogDays < 1) {
      throw new Error('System log retention must be a positive integer number of days.');
    }
    if (retention.systemLogMaxUseBytes !== null && (!Number.isSafeInteger(retention.systemLogMaxUseBytes) || retention.systemLogMaxUseBytes < 1)) {
      throw new Error('System journal maximum size must be a positive safe integer number of bytes or null.');
    }

    const contents = [
      '# Managed by AEGIS. Edit through Settings > System Logs.',
      '[Journal]',
      `MaxRetentionSec=${retention.systemLogDays}d`,
      ...(retention.systemLogMaxUseBytes === null ? [] : [
        `SystemMaxUse=${retention.systemLogMaxUseBytes}`,
        `RuntimeMaxUse=${retention.systemLogMaxUseBytes}`,
      ]),
      '',
    ].join('\n');
    const directory = path.dirname(this.dropInPath);
    const temporaryPath = `${this.dropInPath}.tmp-${process.pid}`;
    await mkdir(directory, { recursive: true });
    try {
      await writeFile(temporaryPath, contents, 'utf8');
      await rename(temporaryPath, this.dropInPath);
    } finally {
      await rm(temporaryPath, { force: true });
    }
    await this.runCommand('systemctl', ['restart', 'systemd-journald.service']);
    const vacuumArgs = ['--rotate', `--vacuum-time=${retention.systemLogDays}d`];
    if (retention.systemLogMaxUseBytes !== null) vacuumArgs.push(`--vacuum-size=${retention.systemLogMaxUseBytes}`);
    await this.runCommand('journalctl', vacuumArgs);
  }
}

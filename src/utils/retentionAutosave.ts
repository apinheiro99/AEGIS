export type RetentionAutosaveStatus = 'idle' | 'saving' | 'saved' | 'error';
const BYTES_PER_GB = 1024 ** 3;

export function parsePositiveRetentionDays(value: string): number | null {
  const parsed = Number(value);
  return Number.isSafeInteger(parsed) && parsed >= 1 ? parsed : null;
}

/** Empty means preserve systemd's existing size policy; entered GB uses AEGIS's 1024-based units. */
export function parseOptionalJournalSizeGb(value: string): number | null | undefined {
  if (value.trim() === '') return null;
  const parsed = Number(value);
  if (!Number.isFinite(parsed) || parsed <= 0 || !Number.isSafeInteger(Math.round(parsed * BYTES_PER_GB))) return undefined;
  return Math.round(parsed * BYTES_PER_GB);
}

export function formatJournalSizeGb(bytes: number | null): string {
  return bytes === null ? '' : String(Number((bytes / BYTES_PER_GB).toFixed(9)));
}

interface PendingSave<T> {
  value: T;
  revision: number;
}

/** Debounces valid settings and serializes writes so an older request cannot finish last. */
export function createRetentionAutosave<T>(
  save: (value: T) => Promise<boolean>,
  onStatus: (status: RetentionAutosaveStatus) => void,
  delayMs = 500,
  merge: (pending: T, next: T) => T = (_pending, next) => next,
) {
  let timer: ReturnType<typeof setTimeout> | null = null;
  let pending: PendingSave<T> | null = null;
  let revision = 0;
  let saving = false;
  let disposed = false;

  const drain = async () => {
    if (disposed || saving || !pending) return;
    const current = pending;
    pending = null;
    saving = true;
    onStatus('saving');

    try {
      const succeeded = await save(current.value);
      if (!disposed && current.revision === revision) onStatus(succeeded ? 'saved' : 'error');
    } catch {
      if (!disposed && current.revision === revision) onStatus('error');
    } finally {
      saving = false;
      if (!disposed && pending && timer === null) void drain();
    }
  };

  return {
    schedule(value: T) {
      if (disposed) return;
      revision += 1;
      pending = { value: pending ? merge(pending.value, value) : value, revision };
      if (timer !== null) clearTimeout(timer);
      timer = setTimeout(() => {
        timer = null;
        void drain();
      }, delayMs);
    },
    dispose() {
      disposed = true;
      if (timer !== null) clearTimeout(timer);
      timer = null;
      pending = null;
    },
  };
}

import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  createRetentionAutosave,
  formatJournalSizeGb,
  parseOptionalJournalSizeGb,
  parsePositiveRetentionDays,
} from './retentionAutosave';

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((done) => { resolve = done; });
  return { promise, resolve };
}

describe('createRetentionAutosave', () => {
  afterEach(() => vi.useRealTimers());

  it('waits 500 ms and saves only the latest scheduled value', async () => {
    vi.useFakeTimers();
    const save = vi.fn(async (_value: number) => true);
    const statuses = vi.fn();
    const autosave = createRetentionAutosave(save, statuses);

    autosave.schedule(30);
    await vi.advanceTimersByTimeAsync(250);
    autosave.schedule(31);
    await vi.advanceTimersByTimeAsync(499);
    expect(save).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);

    expect(save).toHaveBeenCalledTimes(1);
    expect(save).toHaveBeenCalledWith(31);
    expect(statuses).toHaveBeenLastCalledWith('saved');
    autosave.dispose();
  });

  it('serializes an in-flight save and persists the latest edit last', async () => {
    vi.useFakeTimers();
    const first = deferred<boolean>();
    const save = vi.fn()
      .mockReturnValueOnce(first.promise)
      .mockResolvedValueOnce(true);
    const statuses = vi.fn();
    const autosave = createRetentionAutosave(save, statuses);

    autosave.schedule(30);
    await vi.advanceTimersByTimeAsync(500);
    expect(save).toHaveBeenNthCalledWith(1, 30);
    autosave.schedule(31);
    await vi.advanceTimersByTimeAsync(500);
    expect(save).toHaveBeenCalledTimes(1);

    first.resolve(false);
    await vi.advanceTimersByTimeAsync(0);
    expect(save).toHaveBeenCalledTimes(2);
    expect(save).toHaveBeenNthCalledWith(2, 31);
    await vi.advanceTimersByTimeAsync(0);
    expect(statuses).not.toHaveBeenCalledWith('error');
    expect(statuses).toHaveBeenLastCalledWith('saved');
    autosave.dispose();
  });

  it('merges pending edits to different settings while keeping the newest value per field', async () => {
    vi.useFakeTimers();
    const save = vi.fn(async (_value: { metricsDays?: number; activityDays?: number }) => true);
    const autosave = createRetentionAutosave(save, vi.fn(), 500, (pending, next) => ({ ...pending, ...next }));

    autosave.schedule({ metricsDays: 31 });
    autosave.schedule({ activityDays: 32 });
    autosave.schedule({ metricsDays: 33 });
    await vi.advanceTimersByTimeAsync(500);

    expect(save).toHaveBeenCalledWith({ metricsDays: 33, activityDays: 32 });
    autosave.dispose();
  });

  it('keeps failures visible and lets a later edit recover', async () => {
    vi.useFakeTimers();
    const save = vi.fn()
      .mockResolvedValueOnce(false)
      .mockResolvedValueOnce(true);
    const statuses = vi.fn();
    const autosave = createRetentionAutosave(save, statuses);

    autosave.schedule(30);
    await vi.advanceTimersByTimeAsync(500);
    expect(statuses).toHaveBeenLastCalledWith('error');
    autosave.schedule(31);
    await vi.advanceTimersByTimeAsync(500);
    expect(statuses).toHaveBeenLastCalledWith('saved');
    autosave.dispose();
  });

  it('cancels a pending save and suppresses completion after disposal', async () => {
    vi.useFakeTimers();
    const save = vi.fn(async (_value: number) => true);
    const statuses = vi.fn();
    const autosave = createRetentionAutosave(save, statuses);

    autosave.schedule(30);
    autosave.dispose();
    await vi.advanceTimersByTimeAsync(500);

    expect(save).not.toHaveBeenCalled();
    expect(statuses).not.toHaveBeenCalled();
  });

  it('does not publish a late completion after disposal of an active request', async () => {
    vi.useFakeTimers();
    const active = deferred<boolean>();
    const statuses = vi.fn();
    const autosave = createRetentionAutosave(vi.fn(() => active.promise), statuses);

    autosave.schedule(30);
    await vi.advanceTimersByTimeAsync(500);
    expect(statuses).toHaveBeenLastCalledWith('saving');
    autosave.dispose();
    active.resolve(true);
    await vi.advanceTimersByTimeAsync(0);

    expect(statuses).toHaveBeenCalledTimes(1);
    expect(statuses).toHaveBeenLastCalledWith('saving');
  });

});

describe('retention input conversion', () => {
  it('accepts only positive safe whole days', () => {
    expect(parsePositiveRetentionDays('1')).toBe(1);
    expect(parsePositiveRetentionDays('0')).toBeNull();
    expect(parsePositiveRetentionDays('1.5')).toBeNull();
    expect(parsePositiveRetentionDays('')).toBeNull();
  });

  it('maps blank journal size to null and converts AEGIS GB to bytes', () => {
    expect(parseOptionalJournalSizeGb('')).toBeNull();
    expect(parseOptionalJournalSizeGb('  ')).toBeNull();
    expect(parseOptionalJournalSizeGb('1')).toBe(1024 ** 3);
    expect(parseOptionalJournalSizeGb('0')).toBeUndefined();
    expect(parseOptionalJournalSizeGb('not a number')).toBeUndefined();
    expect(formatJournalSizeGb(1024 ** 3)).toBe('1');
    expect(parseOptionalJournalSizeGb(formatJournalSizeGb(1))).toBe(1);
    expect(formatJournalSizeGb(null)).toBe('');
  });
});

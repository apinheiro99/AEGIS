import { describe, expect, it } from 'vitest';
import { deriveIoActivity } from './ioActivity';

describe('deriveIoActivity', () => {
  it('keeps all indicators off before a sample is ready', () => {
    expect(deriveIoActivity()).toEqual({ reading: false, writing: false, busy: false });
    expect(deriveIoActivity({ ready: false, readBytesPerSec: 999_999_999, utilPct: 100 })).toEqual({
      reading: false,
      writing: false,
      busy: false,
    });
  });

  it('lights READ and WRITE independently and simultaneously', () => {
    const mib = 1024 * 1024;
    expect(deriveIoActivity({ ready: true, readBytesPerSec: mib, writeBytesPerSec: 0, utilPct: 20 })).toEqual({ reading: true, writing: false, busy: false });
    expect(deriveIoActivity({ ready: true, readBytesPerSec: 0, writeBytesPerSec: mib, utilPct: 20 })).toEqual({ reading: false, writing: true, busy: false });
    expect(deriveIoActivity({ ready: true, readBytesPerSec: mib, writeBytesPerSec: mib, utilPct: 20 })).toEqual({ reading: true, writing: true, busy: false });
  });

  it('lights BUSY only at 90% utilization or above', () => {
    expect(deriveIoActivity({ ready: true, utilPct: 89.99 })).toMatchObject({ busy: false });
    expect(deriveIoActivity({ ready: true, utilPct: 90 })).toMatchObject({ busy: true });
    expect(deriveIoActivity({ ready: true, utilPct: 100 })).toMatchObject({ busy: true });
  });

  it('uses 0.5 MiB/s as the activity threshold', () => {
    const threshold = 0.5 * 1024 * 1024;
    expect(deriveIoActivity({ ready: true, readBytesPerSec: threshold - 1 })).toMatchObject({ reading: false });
    expect(deriveIoActivity({ ready: true, readBytesPerSec: threshold })).toMatchObject({ reading: true });
  });
});

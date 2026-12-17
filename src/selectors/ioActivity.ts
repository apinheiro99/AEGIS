export interface IoActivityInput {
  ready?: boolean;
  readBytesPerSec?: number;
  writeBytesPerSec?: number;
  utilPct?: number;
}

const ACTIVE_BYTES_PER_SEC = 0.5 * 1024 * 1024;
const BUSY_UTIL_PCT = 90;

export function deriveIoActivity(io?: IoActivityInput) {
  const ready = Boolean(io?.ready);
  if (!ready) return { reading: false, writing: false, busy: false };
  return {
    reading: (io?.readBytesPerSec ?? 0) >= ACTIVE_BYTES_PER_SEC,
    writing: (io?.writeBytesPerSec ?? 0) >= ACTIVE_BYTES_PER_SEC,
    busy: (io?.utilPct ?? 0) >= BUSY_UTIL_PCT,
  };
}

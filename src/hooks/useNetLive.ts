import { useEffect, useState } from 'react';
import { systemApi } from '../api/systemApi';
import type { NetLiveRate } from '../types/systemApi';

const POLL_MS = 3000;

export function useNetLive(enabled: boolean = true): NetLiveRate {
  const [rate, setRate] = useState<NetLiveRate>({ rxKbS: null, txKbS: null });
  useEffect(() => {
    if (!enabled) return;
    let mounted = true;
    const poll = () => systemApi.getNetLive().then((r) => { if (mounted) setRate(r); }).catch(() => {});
    poll();
    const id = window.setInterval(poll, POLL_MS);
    return () => { mounted = false; window.clearInterval(id); };
  }, [enabled]);
  return rate;
}

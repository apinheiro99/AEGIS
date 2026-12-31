import { describe, expect, it } from 'vitest';
import type { NmdStatusResponse } from '../types/nmdApi';
import { deriveProtection } from './status';

function status(overrides: { started?: boolean; p?: boolean; q?: boolean } = {}): NmdStatusResponse {
  const { started = true, p = false, q = false } = overrides;
  return {
    array: {
      state: started ? 'STARTED' : 'STOPPED',
      health: { status: 'HEALTHY', details: '', code: 0 },
      size: { has_parity: p, has_second_parity: q },
      counters: { missing: 0, invalid: 0, wrong: 0, disabled: 0, replaced: 0, new: 0, sync_errors: 0 },
    },
    disks: [],
    resync: { active: false, pending: false, action: '', progress_percent: 0 },
  } as unknown as NmdStatusResponse;
}

describe('deriveProtection parity reporting', () => {
  it('reports dual parity only when P and Q are both active', () => {
    expect(deriveProtection(status({ p: true, q: true })).short).toBe('Dual Parity');
  });
  it('reports P alone as single parity P', () => {
    expect(deriveProtection(status({ p: true })).short).toBe('Single Parity (P)');
  });
  it('reports Q alone as single parity Q', () => {
    expect(deriveProtection(status({ q: true })).short).toBe('Single Parity (Q)');
  });
  it('reports no parity only when neither P nor Q is active', () => {
    expect(deriveProtection(status()).short).toBe('No Parity');
  });
  it('reports stopped before parity state', () => {
    expect(deriveProtection(status({ started: false, p: true, q: true })).short).toBe('Stopped');
  });
});

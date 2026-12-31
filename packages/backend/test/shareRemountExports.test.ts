import { describe, expect, it } from 'vitest';
import { ShareService } from '../src/shares/service.js';

describe('remounting shares', () => {
  // Unmounting drops each share's NFS export, so the exports must be applied again after mounting.
  it('re-applies the exports after the shares are mounted again', async () => {
    const calls: string[] = [];
    const service = Object.assign(Object.create(ShareService.prototype) as ShareService, {
      store: { list: async () => [{ name: 'media', disks: [1] }] },
      aclStore: { getAll: async () => ({}) },
      applier: {
        mountShare: async () => { calls.push('mount'); },
        syncExports: async () => { calls.push('exports'); },
      },
      buildContext: async () => ({ diskMountpoints: {} }),
    });

    await service.remountAll();

    expect(calls).toEqual(['mount', 'exports']);
  });
});

import type { ActivityStore } from '../activity/index.js';
import type { NmdClient } from '../nmd/index.js';
import type { ShareService } from '../shares/index.js';

/**
 * After mountDisks() reports success, nmdctl's own mount step can still silently skip a disk
 * whose filesystem it didn't mount as expected - a skip, unlike a real per-disk mount error,
 * doesn't affect nmdctl's exit code, so a try/catch around mountDisks() never sees it. Re-checks
 * live status and logs a warning naming any data disk that has a detected filesystem but still
 * isn't mounted, so it doesn't go unnoticed - this exact situation left three disks
 * DISK_OK/"unmounted" through several array starts, each reporting clean success, and separately
 * left disk1 unmounted (array itself still STARTED) after a queue-driven disk add that never
 * called mountDisks() at all - see mountArrayDisksBestEffort() below. Disks with no filesystem at
 * all are skipped - that's the normal state for a genuinely blank new disk awaiting Format, not a
 * problem worth flagging.
 */
async function warnUnmountedDataDisks(nmd: NmdClient, activity: ActivityStore): Promise<void> {
  try {
    const status = await nmd.getStatus();
    const stuck = status.disks.filter((d) => d.type === 'data' && d.filesystem?.type && d.filesystem.mountpoint === 'unmounted');
    if (stuck.length === 0) return;
    const names = stuck.map((d) => `Disk ${d.slot} (${d.filesystem!.type})`).join(', ');
    activity.log(`${names} still not mounted after mounting disks - try Mount Disk from the Disks page.`, 'amber').catch(() => {});
  } catch {
    // best-effort - a status-fetch failure here shouldn't compound whatever's already happening
  }
}

/**
 * nmdctl start (or a queue-driven addDisk()+startArray()) only activates the array's md device -
 * it doesn't mount each disk's own filesystem or bring shares back up on top of them. Mounts,
 * warns about anything nmdctl silently skipped, then remounts shares - best-effort throughout,
 * since the array itself did come up even if a disk fails to mount. Shared by /array/start,
 * /array/shrink, /array/reload-driver, and the disk queue's own add-disk flow, which used to skip
 * this step entirely and leave the array STARTED with its own newly-added disk still unmounted.
 */
export async function mountArrayDisksBestEffort(
  deps: { nmd: NmdClient; shares: ShareService; activity: ActivityStore },
  contextLabel: string,
): Promise<void> {
  try {
    await deps.nmd.mountDisks();
    await warnUnmountedDataDisks(deps.nmd, deps.activity);
    await deps.shares.remountAll();
  } catch (err) {
    deps.activity.log(`${contextLabel}, but mounting disks failed: ${(err as Error).message}`, 'amber').catch(() => {});
  }
}

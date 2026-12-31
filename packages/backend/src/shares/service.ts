import { rename, rm, stat } from 'node:fs/promises';
import path from 'node:path';
import type { ActivityStore } from '../activity/index.js';
import { config } from '../config.js';
import { HttpError } from '../httpError.js';
import type { NmdClient } from '../nmd/index.js';
import type { SettingsStore } from '../settings/index.js';
import type { ShareAccessStore } from './aclStore.js';
import type { ApplyContext, ShareApplier } from './applier/client.js';
import type { ShareStore } from './store.js';
import type { Share, ShareWithStats } from './types.js';
import { validateShareInput } from './validate.js';

export class ShareService {
  constructor(
    private store: ShareStore,
    private applier: ShareApplier,
    private nmd: NmdClient,
    private aclStore: ShareAccessStore,
    private activity: ActivityStore,
    private settingsStore: SettingsStore,
  ) {}

  private async buildContext(): Promise<ApplyContext> {
    const [status, settings] = await Promise.all([this.nmd.getStatus(), this.settingsStore.get()]);
    const diskMountpoints: Record<number, string> = {};

    for (const d of status.disks) {
      if (d.type !== 'data') continue;
      const mp = d.filesystem?.mountpoint;
      // Must be a real absolute mountpoint - nmdctl reports non-path sentinels like "-" (never
      // mounted) or the literal string "unmounted" (driver-level DISK_OK but the filesystem isn't
      // actually OS-mounted) for a disk with no live mountpoint. Requiring a leading "/" rejects
      // every such sentinel in one check, rather than excluding them by name one at a time - a
      // relative value slipping through here would otherwise get treated as a real mergerfs branch
      // path and silently resolve against the backend process's own cwd instead of failing.
      if (mp && mp.startsWith('/')) diskMountpoints[d.slot] = mp;
    }

    return { diskMountpoints, minFreeSpaceGb: settings.minFreeSpaceGb, moveOnEnospc: settings.moveOnEnospc };

  }

  /**
   * Re-mounts every configured share. Mount state lives in the OS (mount table) - a real host
   * reboot always clears it, and a genuine array stop/start (shrink, reload-driver) tears every
   * share down first too (see arrayLifecycle.ts) - so this is the natural checkpoint to bring them
   * all back afterward. Best-effort per share: one share with an offline disk shouldn't block the
   * others (or startup) from mounting.
   *
   * Also the natural checkpoint for growing `allDisks` shares: this runs
   * after every operation that can change which disks are actually live
   * (array start, shrink, reload-driver, backend startup) - see
   * growAllDisksShares()'s own doc comment for why growth belongs here
   * rather than hooked directly off Add/Replace Disk.
   *
   * `skipAlreadyMounted: true` (only ever passed at plain backend startup - see index.ts) leaves a
   * share alone if it's already mounted, instead of unconditionally tearing it down and rebuilding
   * it via mountShare()'s own "idempotent" unmount-then-remount. A mergerfs mount is an independent
   * process, not a child of this one - it survives this backend's own process exiting or restarting
   * on its own (a plain `systemctl restart AEGIS`, an update, Restart=on-failure after a
   * crash) *unless* something actually unmounts it, which the shutdown hook now only does for a
   * real host shutdown (see shutdownHook.ts's own doc comment on why it used to do this on every
   * restart). So at a plain startup, "already mounted" means exactly "the array/disks under it
   * never actually went anywhere" - remounting it anyway would tear down a share's clients
   * (closeSmbClients() inside mountShare()'s own unmount step) for nothing, which is exactly what
   * was producing stale file handles on this app's own remote SMB clients (confirmed live: a
   * Proxmox host with a share in /etc/fstab) on every routine webui restart. Every OTHER caller
   * (array start, shrink, reload-driver, a settings/cache change that needs every share to actually
   * pick it up) omits this - those really do need every share force-reapplied.
   */
  async remountAll(opts?: { skipAlreadyMounted?: boolean }): Promise<void> {
    const shares = await this.store.list();
    let ctx: ApplyContext;
    try {
      ctx = await this.buildContext();
    } catch (err) {
      // buildContext() needs live array status (this.nmd.getStatus()) - on a genuinely
      // unconfigured array (confirmed live: a fresh install, before an array has ever been
      // created, so there's no superblock for nmdctl to report on) that throws instead of
      // returning, which used to crash the whole backend at startup since this call was outside
      // any try/catch despite this function's own "best-effort, never block startup" doc comment
      // above. There's nothing to remount when there's no array to build a context from anyway,
      // so this is a real no-op, not a degraded state.
      console.error('Skipping remountAll - could not read live array status (probably no array configured yet):', (err as Error).message);
      return;
    }
    const grown = await this.growAllDisksShares(shares, ctx);
    for (const share of grown) {
      try {
        if (opts?.skipAlreadyMounted && (await this.applier.isShareMounted(share.name))) continue;
        await this.applier.mountShare(share, ctx);
      } catch (err) {
        console.error(`Failed to remount share "${share.name}" at startup:`, (err as Error).message);
      }
    }
    // Unmounting drops the NFS export, so it has to be applied again. Best-effort like the mounts.
    try {
      await this.resyncExports();
    } catch (err) {
      console.error('Failed to re-apply share exports after remount:', (err as Error).message);
    }
  }

  /**
   * For every share configured with `allDisks: true`, adds any currently-live
   * data disk it doesn't already cover - never removes one, so a disk taken
   * offline or dropped via Shrink Array doesn't silently disappear from a
   * share's config out from under it; that stays an explicit, deliberate
   * action. Persists each change before returning so the growth survives even
   * if the mount attempt right after this fails, and so GET /shares reflects
   * it immediately.
   *
   * Hooked into remountAll() rather than directly off Add/Replace Disk
   * because those two endpoints only commit the disk at the driver level -
   * they don't mount its filesystem (see /array/start's own comment on why
   * that's a separate step) - so at the moment a disk is added there's no
   * mountpoint yet to add it with. By the time remountAll() actually runs
   * next (the user hits Start Array, same as for any newly added disk today),
   * ctx has a real mountpoint for it.
   */
  private async growAllDisksShares(shares: Share[], ctx: ApplyContext): Promise<Share[]> {
    const liveSlots = Object.keys(ctx.diskMountpoints).map(Number);
    const result: Share[] = [];
    for (const share of shares) {
      if (!share.allDisks) {
        result.push(share);
        continue;
      }
      const missing = liveSlots.filter((slot) => !share.disks.includes(slot));
      if (missing.length === 0) {
        result.push(share);
        continue;
      }
      const updated: Share = { ...share, disks: [...share.disks, ...missing].sort((a, b) => a - b) };
      await this.store.upsert(updated);
      this.activity.log(`Share "${share.name}" extended to new disk(s) ${missing.join(', ')}`, 'blue').catch(() => {});
      result.push(updated);
    }
    return result;
  }

  /**
   * Unmounts every configured share. Needed before the array can stop:
   * nmdctl (always run with -u here) refuses outright to stop with any disk
   * filesystem still mounted, and a share's mergerfs/bind mount holds a live
   * reference into those disk mounts even after nmdctl tries to unmount them
   * itself - nmdctl has no idea this app's share layer exists. Unlike
   * remountAll(), NOT best-effort: if a share is genuinely busy (a file
   * still open), the caller needs to know rather than silently proceeding
   * into a stop that would just fail anyway with a less useful error.
   */
  async unmountAll(): Promise<void> {
    const shares = await this.store.list();
    const failures: string[] = [];
    for (const share of shares) {
      try {
        await this.applier.unmountShare(share.name);
      } catch (err) {
        failures.push(`${share.name}: ${(err as Error).message}`);
      }
    }
    if (failures.length > 0) {
      throw new Error(`Failed to unmount share(s): ${failures.join('; ')}`);
    }
  }

  /**
   * If `mountPath` is exactly a configured share's own mount point
   * (config.shareMountRoot + "/" + name), permanently deletes that share:
   * unmounts it, removes the real underlying data from every disk backing
   * it (not just the merged view - the OS refuses to rmdir a mount point
   * while it's active, EBUSY, so Browse can't just delete it like a normal
   * directory), and drops it from the share list so a later remountAll()
   * doesn't bring the empty mount point back. Returns the removed share's
   * name, or null if `mountPath` isn't a share's mount point (nothing to
   * do here - the caller should fall back to a normal filesystem delete).
   *
   * This is irreversible - unlike `remove()` (used by the Shares page),
   * which only forgets the share config and leaves real files intact, this
   * also wipes the data itself. Used by Browse's delete, where "delete this
   * folder" means exactly that, mount point or not.
   */
  async removeMountPointWithData(mountPath: string): Promise<string | null> {
    if (path.dirname(mountPath) !== config.shareMountRoot) return null;
    const name = path.basename(mountPath);
    const share = await this.store.get(name);
    if (!share) return null;

    const ctx = await this.buildContext();
    await this.applier.unmountShare(name);
    for (const slot of share.disks) {
      const mp = ctx.diskMountpoints[slot];
      if (!mp) continue; // disk offline - nothing reachable to delete on it
      await rm(`${mp}/${name}`, { recursive: true, force: true });
    }
    // Now just a plain empty directory (unmounted), so this won't hit the
    // EBUSY that stopped a direct delete in the first place. Best-effort:
    // the share is already fully gone by this point either way.
    await rm(mountPath, { recursive: true, force: true }).catch(() => {});

    await this.store.remove(name);
    await this.aclStore.removeShare(name);
    await this.resyncExports();
    this.activity.log(`Share "${name}" deleted, including its data`, 'red').catch(() => {});
    return name;
  }

  async list(): Promise<ShareWithStats[]> {
    const shares = await this.store.list();
    const [ctx, access, connectionCounts] = await Promise.all([
      this.buildContext(),
      this.aclStore.getAll(),
      this.applier.getActiveConnectionCounts(shares),
    ]);
    return Promise.all(
      shares.map(async (s) => ({
        ...s,
        stats: await this.applier.getStats(s, ctx),
        activeConnections: connectionCounts[s.name] ?? 0,
        access: access[s.name] ?? { users: {}, groups: {} },
      })),
    );
  }

  async create(input: unknown): Promise<Share> {
    const ctx = await this.buildContext();
    const share = validateShareInput(input);
    if (await this.store.get(share.name)) {
      throw new HttpError(409, `Share "${share.name}" already exists.`);
    }
    await this.applier.mountShare(share, ctx);
    await this.store.upsert(share);
    this.activity.log(`Share "${share.name}" created`, 'green').catch(() => {});
    await this.resyncExports();
    return share;
  }

  async update(name: string, input: unknown): Promise<Share> {
    const existing = await this.store.get(name);
    if (!existing) {
      throw new HttpError(404, `Share "${name}" not found.`);
    }
    const share = validateShareInput(input);
    const ctx = await this.buildContext();
    const renamed = share.name !== name;

    if (renamed) {
      if (await this.store.get(share.name)) {
        throw new HttpError(409, `Share "${share.name}" already exists.`);
      }
      await this.applier.unmountShare(name);
      // mountShare() only ever creates a fresh, empty directory for whatever
      // name it's given - it has no idea a same-data directory under the old
      // name exists. Without this, a rename would silently orphan every real
      // file on disk: still present, but invisible through the renamed
      // share's mount and effectively unreachable to anyone who doesn't know
      // to go hunting through /mnt/diskN/<old-name> directly. Uses the
      // *old* share's own disk list - the data lives wherever it was
      // actually assigned before, not wherever the new config points.
      await this.moveShareData(existing, share.name, ctx);
      // unmountShare() above only unmounts the old name's mountpoint - the now-empty directory
      // itself (e.g. /mnt/user/<old-name>) is left behind, since nothing else ever removes it.
      // Confirmed live: it lingers indefinitely, showing up as a stray empty folder in Browse,
      // accumulating with every further rename. Best-effort, matching removeMountPointWithData()'s
      // own cleanup - the rename itself is already done by this point either way.
      await rm(path.join(config.shareMountRoot, name), { recursive: true, force: true }).catch(() => {});
      await this.store.remove(name);
      await this.renameAccess(name, share.name);
    }

    await this.applier.mountShare(share, ctx);
    await this.store.upsert(share);
    await this.resyncExports();
    this.activity.log(renamed ? `Share "${name}" renamed to "${share.name}"` : `Share "${share.name}" updated`, 'blue').catch(() => {});
    return share;
  }

  async dropDiskSlots(slots: number[]): Promise<void> {
    const drop = new Set(slots);
    const all = await this.store.list();
    for (const share of all) {
      const remaining = share.disks.filter((slot) => !drop.has(slot));
      if (remaining.length === 0) throw new HttpError(409, 'Removing these disks would leave share "' + share.name + '" with no data disks.');
    }
    for (const share of all) {
      const remaining = share.disks.filter((slot) => !drop.has(slot));
      if (remaining.length !== share.disks.length) {
        await this.store.upsert({ ...share, disks: remaining });
        this.activity.log('Share "' + share.name + '" removed disk slot(s) ' + slots.join(', '), 'amber').catch(() => {});
      }
    }
    await this.resyncExports();
  }

  async remove(name: string): Promise<void> {
    if (!(await this.store.get(name))) {
      throw new HttpError(404, `Share "${name}" not found.`);
    }
    await this.applier.unmountShare(name);
    await this.store.remove(name);
    await this.aclStore.removeShare(name);
    await this.resyncExports();
    this.activity.log(`Share "${name}" deleted`, 'red').catch(() => {});
  }

  /** Re-derives smb.conf/exports from the current share list + access lists. Also
   *  used by UsersService after any user/group/access change, since those affect
   *  the same generated config without changing the share list itself. */
  async resyncExports(): Promise<void> {
    await this.applier.syncExports(await this.store.list(), await this.aclStore.getAll());
  }

  private async renameAccess(oldName: string, newName: string): Promise<void> {
    const access = await this.aclStore.get(oldName);
    await this.aclStore.removeShare(oldName);
    for (const [user, perm] of Object.entries(access.users)) await this.aclStore.setEntry(newName, 'users', user, perm);
    for (const [group, perm] of Object.entries(access.groups)) await this.aclStore.setEntry(newName, 'groups', group, perm);
  }

  /**
   * Moves a share's real per-disk directories from its old name to its new
   * one, on every disk it was actually assigned to before the rename (not
   * wherever the new config points - a rename can change disks in the same
   * call). Refuses the whole rename if any of those disks is currently
   * offline, rather than proceeding partially - going ahead anyway would
   * strand that disk's data under the old name, unreachable through the
   * renamed share, until someone happens to notice and fix it up by hand.
   * A disk with no old-named directory (nothing was ever written there) is
   * a normal no-op, not an error.
   */
  private async moveShareData(oldShare: Share, newName: string, ctx: ApplyContext): Promise<void> {
    const skipped: number[] = [];
    for (const slot of oldShare.disks) {
      const mountpoint = ctx.diskMountpoints[slot];
      if (!mountpoint) {
        skipped.push(slot);
        continue;
      }
      const oldPath = `${mountpoint}/${oldShare.name}`;
      const newPath = `${mountpoint}/${newName}`;
      const exists = await stat(oldPath).then(() => true, () => false);
      if (!exists) continue;
      await rename(oldPath, newPath);
    }
    if (skipped.length > 0) {
      throw new HttpError(
        409,
        `Slot(s) ${skipped.join(', ')} are offline - their data under "${oldShare.name}" can't be moved right now. Bring them back online before renaming, or the data would be stranded under the old name.`,
      );
    }
  }
}

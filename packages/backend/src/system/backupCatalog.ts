import { realpath } from 'node:fs/promises';
import { stat } from 'node:fs/promises';
import { config } from '../config.js';
import type { NmdClient } from '../nmd/index.js';
import type { SettingsStore } from '../settings/index.js';

// Single source of truth for what a config backup covers, shared by backup creation
// (backupStream.ts's resolveConfigBackupPaths, BackupScheduler) and restore (configRestore.ts,
// routes/system.ts's preview/commit) - grouped into categories a user can individually pick to
// restore rather than an undifferentiated flat file list. 'array' stays special-cased by callers
// (only ever actually restorable onto a currently-blank array - see configRestore.ts's
// isArrayBlank) on top of whatever this reports; 'adminAccount' is its own category rather than
// folded into 'appConfig' specifically so a restore can bring back shares/settings/history without
// silently swapping out whoever's currently logged in - confirmed live this session: restoring a
// backup clobbered a freshly-created admin account with the older one saved inside it, with no way
// to have kept the current login and restored everything else.
// The host's array and share files are links into the private data folder: archive what they point to.
const real = (...paths: string[]) => Promise.all(paths.map((p) => realpath(p).catch(() => p)));

export type BackupCategoryId = 'array' | 'sharing' | 'appConfig' | 'adminAccount' | 'activityHistory' | 'graphHistory' | 'appdata' | 'users';

// The extension every config backup archive this app writes gets - a branded label for what is a
// plain tar+gzip. Shared by backupStream.ts and backupScheduler.ts so on-demand downloads and
// scheduled local backups use the same suffix.
export const ARCHIVE_EXT = '.nrb';
// Every archive this app wrote before ARCHIVE_EXT existed - recognized alongside ARCHIVE_EXT
// wherever existing archives are matched (listing, retention pruning, restore lookup)
// so upgrading this app doesn't orphan anything already on disk; never used for
// naming a newly-created archive.
export const LEGACY_ARCHIVE_EXT = '.tar.gz';

/** True for a filename this app would recognize as one of its own config backup archives -
 *  `prefix` is the caller's own archive-naming prefix (BackupScheduler's), suffix is ARCHIVE_EXT or LEGACY_ARCHIVE_EXT. */
export function isOwnArchiveName(name: string, prefix: string): boolean {
  return name.startsWith(prefix) && (name.endsWith(ARCHIVE_EXT) || name.endsWith(LEGACY_ARCHIVE_EXT));
}

export interface BackupCategory {
  id: BackupCategoryId;
  label: string;
  description: string;
  paths: string[];
}

/**
 * `includeAppdata` adds the 'appdata' category (the "Config backups + appdata" scope): everything
 * under config.appsBindRoots. Opt-in since it is typically far larger than everything else.
 */
export async function resolveBackupCategories(nmd: NmdClient, settingsStore: SettingsStore, includeAppdata = false): Promise<BackupCategory[]> {
  const categories: BackupCategory[] = [
    { id: 'array', label: 'Array', description: 'The array superblock - disk assignments and parity configuration.', paths: await real(await nmd.getSuperblockPath()) },
    { id: 'sharing', label: 'Samba/NFS config', description: 'smb.conf and /etc/exports.', paths: await real(config.smbConfPath, config.exportsPath) },
    {
      id: 'appConfig',
      label: 'App settings & shares',
      description: 'This app\'s own settings, shares, and share permissions.',
      paths: [config.settingsConfigPath, config.sharesConfigPath, config.shareAccessConfigPath],
    },
    { id: 'adminAccount', label: 'Admin account', description: 'The login used to sign into this dashboard.', paths: [config.authConfigPath] },
    { id: 'activityHistory', label: 'Activity history', description: 'The event log shown on the Dashboard and History page.', paths: [config.activityConfigPath] },
    { id: 'graphHistory', label: 'Graph history', description: 'Recorded CPU/memory/disk/network metrics behind the History page\'s graphs.', paths: [config.metricsDbPath] },
    {
      id: 'users',
      label: 'SMB/NFS users & groups',
      description: "This app's own managed users and groups (and their SMB passwords) - without these, a restore brings back share definitions with nobody actually able to log into them. usersExportPath is a snapshot regenerated fresh right before each backup run (see users/backupExport.ts), not a live file - restoring it recreates whatever's missing rather than overwriting /etc/passwd directly.",
      paths: await real(config.usersExportPath, config.sambaPasswdPath),
    },
  ];
  if (includeAppdata) {
    categories.push({
      id: 'appdata',
      label: 'Appdata',
      description: "Application data - everything under this host's configured appdata root(s).",
      paths: [...config.appsBindRoots],
    });
  }
  return categories;
}

/** Flattened, existing-only path list - what actually gets archived. Shared by the on-demand
 *  backup route and BackupScheduler so both back up exactly the same things. */
export async function resolveConfigBackupPaths(nmd: NmdClient, settingsStore: SettingsStore, includeAppdata = false): Promise<string[]> {
  const categories = await resolveBackupCategories(nmd, settingsStore, includeAppdata);
  const allPaths = categories.flatMap((c) => c.paths);
  const existing = await Promise.all(allPaths.map(async (p) => ((await pathExists(p)) ? p : null)));
  return existing.filter((p): p is string => p !== null);
}

/** Category ids that actually contributed at least one existing path to a backup archive - what
 *  the `.meta.json` sidecar's own `categories` field records (see backupMeta.ts), computed at
 *  backup-creation time so nothing ever needs to read the archive back to produce it. */
export async function resolveExistingCategoryIds(nmd: NmdClient, settingsStore: SettingsStore, includeAppdata = false): Promise<BackupCategoryId[]> {
  const categories = await resolveBackupCategories(nmd, settingsStore, includeAppdata);
  const withExistence = await Promise.all(
    categories.map(async (c) => ({ id: c.id, exists: (await Promise.all(c.paths.map(pathExists))).some(Boolean) })),
  );
  return withExistence.filter((c) => c.exists).map((c) => c.id);
}

async function pathExists(p: string): Promise<boolean> {
  if (!p) return false;
  try {
    await stat(p);
    return true;
  } catch {
    return false;
  }
}

/** Which category (if any) an archive member - a tar path like "etc/samba/smb.conf", relative,
 *  no leading "/" - belongs to. A category's own paths are absolute; matched either as an exact
 *  file or as a member living under a directory category ('appdata''s bind-mount roots). */
export function categoryForMember(member: string, categories: BackupCategory[]): BackupCategoryId | null {
  for (const cat of categories) {
    for (const p of cat.paths) {
      const rel = p.replace(/^\//, '');
      if (member === rel || member.startsWith(`${rel}/`)) return cat.id;
    }
  }
  return null;
}

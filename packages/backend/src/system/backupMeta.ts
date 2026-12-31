import { readFile, rm, writeFile } from 'node:fs/promises';
import type { BackupScope } from '../settings/types.js';
import type { BackupCategoryId } from './backupCatalog.js';

/** The `.meta.json` sidecar written next to every backup archive, so a listing can show what's in
 *  a backup without opening it. */
export interface BackupMeta {
  version: 1;
  createdAt: string; // ISO 8601
  scope: BackupScope;
  categories: BackupCategoryId[];
}

export const META_SUFFIX = '.meta.json';

/** Swaps an archive's trailing ARCHIVE_EXT (or a pre-".nrb" archive's LEGACY_ARCHIVE_EXT) for
 *  ".meta.json". */
export function metaPathFor(archivePath: string): string {
  return archivePath.replace(/\.(nrb|tar\.gz)$/, META_SUFFIX);
}

export function metaNameFor(archiveName: string): string {
  return archiveName.replace(/\.(nrb|tar\.gz)$/, META_SUFFIX);
}

export function buildMeta(scope: BackupScope, categories: BackupCategoryId[]): BackupMeta {
  return { version: 1, createdAt: new Date().toISOString(), scope, categories };
}

export async function writeMetaSidecar(archivePath: string, meta: BackupMeta): Promise<void> {
  await writeFile(metaPathFor(archivePath), JSON.stringify(meta, null, 2), 'utf8');
}

/**
 * A missing or unparsable sidecar reads as "categories unknown" (null), not an error.
 */
export async function readMetaSidecar(archivePath: string): Promise<BackupMeta | null> {
  try {
    const raw = await readFile(metaPathFor(archivePath), 'utf8');
    return JSON.parse(raw) as BackupMeta;
  } catch {
    return null;
  }
}

export async function deleteMetaSidecar(archivePath: string): Promise<void> {
  await rm(metaPathFor(archivePath), { force: true }).catch(() => {});
}

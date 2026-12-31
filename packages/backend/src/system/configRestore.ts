import { createReadStream } from 'node:fs';
import { createHash, randomUUID } from 'node:crypto';
import { chmod, chown, copyFile, lstat, mkdir, mkdtemp, open, readFile, readlink, readdir, rename, rm, rmdir, symlink, unlink, utimes, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { HttpError } from '../httpError.js';
import { config } from '../config.js';
import type { NmdClient, NmdStatusResponse } from '../nmd/index.js';
import type { SettingsStore } from '../settings/index.js';
import { categoryForMember, resolveBackupCategories, type BackupCategoryId } from './backupCatalog.js';
import { runSudoMaybe } from './procUtil.js';

interface StagedRestore {
  filePath: string;
  uploadedAt: number;
}

// Same shape as routes/array.ts's own stagedImports (single-admin, upload-then-decide, in-memory,
// swept lazily) - kept as its own independent map rather than sharing that one, since these are a
// different kind of archive (a config tar.gz, not a 4096-byte superblock) with no reason to share
// token space.
const stagedRestores = new Map<string, StagedRestore>();
const STAGING_TTL_MS = 30 * 60 * 1000;

export function sweepStagedRestores(): void {
  const cutoff = Date.now() - STAGING_TTL_MS;
  for (const [token, staged] of stagedRestores) {
    if (staged.uploadedAt < cutoff) {
      stagedRestores.delete(token);
      unlink(staged.filePath).catch(() => {});
    }
  }
}

export function stageRestoreFile(token: string, filePath: string): void {
  stagedRestores.set(token, { filePath, uploadedAt: Date.now() });
}

export function getStagedRestore(token: string): StagedRestore | undefined {
  return stagedRestores.get(token);
}

export function dropStagedRestore(token: string): void {
  stagedRestores.delete(token);
}

interface RestoreTransactionOptions {
  /** Filesystem root used by tests; production defaults to the host root. */
  rootDir?: string;
  /** Persistent state directory used by tests; production lives beside settings.json. */
  stateDir?: string;
}

type FileState = { kind: 'file'; sha256: string; mode: number; uid: number; gid: number; atimeMs?: number; mtimeMs?: number };
type SymlinkState = { kind: 'symlink'; target: string };
type MissingState = { kind: 'missing' };
type PathState = FileState | SymlinkState | MissingState;
type NextState = FileState | SymlinkState;

interface JournalEntry {
  target: string;
  old: PathState;
  backupFile: string | null;
  next: NextState;
}

interface RestoreJournal {
  version: 1;
  transactionId: string;
  undoDirectory: string;
  createdDirectories: string[];
  entries: JournalEntry[];
}

const JOURNAL_NAME = 'restore-journal.json';
const TEMP_NAME_PREFIX = '.aegis-restore-';
let restoreQueue: Promise<void> = Promise.resolve();

function defaultRestoreStateDir(): string {
  return path.join(path.dirname(config.settingsConfigPath), 'config-restore');
}

function journalPath(stateDir: string): string {
  return path.join(stateDir, JOURNAL_NAME);
}

function assertSafeMember(member: string): void {
  const parts = member.split('/');
  if (!member || member.startsWith('/') || member.includes('\\') || member.includes('\0') || parts.some((part) => !part || part === '.' || part === '..')) {
    throw new HttpError(400, `Unsafe archive member path: ${member}`);
  }
}

function assertWithinRoot(rootDir: string, target: string): void {
  const relative = path.relative(rootDir, target);
  if (!relative || relative === '..' || relative.startsWith(`..${path.sep}`) || path.isAbsolute(relative)) {
    throw new Error(`Restore target escapes its configured root: ${target}`);
  }
}

async function hashFile(filePath: string): Promise<string> {
  const hash = createHash('sha256');
  for await (const chunk of createReadStream(filePath)) hash.update(chunk as Buffer);
  return hash.digest('hex');
}

async function readPathState(filePath: string): Promise<PathState> {
  let info;
  try {
    info = await lstat(filePath);
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === 'ENOENT') return { kind: 'missing' };
    throw err;
  }
  if (info.isSymbolicLink()) return { kind: 'symlink', target: await readlink(filePath) };
  if (!info.isFile()) throw new Error(`Restore target is not a regular file or symbolic link: ${filePath}`);
  return {
    kind: 'file',
    sha256: await hashFile(filePath),
    mode: info.mode & 0o7777,
    uid: info.uid,
    gid: info.gid,
    atimeMs: info.atimeMs,
    mtimeMs: info.mtimeMs,
  };
}

function samePathState(a: PathState, b: PathState): boolean {
  if (a.kind !== b.kind) return false;
  if (a.kind === 'missing' && b.kind === 'missing') return true;
  if (a.kind === 'symlink' && b.kind === 'symlink') return a.target === b.target;
  if (a.kind === 'file' && b.kind === 'file') return a.sha256 === b.sha256 && a.mode === b.mode && a.uid === b.uid && a.gid === b.gid;
  return false;
}

async function syncFile(filePath: string): Promise<void> {
  const handle = await open(filePath, 'r');
  try {
    await handle.sync();
  } finally {
    await handle.close();
  }
}

async function syncDirectory(dirPath: string): Promise<void> {
  const handle = await open(dirPath, 'r');
  try {
    await handle.sync();
  } finally {
    await handle.close();
  }
}

async function ensureNoSymlinkParents(rootDir: string, target: string): Promise<string[]> {
  assertWithinRoot(rootDir, target);
  const relativeParent = path.relative(rootDir, path.dirname(target));
  const parts = relativeParent ? relativeParent.split(path.sep) : [];
  const missing: string[] = [];
  let current = rootDir;
  let firstMissing = false;
  for (const part of parts) {
    current = path.join(current, part);
    if (firstMissing) {
      missing.push(current);
      continue;
    }
    try {
      const info = await lstat(current);
      if (info.isSymbolicLink() || !info.isDirectory()) throw new Error(`Restore target has an unsafe parent: ${current}`);
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code !== 'ENOENT') throw err;
      firstMissing = true;
      missing.push(current);
    }
  }
  return missing;
}

function restoreTempPath(target: string, transactionId: string, index: number): string {
  return path.join(path.dirname(target), `${TEMP_NAME_PREFIX}${transactionId}-${index}.tmp`);
}

function parseJournal(raw: string): RestoreJournal {
  const value = JSON.parse(raw) as Partial<RestoreJournal>;
  if (value.version !== 1 || typeof value.transactionId !== 'string' || !/^[-\w]+$/.test(value.transactionId)) throw new Error('Invalid config restore journal header.');
  if (typeof value.undoDirectory !== 'string' || path.basename(value.undoDirectory) !== value.undoDirectory || !value.undoDirectory.startsWith('undo-')) {
    throw new Error('Invalid config restore journal undo directory.');
  }
  if (!Array.isArray(value.createdDirectories) || !value.createdDirectories.every((entry) => typeof entry === 'string' && path.isAbsolute(entry))) throw new Error('Invalid config restore journal directories.');
  if (!Array.isArray(value.entries)) throw new Error('Invalid config restore journal entries.');
  const validState = (state: unknown, allowMissing: boolean): state is PathState => {
    if (!state || typeof state !== 'object') return false;
    const candidate = state as Partial<PathState>;
    if (candidate.kind === 'missing') return allowMissing;
    if (candidate.kind === 'symlink') return typeof (candidate as SymlinkState).target === 'string';
    if (candidate.kind !== 'file') return false;
    const file = candidate as Partial<FileState>;
    return typeof file.sha256 === 'string' && /^[a-f0-9]{64}$/.test(file.sha256) && Number.isInteger(file.mode) && Number.isInteger(file.uid) && Number.isInteger(file.gid);
  };
  if (!value.entries.every((entry) => {
    if (!entry || typeof entry !== 'object') return false;
    const candidate = entry as Partial<JournalEntry>;
    if (typeof candidate.target !== 'string' || !path.isAbsolute(candidate.target)) return false;
    if (!validState(candidate.old, true) || !validState(candidate.next, false)) return false;
    if (candidate.old.kind === 'file') return typeof candidate.backupFile === 'string' && /^\d+$/.test(candidate.backupFile);
    return candidate.backupFile === null;
  })) throw new Error('Invalid config restore journal entries.');
  return value as RestoreJournal;
}

async function saveJournal(stateDir: string, journal: RestoreJournal): Promise<void> {
  const temp = path.join(stateDir, `${JOURNAL_NAME}.${journal.transactionId}.tmp`);
  await writeFile(temp, JSON.stringify(journal), { encoding: 'utf8', mode: 0o600, flag: 'wx' });
  await chmod(temp, 0o600);
  await syncFile(temp);
  await rename(temp, journalPath(stateDir));
  await syncDirectory(stateDir);
}

async function removeJournal(stateDir: string, undoDirectory: string): Promise<void> {
  await unlink(journalPath(stateDir)).catch((err) => {
    if ((err as NodeJS.ErrnoException).code !== 'ENOENT') throw err;
  });
  await syncDirectory(stateDir);
  await rm(path.join(stateDir, undoDirectory), { recursive: true, force: true });
}

async function replaceWithOldState(stateDir: string, journal: RestoreJournal, entry: JournalEntry, index: number): Promise<void> {
  const temp = restoreTempPath(entry.target, journal.transactionId, index);
  await unlink(temp).catch(() => {});
  if (entry.old.kind === 'missing') {
    await unlink(entry.target).catch((err) => {
      if ((err as NodeJS.ErrnoException).code !== 'ENOENT') throw err;
    });
    return;
  }
  if (entry.old.kind === 'symlink') {
    await symlink(entry.old.target, temp);
    await rename(temp, entry.target);
    return;
  }
  if (!entry.backupFile || path.basename(entry.backupFile) !== entry.backupFile) throw new Error(`Invalid undo file for ${entry.target}`);
  const backup = path.join(stateDir, journal.undoDirectory, entry.backupFile);
  await copyFile(backup, temp);
  await chmod(temp, entry.old.mode);
  await chown(temp, entry.old.uid, entry.old.gid);
  await utimes(temp, new Date(entry.old.atimeMs ?? Date.now()), new Date(entry.old.mtimeMs ?? Date.now()));
  await syncFile(temp);
  await rename(temp, entry.target);
}

async function rollbackJournal(stateDir: string, rootDir: string, journal: RestoreJournal): Promise<void> {
  for (let index = journal.entries.length - 1; index >= 0; index--) {
    const entry = journal.entries[index];
    if (!entry || typeof entry.target !== 'string') throw new Error('Invalid config restore journal target.');
    assertWithinRoot(rootDir, entry.target);
    const current = await readPathState(entry.target);
    if (samePathState(current, entry.old)) continue;
    if (!samePathState(current, entry.next)) throw new Error(`Config restore target changed during recovery; refusing to overwrite ${entry.target}`);
    await replaceWithOldState(stateDir, journal, entry, index);
  }
  for (const dirPath of [...journal.createdDirectories].reverse()) {
    assertWithinRoot(rootDir, dirPath);
    await rmdir(dirPath).catch((err) => {
      if ((err as NodeJS.ErrnoException).code !== 'ENOENT' && (err as NodeJS.ErrnoException).code !== 'ENOTEMPTY' && (err as NodeJS.ErrnoException).code !== 'EEXIST') throw err;
    });
  }
  for (let index = 0; index < journal.entries.length; index++) {
    const entry = journal.entries[index];
    if (entry) await unlink(restoreTempPath(entry.target, journal.transactionId, index)).catch(() => {});
  }
}

/** Rolls back an interrupted restore before services read any restored configuration. */
export async function recoverInterruptedConfigRestore(options: RestoreTransactionOptions = {}): Promise<void> {
  const rootDir = path.resolve(options.rootDir ?? '/');
  const stateDir = path.resolve(options.stateDir ?? defaultRestoreStateDir());
  let raw: string;
  try {
    raw = await readFile(journalPath(stateDir), 'utf8');
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code !== 'ENOENT') throw err;
    const leftovers = await readdir(stateDir, { withFileTypes: true }).catch((readErr: NodeJS.ErrnoException) => {
      if (readErr.code === 'ENOENT') return [];
      throw readErr;
    });
    for (const entry of leftovers) {
      if (entry.isDirectory() && entry.name.startsWith('undo-')) await rm(path.join(stateDir, entry.name), { recursive: true, force: true });
      if (entry.isFile() && entry.name.startsWith(`${JOURNAL_NAME}.`) && entry.name.endsWith('.tmp')) await unlink(path.join(stateDir, entry.name)).catch(() => {});
    }
    return;
  }
  const journal = parseJournal(raw);
  await rollbackJournal(stateDir, rootDir, journal);
  await removeJournal(stateDir, journal.undoDirectory);
}

/** Lists a config backup archive's members without extracting anything - `tar -tzf`, splitting
 *  on newlines. GNU tar strips the leading "/" from absolute paths when creating an archive (see
 *  streamConfigBackup/writeConfigBackupToFile, which archive absolute paths directly), so members
 *  come back relative to "/" - re-prepend it before comparing against a real absolute path. */
export async function listArchiveMembers(filePath: string): Promise<string[]> {
  const { stdout } = await runSudoMaybe('tar', ['-tzf', filePath]);
  return stdout
    .split('\n')
    .filter((line) => line.length > 0);
}

/** Same "nothing assigned yet" signal the frontend's onboarding wizard already uses
 *  (deriveStartStep() in OnboardingWizard.tsx) - every disk slot has an empty disk_id. Re-derived
 *  here rather than trusted from a client-supplied flag, since this gates whether the array
 *  superblock is allowed into the restore at all. */
export function isArrayBlank(status: NmdStatusResponse): boolean {
  return status.disks.every((disk) => !disk.disk_id);
}

/** Read the live restore safety state once so blank/stopped decisions cannot use different
 *  snapshots. Unknown state is never equivalent to a blank, stopped array. */
export async function getRestoreArrayState(nmd: NmdClient): Promise<{ arrayIsBlank: boolean; arrayStopped: boolean }> {
  let status;
  try {
    status = await nmd.getStatus();
  } catch {
    throw new HttpError(503, 'Cannot verify array state. Try again when the storage service is available.');
  }
  return {
    arrayIsBlank: isArrayBlank(status),
    arrayStopped: status.array.state !== 'STARTED',
  };
}

/**
 * Extracts exactly `members` (a subset of what listArchiveMembers() returned - the caller decides
 * which ones, e.g. dropping the superblock member when isArrayBlank() said no) from `filePath`
 * back onto the real filesystem at their original absolute locations. `-C /` plus naming each
 * member explicitly means untouched members (the ones left out) are never even read, let alone
 * written - not a full-archive extract followed by cleanup.
 *
 * Drops bare directory members (tar -tzf lists them with a trailing "/", e.g. "etc/nonraid/")
 * before extracting - confirmed live that GNU tar, given a directory member and a file inside it
 * as two separate named extraction targets in the same invocation, fails the file with "Not found
 * in archive" even though it's really there. Harmless to drop: extracting any file always creates
 * its parent directories anyway, so a bare directory entry never carried anything the file
 * extractions wouldn't already produce.
 */
export async function restoreArchiveMembers(filePath: string, members: string[], options: RestoreTransactionOptions = {}): Promise<void> {
  const fileMembers = [...new Set(members.filter((member) => !member.endsWith('/')))];
  if (fileMembers.length === 0) return;
  for (const member of fileMembers) assertSafeMember(member);

  const rootDir = path.resolve(options.rootDir ?? '/');
  const stateDir = path.resolve(options.stateDir ?? defaultRestoreStateDir());
  const operation = restoreQueue.catch(() => {}).then(async () => {
    await recoverInterruptedConfigRestore({ rootDir, stateDir });
    await mkdir(stateDir, { recursive: true, mode: 0o700 });
    await chmod(stateDir, 0o700);

    const stageDir = await mkdtemp(path.join(os.tmpdir(), 'aegis-config-restore-'));
    try {
      // Extract each selected member into its own private directory. A different archive member
      // cannot plant a symlink parent that a later selected member would follow during extraction.
      // Omit archive ownership; existing destination ownership is retained.
      for (let index = 0; index < fileMembers.length; index++) {
        const member = fileMembers[index];
        if (!member) continue;
        const memberStage = path.join(stageDir, String(index));
        await mkdir(memberStage);
        await runSudoMaybe('tar', ['-xzf', filePath, '-C', memberStage, '--no-same-owner', '--no-recursion', '--', member]);
      }

      const transactionId = randomUUID();
      const undoDirectory = `undo-${transactionId}`;
      const undoPath = path.join(stateDir, undoDirectory);
      await mkdir(undoPath, { mode: 0o700 });
      await chmod(undoPath, 0o700);

      const createdDirectories: string[] = [];
      const entries: JournalEntry[] = [];
      const stagedSymlinks = new Set<string>();
      for (let index = 0; index < fileMembers.length; index++) {
        const member = fileMembers[index];
        if (!member) continue;
        const stagedInfo = await lstat(path.resolve(stageDir, String(index), ...member.split('/')));
        if (stagedInfo.isSymbolicLink()) stagedSymlinks.add(member);
      }
      for (let index = 0; index < fileMembers.length; index++) {
        const member = fileMembers[index];
        if (!member) continue;
        const memberParts = member.split('/');
        for (let length = 1; length < memberParts.length; length++) {
          if (stagedSymlinks.has(memberParts.slice(0, length).join('/'))) {
            throw new HttpError(400, `Archive member traverses a selected symbolic link: ${member}`);
          }
        }
        const memberStage = path.join(stageDir, String(index));
        const stagePath = path.resolve(memberStage, ...member.split('/'));
        const stageRelative = path.relative(memberStage, stagePath);
        if (!stageRelative || stageRelative.startsWith('..') || path.isAbsolute(stageRelative)) throw new HttpError(400, `Unsafe archive member path: ${member}`);

        let parent = memberStage;
        const parts = member.split('/');
        for (const part of parts.slice(0, -1)) {
          parent = path.join(parent, part);
          const parentInfo = await lstat(parent);
          if (parentInfo.isSymbolicLink() || !parentInfo.isDirectory()) throw new HttpError(400, `Archive member traverses an unsafe parent: ${member}`);
        }
        const stagedInfo = await lstat(stagePath);
        if (!stagedInfo.isFile() && !stagedInfo.isSymbolicLink()) throw new HttpError(400, `Unsupported archive member type: ${member}`);

        const target = path.resolve(rootDir, ...member.split('/'));
        const missing = await ensureNoSymlinkParents(rootDir, target);
        createdDirectories.push(...missing);
        const old = await readPathState(target);
        const next: NextState = stagedInfo.isSymbolicLink()
          ? { kind: 'symlink', target: await readlink(stagePath) }
          : {
              kind: 'file',
              sha256: await hashFile(stagePath),
              mode: old.kind === 'file' ? old.mode : stagedInfo.mode & 0o777,
              uid: old.kind === 'file' ? old.uid : (process.getuid?.() ?? 0),
              gid: old.kind === 'file' ? old.gid : (process.getgid?.() ?? 0),
            };
        let backupFile: string | null = null;
        if (old.kind === 'file') {
          backupFile = String(index);
          const backupPath = path.join(undoPath, backupFile);
          await copyFile(target, backupPath);
          await chmod(backupPath, 0o600);
          await syncFile(backupPath);
        }
        entries.push({ target, old, backupFile, next });
      }

      const journal: RestoreJournal = {
        version: 1,
        transactionId,
        undoDirectory,
        createdDirectories: [...new Set(createdDirectories)],
        entries,
      };
      await syncDirectory(undoPath);
      await saveJournal(stateDir, journal);

      try {
        for (let index = 0; index < fileMembers.length; index++) {
          const member = fileMembers[index];
          const entry = entries[index];
          if (!member || !entry) continue;
          const stagePath = path.resolve(stageDir, String(index), ...member.split('/'));
          for (const dirPath of journal.createdDirectories) {
            await mkdir(dirPath, { recursive: true, mode: 0o755 });
          }
          const temp = restoreTempPath(entry.target, transactionId, index);
          if (entry.next.kind === 'symlink') {
            await symlink(entry.next.target, temp);
          } else {
            await copyFile(stagePath, temp);
            await chmod(temp, entry.next.mode);
            await chown(temp, entry.next.uid, entry.next.gid);
            await syncFile(temp);
          }
          await rename(temp, entry.target);
          await syncDirectory(path.dirname(entry.target));
        }
        await removeJournal(stateDir, undoDirectory);
      } catch (err) {
        try {
          await rollbackJournal(stateDir, rootDir, journal);
          await removeJournal(stateDir, undoDirectory);
        } catch (rollbackError) {
          throw new Error(`Restore failed and rollback needs startup recovery: ${(rollbackError as Error).message}`, { cause: err });
        }
        throw err;
      }
    } finally {
      await rm(stageDir, { recursive: true, force: true });
    }
  });
  restoreQueue = operation.catch(() => {});
  return operation;
}

export interface RestorePreviewData {
  entries: { path: string; isSuperblock: boolean }[];
  categories: { id: BackupCategoryId; label: string; description: string; entries: string[] }[];
  arrayIsBlank: boolean;
  arrayStopped: boolean;
}

/**
 * Everything /system/backup/restore/preview needs to compute from an already-on-disk archive -
 * shared by every way of getting there (a fresh browser upload or a file already sitting at the
 * Local Backups destination). Doesn't
 * stage the file or mint a token itself - callers do that with stageRestoreFile() right after,
 * since only they know whether the file needs cleaning up on their own error paths first (e.g. the
 * upload route unlinking a bad upload before this ever throws).
 *
 * `includeAppdata` is always on here (unlike resolveBackupCategories()'s own default) - a restore
 * preview has to recognize an 'appdata' member if the archive happens to have one (built by a
 * "config backups + appdata" run) or it silently falls into no category at
 * all and can never be selected or restored, even though it's sitting right there in the archive.
 */
export async function buildRestorePreview(nmd: NmdClient, settingsStore: SettingsStore, filePath: string): Promise<RestorePreviewData> {
  const members = await listArchiveMembers(filePath);
  if (members.length === 0) throw new HttpError(400, 'Archive is empty or not a valid config backup.');

  const superblockPath = await nmd.getSuperblockPath();
  const superblockMember = superblockPath.replace(/^\//, '');
  const { arrayIsBlank, arrayStopped } = await getRestoreArrayState(nmd);

  const categories = await resolveBackupCategories(nmd, settingsStore, true);
  // Directory members (e.g. "etc/nonraid/") are counted in their category's totals below but
  // dropped from the flat `entries` shown per-member - same reasoning restoreArchiveMembers()
  // itself already has for not extracting them: a bare directory carries nothing the file
  // members inside it don't already imply.
  const categories_ = categories
    .map((cat) => ({
      id: cat.id,
      label: cat.label,
      description: cat.description,
      entries: members.filter((m) => !m.endsWith('/') && categoryForMember(m, categories) === cat.id).map((m) => `/${m}`),
    }))
    .filter((c) => c.entries.length > 0);

  return {
    entries: members.map((m) => ({ path: `/${m}`, isSuperblock: m === superblockMember })),
    categories: categories_,
    arrayIsBlank,
    arrayStopped,
  };
}

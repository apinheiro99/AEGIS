import { realpath } from 'node:fs/promises';
import { PathSandbox, SandboxError, assertValidSegmentName as sharedAssertValidSegmentName, isMountPoint as sharedIsMountPoint } from '@aegis/shared/path-sandbox';
import type { ResolvedPath as SharedResolvedPath } from '@aegis/shared/path-sandbox';
import { config } from '../config.js';
import { HttpError } from '../httpError.js';

// Thin wrapper over @aegis/shared/path-sandbox, preserving every call
// site's existing signature. This wrapper caches the one resolved root this backend process
// uses, and translate the shared package's process-agnostic SandboxError
// into this app's own HttpError so every existing catch site keeps working
// unchanged.

export type ResolvedPath = SharedResolvedPath;

export function assertValidSegmentName(name: unknown): asserts name is string {
  try {
    sharedAssertValidSegmentName(name);
  } catch (err) {
    throw toHttpError(err);
  }
}

function toHttpError(err: unknown): HttpError {
  if (err instanceof SandboxError) return new HttpError(err.status, err.message);
  return err instanceof Error ? new HttpError(500, err.message) : new HttpError(500, String(err));
}

/**
 * A directory whose device id differs from its parent's is a mount point -
 * a share's own root (bind-mounted or mergerfs-pooled, see
 * shares/applier/realApplier.ts) or an array disk's own filesystem
 * (/mnt/disk1, etc). The OS refuses to rmdir/rename over an active mount
 * (EBUSY), so operations that would do that should say so clearly up front
 * instead of surfacing that raw error.
 */
export async function isMountPoint(absPath: string): Promise<boolean> {
  return sharedIsMountPoint(absPath);
}

// Resolved once and cached - /mnt isn't expected to move during the process's
// lifetime. Not cached on failure, so a backend started before disks are
// mounted will pick it up on a later request rather than staying broken.
let cachedRoot: string | null = null;
let cachedSandbox: PathSandbox | null = null;

async function sandbox(): Promise<PathSandbox> {
  if (cachedSandbox && cachedRoot) return cachedSandbox;
  let root: string;
  try {
    root = await realpath(config.browseRoot);
  } catch {
    throw new HttpError(500, `Browse root "${config.browseRoot}" does not exist or is not mounted.`);
  }
  cachedRoot = root;
  cachedSandbox = new PathSandbox(root, config.browseDefaultPath);
  return cachedSandbox;
}

/**
 * Resolves an administrative path against the fixed path root (config.browseRoot, "/mnt" by
 * default) and verifies the fully-resolved target remains inside that root.
 *
 * An empty/missing path resolves to config.browseDefaultPath ("/mnt/user").
 */
export async function resolveExisting(requestPath: string): Promise<ResolvedPath> {
  try {
    return await (await sandbox()).resolveExisting(requestPath);
  } catch (err) {
    throw toHttpError(err);
  }
}

/**
 * Resolves a location for something that does not exist yet. The parent
 * directory must already exist inside the browse root (checked via
 * `resolveExisting`, so it inherits the same symlink-escape protection); the
 * final segment is validated as a plain name, never a traversal.
 */
export async function resolveForCreate(parentPath: string, newName: unknown): Promise<ResolvedPath> {
  try {
    return await (await sandbox()).resolveForCreate(parentPath, newName);
  } catch (err) {
    throw toHttpError(err);
  }
}

# AEGIS backend API

Full HTTP API reference. Config is plain environment variables, read once at startup with defaults
when unset - see the `str(...)`/`num(...)` calls in `packages/backend/src/config.ts` for the full
list. The backend runs as root because the host tools it calls (`nmdctl`, `smartctl`,
`mount`/`mergerfs`, `useradd`/`smbpasswd`, ...) need root. See `docs/architecture.md` for which
module owns which subsystem.

## Conventions

- **Base path**: every route below is mounted under `/api` (e.g. `GET /status` in this doc means
  `GET /api/status`).
- **Auth**: every route requires a valid session cookie or `Authorization: Bearer <token>` *except*
  `GET /api/health` and the `/api/auth/*` routes that are listed as public in the Auth section. A
  request with neither gets `401`.
- **Errors**: `{ error: string }`. Status is usually `400` (bad request/validation), `404` (not
  found), `409` (conflict - name already exists, a queued operation is already running, etc.), or
  `502` (the underlying command failed - nmdctl/smartctl/mergerfs/Samba/openssl/...). A handful of
  endpoints (noted below) use `HttpError`, which carries its own specific status.
- **Streaming (NDJSON)**: endpoints that can take a while (storage migrations, bulk file operations,
  installs) respond `200` immediately with `Content-Type: application/x-ndjson` and write one JSON
  object per line as the operation progresses: `{"type":"progress",...}` events, then a final
  `{"type":"done","result":...}` or `{"type":"error","message":...}` line. These are marked **NDJSON**
  below.
- **Background jobs**: a few long-running operations (Empty Disk, the disk-add queue) run detached
  server-side and are polled via a separate `GET .../status` route - marked **background job** below.

| Method | Path | Body/Params | Response / Notes |
|---|---|---|---|
| GET | `/health` | - | `{ ok: true }`. No auth required - used for liveness checks. |

## Status & Array

| Method | Path | Body/Params | Response / Notes |
|---|---|---|---|
| GET | `/status` | - | Full `nmdctl status -o json` passthrough (`NmdStatus`). `404` with `code: "ARRAY_NOT_CONFIGURED"` on a fresh install with no array ever created (not a `502`) - the frontend uses this to route into onboarding. |
| POST | `/array/start` | - | Starts the array, mounts every disk's filesystem, remounts shares. Reapplies the persisted turbo-write preference (the driver forgets it across stop/start). |
| POST | `/array/stop` | - | Unmounts every share, then every disk, then stops the array (in that order - a share's mergerfs/bind mount holds a live reference nmdctl has no idea about). |
| POST | `/array/shrink` | `{ dropSlots: number[] }` | Unmounts, drops the listed slots, remounts. |
| POST | `/array/reload-driver` | - | Recovery action for a stuck/error array state. |
| PUT | `/array/label` | `{ label: string }` | Sets/clears the array's display label. |
| POST | `/array/persist-layout` | - | Persists a healthy volatile array layout to the NonRAID superblock without rebuilding valid parity. |
| POST | `/parity/:action` | `:action` = `CORRECT` \| `NOCORRECT` \| `PAUSE` \| `RESUME` \| `CANCEL` | `nmdctl check <action>`. `400` on an invalid action. |

### Array import wizard (superblock `.dat` import)

Preview-then-commit: nothing on disk changes until `/array/import/commit`.

| Method | Path | Body/Params | Response / Notes |
|---|---|---|---|
| GET | `/array/import/default-path` | - | `{ path, exists }` - where nmdctl itself looks for a superblock by default. |
| GET | `/array/import/browse-root` | `?path=` | Lists real subdirectories and `.dat` files under an absolute path on the host's root filesystem (read-only). |
| POST | `/array/import/preview` | multipart `file` | Parses the uploaded superblock (no side effects), matches each slot against currently-connected disks, flags a parity-too-small risk. Returns a `token` for `/commit`. |
| POST | `/array/import/preview-from-path` | `{ path }` | Same preview, sourced from a `.dat` already on the host instead of an upload. |
| POST | `/array/import/commit` | `{ token }` | Re-validates against live disk state, unmounts everything, imports the superblock. `409` if any disk has a size mismatch against it (hard-blocks, no override). `400` if the preview token expired (30 min TTL) or was already used. |

## Disks

| Method | Path | Body/Params | Response / Notes |
|---|---|---|---|
| GET | `/disks/available` | - | Unassigned devices eligible to be added, excluding anything already claimed by the disk-add queue. |
| POST | `/disks/:slot/add` | `{ device, autoStart? }` | `:slot` 0-29 (0/29 = parity, 1-28 = data). `device` must currently appear in `/disks/available`. |
| POST | `/disks/:slot/replace` | `{ device }` | `409` if a queued disk operation is already running. |
| POST | `/disks/:slot/restore` | - | Restores a disk that was previously unassigned. `HttpError`: `409` if the array is running, `404` if the slot isn't a pending uncommitted unassign or the original device can't be found, `409` if its recorded identity/size doesn't match. |
| POST | `/disks/:slot/format` | `{ force? }` | Formats as XFS. `force: true` overwrites an existing filesystem. `409` if the queue is busy. |
| POST | `/disks/:slot/mount` | - | Mounts every currently-unmounted disk (nmdctl has no per-slot mount command), then reports whether `:slot` ended up mounted. |
| POST | `/disks/:slot/unassign` | - | `409` if the queue is busy. `HttpError`: `409` if the array is running, `404` if no disk is assigned to the slot, `409` if unassigning would leave more missing disks than parity can cover. |
| POST | `/disks/:slot/spin-down` | - | `409` if a parity check/clear is active. |
| POST | `/disks/:slot/spin-up` | - | |
| GET | `/disks/:slot/smart` | - | SMART attributes for the disk in this slot. |
| POST | `/disks/:slot/smart/self-test` | `{ type }` - `short` \| `long` \| `conveyance` | |
| POST | `/disks/:slot/benchmark/read` | `{ durationSeconds? }` | `409` if a parity check/clear is active. |
| POST | `/disks/:slot/benchmark/write` | `{ durationSeconds? }` | `400` if the disk isn't currently mounted. |
| POST | `/disks/benchmark/read-device` | `{ device, durationSeconds? }` | Same as the per-slot read benchmark, for an unassigned device. |

### Disk queue (background job)

Serializes disk-add and parity operations that can't safely run concurrently.

| Method | Path | Body/Params | Response / Notes |
|---|---|---|---|
| GET | `/disk-queue/status` | - | Current queue contents/state. |
| POST | `/disk-queue/batch` | `{ create: boolean, disks: [{ slot, device, diskId }] }` | Queues a full initial layout (`create: true`) or a data-only batch expansion. Configuration only - does not start the array or parity. |
| POST | `/disk-queue/replace-batch` | `{ replacements: [{ slot, device, diskId }] }` | Queues a multi-disk replacement, limited by parity tolerance. |
| POST | `/disk-queue/parity` | `{ device }` | Enqueues adding `device` to the first free parity slot (0, then 29). `409` if both are taken. |
| POST | `/disk-queue/data` | `{ device }` | Enqueues adding `device` to the first free data slot (1-28). `409` if none are free. |
| POST | `/disk-queue/:id/retry` | - | Retries a failed queue item. |
| DELETE | `/disk-queue/:id` | - | Removes one item. |
| POST | `/disk-queue/clear` | - | Clears the whole queue. |

### Empty Disk and disk removal (background job)

| Method | Path | Body/Params | Response / Notes |
|---|---|---|---|
| POST | `/disks/:slot/empty/plan` | - | `:slot` 1-28. Simulates moving the slot's files onto the rest of the array; refuses to start if anything doesn't fit anywhere. |
| POST | `/disks/:slot/empty/start` | - | Starts the real move as a background job. |
| POST | `/disks/empty/batch/start` | `{ slots: number[] }` | Evacuates multiple data disks, excluding all selected slots as destinations. |
| GET | `/disks/empty/batch/status` | - | Poll target for batch evacuation progress. |
| POST | `/disks/empty/batch/commit` | `{ slots: number[] }` | Removes a successfully evacuated disk set in one topology reconfiguration and updates shares. |
| POST | `/disks/:slot/remove/start` | - | Starts removing the slot's disk from the array. |
| POST | `/disks/empty/cancel` | - | Cancels after finishing whatever file is currently mid-copy. |
| GET | `/disks/empty/status` | - | Poll target for progress. |

## Shares

| Method | Path | Body/Params | Response / Notes |
|---|---|---|---|
| GET | `/shares` | - | `ShareWithStats[]` - config plus live used/total bytes per share. |
| POST | `/shares` | `{ name, disks, allDisks, allocationMethod, protocols, smb?, nfs?, description? }` | `201` on success, `409` if the name exists. |
| PUT | `/shares/:name` | same body as POST | Renaming (body `name` ≠ `:name`) unmounts the old pool and mounts a new one. |
| DELETE | `/shares/:name` | - | Unmounts + un-exports only - never deletes files. |

### Native mergerfs creation policies

`allocationMethod` also accepts: `pfrd`, `lup`, `mfs`, `lus`, `lfs`, `rand`, `ff`, `all`, `newest`,
`eppfrd`, `epmfs`, `eplus`, `eplfs`, `eprand`, `epff`, `epall`, `msppfrd`, `mspmfs`, `msplfs`,
`msplus`. These map directly to mergerfs `category.create` when mounting multi-disk shares.

## SMART

| Method | Path | Body/Params | Response / Notes |
|---|---|---|---|
| GET | `/smart/temperatures` | - | `{ [device]: number \| null }` for every disk currently in the array. |
| GET | `/smart/spin-states` | - | Spin state per array disk. |
| GET | `/smart/health` | - | Pass/fail health status per array disk. |
| GET | `/smart/disk-types` | - | `{ [device]: boolean \| null }` (`true` = SSD, `false` = HDD, `null` = unknown). Cross-checks `lsblk`'s ROTA against smartctl's `rotation_rate`. Cached per process. |
| GET | `/smart/disk-transports` | - | `{ [device]: string \| null }` - `lsblk`'s TRAN (`sata`, `usb`, `nvme`, `sas`, ...). Cached per process. |
| GET | `/smart/by-device` | `?device=` | Full attributes for a disk with no array slot (an unassigned device, or the boot disk). `device` must be a currently-available device or the detected boot device. |

## System

| Method | Path | Body/Params | Response / Notes |
|---|---|---|---|
| GET | `/system` | - | `{ hostname, uptimeSeconds, cpuPercent, memUsedBytes, memTotalBytes }`. |
| GET | `/system/net-live` | - | `{ rxKbS, txKbS }` - independent sampler, polled every 3s while the History page's Live mode is open. |
| POST | `/system/reload-driver` | - | Manual retry of the driver reload a superblock restore already attempts automatically. |
| POST | `/system/restart-services` | - | Restarts SMB and NFS, reloads the driver, then self-restarts AEGIS (drops the connection - the client reconnects automatically). The "make everything take effect" action after a config restore. Each step is best-effort and independent; the response reports each outcome. |
| GET | `/system/boot-disk/backup/config` | - | Streams a config-only backup archive (NonRAID config files, a metrics.db checkpoint, managed users/groups and their SMB passwords). `400` if nothing was found to back up. |
| POST | `/system/backup/run-now` | - | Runs the scheduled config backup on demand, to the configured destination (Settings → Backups). |

## Config restore

Preview-then-commit, same shape as the array import wizard. Two ways to get a preview/token: an
upload, or an archive already sitting at the Local Backups destination. Both feed the same
`/system/backup/restore/commit`, which only cares about the staged token.

Every archive gets a `.meta.json` sidecar recording `{ version, createdAt, scope, categories }`. A
missing sidecar reads as `{ categories: null }`, never an error.

| Method | Path | Body/Params | Response / Notes |
|---|---|---|---|
| POST | `/system/backup/restore/preview` | multipart `file` | Lists archive contents by category, flags the array superblock member and whether restoring it is currently allowed (only when the array has nothing assigned yet). Returns a `token`. |
| GET | `/system/backup/local/list` | - | What's already at the configured Local Backups destination. `{ destDir: string \| null, backups: [{ name, sizeBytes, modifiedAt, categories: string[] \| null }] }`. `destDir: null` and `backups: []` when nothing is configured yet. |
| POST | `/system/backup/local/restore/preview` | `{ name }` | Same preview shape as the upload route, sourced from one of `GET /system/backup/local/list`'s entries. `name` must exactly match a real entry - no arbitrary host path accepted. |
| POST | `/system/backup/restore/commit` | `{ token, categories?: string[] }` | Re-validates fresh (array must be stopped). `categories` omitted restores everything. Best-effort superblock reload if the superblock was restored - a reload failure is reported in the body, not a `502`. When the managed-users export was restored, also recreates missing users/groups (`useradd -u <original uid>` with the captured password hash, never the plaintext) - reported as `usersRestoreResult: { usersCreated, usersSkipped, groupsCreated, groupsSkipped } \| null` and `usersRestoreError: string \| null`. |

## Services

| Method | Path | Body/Params | Response / Notes |
|---|---|---|---|
| GET | `/services` | - | State (`active`/`inactive`/...) of the managed SMB and NFS systemd services. |
| POST | `/services/:id/start` | - | `:id` is `smb` or `nfs`; unknown IDs return `404`. |
| POST | `/services/:id/stop` | - | `:id` is `smb` or `nfs`; unknown IDs return `404`. |
| POST | `/services/:id/restart` | - | `:id` is `smb` or `nfs`; unknown IDs return `404`. |

## Update

Versioning per component. `aegis` (AEGIS itself) uses the latest published GitHub Release (`vYYYY.MM.NNNNNN`) and its CI-built archive, manifest and SHA-256 assets. `nonraid` uses the latest official `qvr/nonraid` DKMS and tools Releases. `installed` is `null` when no release marker is available.

| Method | Path | Body/Params | Response / Notes |
|---|---|---|---|
| GET | `/update/status` | - | Cached result of the last check (`UpdateStatus`) - never hits the network, safe to poll. |
| POST | `/update/check` | - | Live check against GitHub. `UpdateStatus`: `{ nonraid, aegis, checkedAt }`, each component `{ installed, latest, upToDate, checkError, runningMatchesInstalled }` - `upToDate`/`runningMatchesInstalled` are `null` when they can't be determined. |
| GET | `/update/changelog` | `?component=nonraid\|aegis&tag=` | `{ tag, body }` - the GitHub Release body for `tag`, `body: null` when that tag has no Release object. Always `null` for `nonraid`. |
| POST | `/update/apply` | `{ component: 'nonraid'\|'aegis' }` | Re-checks live first; `409` if no update is available. `nonraid`: requires a confirmed stopped array, verifies and installs the official DKMS/tools `.deb` packages, and does not reload the live module. `aegis`: verifies the CI package, stages it, responds, then activates with health check and rollback; the client reconnects automatically. No update runs automatically. `ApplyResult`: `{ ok, message, output }`. |

## Auth

Public (no session required): `GET /auth/status`, `POST /auth/setup`, `POST /auth/login`,
`POST /auth/logout`. Everything else here requires a session or an API token.

**API tokens**: every non-auth route also accepts `Authorization: Bearer <token>` as an alternative
to a session cookie (see `requireAuth`/`AuthService.isAuthenticated`). Creation requires a real
session plus step-up re-auth; revocation only needs a session, and a token can never mint or revoke
itself or another token. The raw token is returned exactly once, at creation time - only a salted
hash persists server-side.

Every token has a `scope`: `'full'` (default, behaves like a session cookie) or `'read-only'`. A
read-only token gets `403` on any request whose method isn't `GET`/`HEAD`/`OPTIONS` - a verb-based
rule, not a per-route allowlist (see `ApiTokenScope` in `packages/backend/src/auth/types.ts`).

| Method | Path | Body/Params | Response / Notes |
|---|---|---|---|
| GET | `/auth/status` | - | `{ configured, authenticated, ... }`. |
| POST | `/auth/setup` | `{ username, password }` | `201`. First-run only - creates the single admin account. |
| POST | `/auth/login` | `{ username, password }` | Rate-limited. |
| POST | `/auth/logout` | - | |
| PUT | `/auth/password` | `{ currentPassword, newPassword }` | |
| POST | `/auth/tokens` | `{ name, scope?, currentPassword }` | Step-up gated. `scope` is `'full'` (default) or `'read-only'`. `201`, `{ id, name, scope, createdAt, token }` - `token` (`nrd_...`) is shown once and never retrievable again. |
| GET | `/auth/tokens` | - | `{ id, name, scope, createdAt, lastUsedAt }[]` - never the hash or raw token. |
| DELETE | `/auth/tokens/:id` | - | Session-gated only (not step-up) - revokes one token immediately. |

## Users & Groups

Managed accounts/groups only - uid/gid ≥ `USERS_UID_RANGE_START` (default `20000`).

| Method | Path | Body/Params | Response / Notes |
|---|---|---|---|
| GET | `/users` | - | |
| POST | `/users` | `{ username, password, groups }` | `201`, `409` if the username exists. |
| PUT | `/users/:username` | `{ password?, groups? }` | Either field optional - omit to leave unchanged. |
| DELETE | `/users/:username` | - | Also purges the user from every share's access list and resyncs `smb.conf`. |
| GET | `/users/:username/access` | - | `{ shareName, permission }[]` - one entry per existing share, `'none'` where unset. |
| PUT | `/users/:username/access/:shareName` | `{ permission }` - `read-write` \| `read-only` \| `none` \| `hidden` | Resyncs `smb.conf`. |
| GET | `/groups` | - | |
| POST | `/groups` | `{ name }` | `201`, `409` if the group exists. |
| DELETE | `/groups/:name` | - | Also purges the group from every share's access list and resyncs `smb.conf`. |
| GET | `/groups/:name/access` | - | Same shape as the per-user access endpoint. |
| PUT | `/groups/:name/access/:shareName` | `{ permission }` | Same as the per-user version, applied via Samba's `@groupname` syntax. |

## Settings

| Method | Path | Body/Params | Response / Notes |
|---|---|---|---|
| GET | `/settings` | - | Full settings object (schedules, notifications, temp alerts, retention, turbo write, trust-proxy, min free space, ...). |
| PUT | `/settings` | partial patch of the same shape | `turboWrite` and `trustProxy` are applied live as part of the same request; `minFreeSpaceGb` triggers a share remount. Each nested section (`paritySchedule`, `backupSchedule`, `notifications.eventTypes`, `tempAlerts`, `retention`) is validated independently. |
| GET | `/settings/notification-events` | - | Catalog of notifiable event types (id, label, default severity). |
| GET | `/settings/path-suggestions` | `?path=` | `{ suggestions }` - read-only directory-name autocomplete under the configured path root (`/mnt` by default). |

`backupSchedule.frequency` is fixed to `daily`; `hour` is local server time. `retentionDays` is a positive integer and expires only AEGIS-owned archives by age after a successful backup. The settings UI saves this field 500 ms after the last edit.

`retention` accepts a partial patch with `metricsDays`, `activityDays`, `systemLogDays`, and `systemLogMaxUseBytes`. The defaults are 30, 30, 5, and `null`. Days must be positive safe integers; the journal maximum must be a positive safe integer byte count or `null`. `null` leaves systemd's existing size policy in place. Saving retention applies it immediately and returns an error if application fails; the saved desired settings remain available for retry at startup. System log age and size are enforced through an AEGIS-owned journald drop-in and vacuum the shared host journal, so the policy also affects other services. A configured size is applied to both persistent and volatile journal limits.

## Activity, Logs, Metrics

| Method | Path | Body/Params | Response / Notes |
|---|---|---|---|
| GET | `/activity` | `?limit=` | The in-app activity feed (array/disk/share events this backend logged). |
| GET | `/logs/sources` | - | Available log source ids/labels. |
| GET | `/logs/:sourceId` | `?tail=&since=&window=` | Tails a system log source (journalctl-backed). `404` for an unknown source id. `since` (a cursor from a previous response) takes priority over `window`. |
| GET | `/metrics` | `?metrics=cpu_percent,mem_used_bytes&range=1h\|24h\|7d\|30d` | Batched historical time series for the History page's charts. `400` for an unknown metric name or range. |

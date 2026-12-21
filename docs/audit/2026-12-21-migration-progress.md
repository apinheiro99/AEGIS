# AEGIS migration — working record (2026-12-21)

Branch: `audit/aegis-system-2026-12-21`. No commit, push, merge or production deployment.

## Implemented in working tree

- Package metadata renamed to AEGIS in root, backend, CLI and share server (package and lock files).
- Theme reads the new AEGIS key and falls back to legacy key for existing users.
- Notification key renamed (migration of previous last-seen value is still pending).
- New `aegis.service` and `aegis-share-server.service` unit templates drafted.
- Release installer points to `/opt/aegis` and `aegis.service`; no longer copies private state into release backup.
- Installer's success/rollback fixture updated for new paths.

## Triple verification

1. Static: bash syntax, git diff whitespace checks, package/lock consistency; **passed**.
2. Unit: frontend Vitest 14/14; installer fake-root success/rollback 2/2; lint 0 errors, 6 warnings; **passed with warnings**.
3. Build: frontend build and backend TypeScript typecheck passed; repeated release fixture and diff check passed.

These tests do **not** establish deployment correctness or migration of persistent data.

## Release blockers — do not deploy this branch

- `tools/install-webui.sh` still installs legacy systemd services and paths. New units are not wired into the main installer.
- Backend default RPC socket, service names, update paths, state and share-server runtime defaults still use legacy paths.
- Production staging/package flow, state migration/rollback, permissions and user/group migration need integrated tests.
- Existing production release installer assumes an existing `/opt/aegis`; first upgrade from `/opt/nonraid-webui` requires explicit transactional migration with backup and rollback.
- Notifications previous last-seen key requires migration or intentional reset.
- Need verify which legacy names represent kernel/driver contracts, SMB markers, Unraid import compatibility and GPL attribution, not branding.
- Snapshot/vSphere, Playwright screenshots, Gates A/B/C, pipeline logs, sprint 198 not verified.

## Required next steps

Implement migration as an explicit one-time, idempotent, reversible host transaction; update backend defaults, installer, systemd and staging release together; test fresh installation, legacy upgrade, interrupted upgrade, rollback and share RPC. Only then consider any staging deployment. Do not rename the NonRAID kernel driver or remove upstream license attribution.

---
title: "AEGIS GitLab CI/CD Pipeline"
version: 1.5.0
updated: "2026-12-31"
status: active
doc_type: procedure
domain: delivery
authority: canonical
source_of_truth: false
rag:
  index: true
---

# AEGIS GitLab CI/CD Pipeline

## Version History

| Version | Date | Change |
|---|---|---|
| 1.5.0 | 2026-12-31 | Publish verified AEGIS package/checksum/manifest as the latest GitHub Release and document manual package updates. |
| 1.4.0 | 2026-12-29 | Clarify that update rollback uses the previous release and the installer does not generate state snapshots. |
| 1.3.0 | 2026-12-28 | GitHub publication is a latest-only snapshot: force-updated single-root main, no other branch refs, and only the current release tag; add local mirror and Samba migration regressions. |
| 1.2.0 | 2026-12-22 | One installer for staging and production, rollback, release in the app, empty-host setup. |
| 1.0.0 | 2026-12-20 | Initial inventory based on code and configuration; explicit validation limits. |

## Current Flow
```mermaid
flowchart TD
  PUSH["Branch push"] --> PRE["Precheck reuse-validation"]
  PRE --> VALID["Lint, builds, typecheck, tests and child pipeline"]
  VALID --> PKG["Build Release (main)"]
  PKG --> STG["Deploy Staging (SSH)"]
  STG --> E2E["E2E Staging"]
  E2E --> TAG["Release Tag"]
  TAG --> GH["Publish latest-only GitHub snapshot and Release assets if enabled"]
  GH --> PROD["Deploy Production if configured"]
  PROD --> BACK["Rollback Production, manual"]
```
GitHub publishing is conditional (`PUBLISH_GITHUB=true`); production deployment requires `AEGIS_PROD_*` variables. The actual dependency order is defined in `.gitlab-ci.yml`. The current configuration creates a single artifact per SHA and promotes it to production without rebuilding.

## Components
- `tools/ci/test-split.mjs` (the same in every project) splits the tests by LPT; `tools/ci/test-config.mjs` lists this project's tests.
- `tools/ci/reuse-validation.sh`: reuses only a successful previous push pipeline with an identical tree; failure closes and runs validation.
- `tools/ci/validation-summary.mjs`: evidence per gate.
- `tools/ci/package-staging-artifact.sh`, `deploy.sh`, `e2e-staging.ts`: staging package and validation.
- `tools/ci/release-tag.sh`: tag `vYYYY.MM.NNNNNN` in GitLab.
- `tools/ci/publish-github.sh`: when enabled, verifies that release tag points to the tested GitLab commit, creates a root commit from that commit's tracked tree, force-updates GitHub main, deletes other branch refs and old tags, then pushes only the current release tag.
- `tools/ci/publish-github-release.mjs`: uploads the exact Build Release archive, SHA-256 sidecar and manifest to the tagged GitHub Release, verifies GitHub's returned asset digests, then removes older Release objects. It uses the protected masked `GITHUB_RELEASE_TOKEN`; the existing SSH deploy key remains responsible only for Git refs.
- `packages/backend/src/update/service.ts` checks official GitHub Releases. `UpdateScheduler` only checks and notifies. `update/apply.ts` downloads digest-verified assets after explicit UI confirmation; NonRAID applies require a stopped array and compatible kernel.
- `tools/tests/publish-github.sh`: verifies the published tree, single-commit history, main-only branch refs and latest-tag-only behavior with local bare repositories.
- `tools/ci/public-surface.mjs`: lock to prevent improper file exposure.

## Installation and Recovery
`tools/ci/install-release.sh` installs the same package on staging and production.
- The application is in `/opt/aegis`, the version it replaced in `/opt/aegis.previous`; a failed health check goes back by itself.
- `/projects/aegis-private` holds persistent state and, in `host/`, the array superblock and share files (system paths link to them), plus copies of host additions and share users. The installer does not create update snapshots; existing `backup/state.tar.gz` files are left untouched.
- Update rollback uses `/opt/aegis.previous` and is independent of configuration backups. Manual and scheduled configuration backup/restore remain separate application features.
- On a host without the array service it restores those copies and runs the host steps of `tools/install-webui.sh`. This path is covered by `tools/tests/install-release.sh` with stubs, not on real hardware. A new kernel may need a reboot and a second run.
- Linux passwords are not copied.

## Historical Evidence
Pipeline #1442 from the `work/aegis-migration` branch turned green on 2026-12-21 at SHA `1a3a700`: validation, Build Release, Deploy Staging, and E2E Staging passed. During migration, this branch was temporarily enabled for package/staging gates; release tag, GitHub, and production remain restricted to `main`. These results do not certify all hardware or production scenarios.

## Source
`.gitlab-ci.yml` and `tools/ci/`. For reusable generic procedures, the authority is the GitLab MCP production KB, not the copy in `/aegis/temp`.

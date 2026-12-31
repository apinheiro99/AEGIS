---
title: "Operation, backup and recovery"
version: 1.2.0
updated: "2026-12-31"
status: active
doc_type: reference
domain: operations
authority: canonical
source_of_truth: false
rag:
  index: true
---

# Operation, backup and recovery

## Version history

| Version | Date | Change |
|---|---|---|
| 1.2.0 | 2026-12-31 | Document retention controls and autosave behavior in Settings. |
| 1.1.0 | 2026-12-31 | Document configurable application and systemd journal retention. |
| 1.0.0 | 2026-12-20 | Initial inventory based on code and configuration; explicit validation limits. |

## Host and services
Native systemd backend, privileged administrative process; `tools/install-webui.sh` installer manages dependencies, services, and external drivers. **Do not run the installer as a read test**.

## Backup/restore
`system/backupCatalog.ts` defines backup categories. Automatic config backups run daily when enabled, and expire AEGIS-owned archives by configured age in days after a successful run. Restore performs preview, private staging, and explicit commit. A persistent transaction journal rolls back an interrupted restore at startup before services read configuration; selected archive members are staged separately and symlink parents are rejected. Do not assume coverage of all secrets and states.

## Monitoring
Local workers: parity, metrics, backup, updates, activity, and retention. There is no distributed scheduler or universal transactional journal. Metrics and activity retention default to 30 days; the activity feed also keeps at most 500 entries. System Logs defaults to five days and can optionally set a persistent journal size limit; an unset limit preserves the host's existing systemd size policy. Journal cleanup is global and affects every service writing to that host journal. `RetentionService` applies the persisted policy at startup and sweeps application stores periodically; a settings save applies the policy immediately.

The retention controls live under Settings → System Logs and autosave valid edits after 500 ms. The age and optional size policy affect the shared host journal, including other services.

## Sources
docs/architecture.md §8, §10–11; packages/backend/API.md; packages/backend/src/system, metrics, activity, update.

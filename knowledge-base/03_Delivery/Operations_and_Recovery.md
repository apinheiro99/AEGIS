---
title: "Operation, backup and recovery"
version: 1.0.0
updated: "2026-12-20"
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
| 1.0.0 | 2026-12-20 | Initial inventory based on code and configuration; explicit validation limits. |

## Host and services
Native systemd backend, privileged administrative process; `tools/install-webui.sh` installer manages dependencies, services, and external drivers. **Do not run the installer as a read test**.

## Backup/restore
`system/backupCatalog.ts` defines backup categories. The `.nrb` file may be encrypted; the extension does not prove encryption. Restore must perform preview, staging, and explicit commit. Do not assume transactional consistency for all JSON files and SQLite WAL databases, nor coverage of all secrets and states. Boot snapshots are a different domain from configuration backups.

## Monitoring
Local workers: parity, metrics, cache mover, backup, rclone, updates, activity, and LXC statistics. There is no distributed scheduler or universal transactional journal.

## Sources
docs/architecture.md §8, §10–11; packages/backend/src/system, metrics, activity, update.

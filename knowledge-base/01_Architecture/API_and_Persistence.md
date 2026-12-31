---
title: "API and persistence"
version: 1.0.0
updated: "2026-12-20"
status: active
doc_type: reference
domain: architecture
authority: canonical
source_of_truth: false
rag:
  index: true
---

# API and persistence

## Version history

| Version | Date | Change |
|---|---|---|
| 1.0.0 | 2026-12-20 | Initial inventory based on code and configuration; explicit validation limits. |

## Administrative API
Express, prefix /api; families: status/system/metrics/logs/activity, array/disks/disk-queue/parity, shares/users/groups, auth, services/settings/update. The general authentication gate protects administrative routes; auth routes have their own rules. Read-only tokens are limited by verb, not by a guarantee of absence of effects on GET.

## State and authority
- Driver/superblock: layout and parity; kernel/udev/mount table: devices and mounts.
- JSON: settings, disk queue, shares, auth, activities, and other states.
- SQLite WAL: metrics.
- Linux/Samba: effective accounts and permissions.
- Private files: credentials and certificates; never store in the KB.

## Limits
There is no formally demonstrated versioned OpenAPI contract. Do not assume global atomicity of JSON/SQLite or host operations. See docs/architecture.md §7–8 and backend/API.md.

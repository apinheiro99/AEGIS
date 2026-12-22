---
title: "AEGIS Implementation Status"
version: 1.1.0
updated: "2026-12-21"
status: active
doc_type: status
domain: aegis
authority: canonical
source_of_truth: false
rag:
  index: true
---

# AEGIS Implementation Status

## Version History

| Version | Date | Change |
|---|---|---|
| 1.0.0 | 2026-12-20 | Initial inventory based on code and configuration; explicit validation limits. |

## Verified Baseline
The identity/layout migration was consolidated in the `work/aegis-migration` branch. The application uses `packages/backend`, `packages/cli`, `packages/share-server`, `packages/public-share`, and `packages/shared`; the administrative SPA remains in `src/`. AEGIS runtime uses `/opt/aegis`, `/var/lib/aegis`, `/run/aegis`, `aegis.service`, `aegis-share-server.service`, and the `aegis-share` account. The installer preserves legacy state via copying and maintains UID/GID during share account renaming.

## Implemented and Validated
- React/TypeScript administrative application, privileged Express/Node backend, `aegisctl` (with compatibility alias `nwctl`), share-server, and the `@aegis/shared` library.
- NonRAID: status, layout, queue, import, parity, Btrfs cache, shares, mergerFS, SMB/NFS.
- Inventory/SMART, metrics, users, authentication, Docker/LXC, backups, rclone, connectivity, and updates.
- Pipeline #1442 green on SHA `1a3a700`: release build, staging deploy, and real E2E of the fixture, including virtual disk, array, XFS, mount, write/read, and persistence after restart.

## Not Yet Implemented as a Product
- SnapRAID engine and asynchronous parity semantics.
- iSCSI session/target manager within the AEGIS backend.
- Multi-engine model and configuration decision per pool/installation.
- Do not confuse host open-iscsi services with application-level iSCSI management.

## Proof Limits
The existence of code or a route **does not prove functionality on real hardware**. CI evidence demonstrates the gates executed at that SHA; coverage for hardware, parity, and recovery is incomplete. Refer to [[../05_Quality/Tests_and_Evidence]] and [[../05_Quality/Risks_and_Open_Items]].

## Sources
docs/architecture.md, packages/backend/src/, src/, packages/cli/, packages/share-server/, packages/public-share/, packages/shared/, .gitlab-ci.yml.

## Future Integration
The AEGIS MCP is planned; there is no evidence of functional implementation in the audited tree. See [[../06_MCP/Query_and_Operation_Model]]. The private repository contains operational configuration and secrets; its structure is described in a sanitized manner in [[../04_Security/Private_Repository_and_Secrets]].

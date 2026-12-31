---
title: "Components and Boundaries"
version: 1.2.0
updated: "2026-12-29"
status: active
doc_type: reference
domain: architecture
authority: canonical
source_of_truth: false
rag:
  index: true
---

# Components and Boundaries

## Version History

| Version | Date | Change |
|---|---|---|
| 1.0.0 | 2026-12-20 | Initial inventory based on code and configuration; explicit validation boundaries. |
| 1.1.0 | 2026-12-24 | Current component set: backend, admin SPA, share server, public SPA, shared package. |
| 1.2.0 | 2026-12-29 | Public share components removed; native SMB/NFS preserved. |

## Topology
```mermaid
flowchart LR
  UI["React Admin SPA"] --> API["Express backend (privileged)"]
  API --> L["Linux: driver, systemd, mounts, SMART"]
  API --> DB["JSON + SQLite"]
  API --> SMB["Native Samba / NFS"]
```
## Responsibilities
- packages/backend/src/index.ts: initialization, API, and workers.
- packages/backend/src/nmd and routes/array.ts: NonRAID driver, state, and lifecycle.
- packages/backend/src/diskQueue, parity, shares: storage coordination.
- packages/backend/src/auth and users: authentication and access.
- packages/backend/src/system, smart, metrics, settings: Linux integrations and host state.
- src/: administrative UI; packages/shared/: shared contracts.
- The code does not follow strict Clean Architecture: handlers also orchestrate services.

## Principles
Single authority per fact (driver, kernel, mount table, configuration), explicit destructive operations, stable disk identity, conservative recovery, KISS/YAGNI.

## See also
[[API_and_Persistence]], [[../02_Storage/NonRAID_and_Storage_Operations]], [[../04_Security/Identity_Authentication_and_Boundaries]].

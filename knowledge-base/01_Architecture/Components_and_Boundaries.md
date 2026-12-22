---
title: "Components and Boundaries"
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

# Components and Boundaries

## Version History

| Version | Date | Change |
|---|---|---|
| 1.0.0 | 2026-12-20 | Initial inventory based on code and configuration; explicit validation boundaries. |

## Topology
```mermaid
flowchart LR
  UI["React Admin SPA"] --> API["Express backend (privileged)"]
  CLI["CLI"] --> API
  API --> L["Linux: driver, systemd, mounts, SMART"]
  API --> DB["JSON + SQLite"]
  API --> RPC["Unix socket RPC"]
  RPC --> PUB["Share server (separate process)"]
  PUBLIC["Public Share SPA"] --> PUB
```
## Responsibilities
- packages/backend/src/index.ts: initialization, API, and workers.
- packages/backend/src/nmd and routes/array.ts: NonRAID driver, state, and lifecycle.
- packages/backend/src/diskQueue, parity, cache, shares: storage coordination.
- packages/backend/src/auth, users, shareLinks: authentication and access.
- packages/backend/src/docker, lxc, apps, rclone, system: Linux integrations.
- src/: UI; packages/cli/: HTTP client; packages/public-share/ and packages/share-server/: isolated public surface; packages/shared/: shared contracts.
- The code does not follow strict Clean Architecture: handlers also orchestrate services.

## Principles
Single authority per fact (driver, kernel, mount table, configuration), explicit destructive operations, stable disk identity, conservative recovery, KISS/YAGNI.

## See also
[[API_and_Persistence]], [[../02_Storage/NonRAID_and_Storage_Operations]], [[../04_Security/Identity_Authentication_and_Boundaries]].

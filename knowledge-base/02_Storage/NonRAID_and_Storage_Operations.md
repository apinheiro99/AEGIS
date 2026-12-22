---
title: "NonRAID and storage operations"
version: 1.0.0
updated: "2026-12-20"
status: active
doc_type: reference
domain: storage
authority: canonical
source_of_truth: false
rag:
  index: true
---

# NonRAID and storage operations

## Version History

| Version | Date | Change |
|---|---|---|
| 1.0.0 | 2026-12-20 | Initial inventory based on code and configuration; explicit validation limits. |

## Implemented
NmdClient and RealNmdClient call driver tools; slots P=0, Q=29 and intermediate data; superblock maintains layout. Import preview is separate from the commit. The diskQueue queue serializes changes and persists state; failure pauses the queue. Layout batch does not automatically start parity.

Shares use mergerFS/bind and SMB/NFS exports; Btrfs RAID1 cache is independent of NonRAID protection. Evacuation/movement does not have the same durable journal guarantee as the queue.

## Operational Rules
- Never infer disk identity solely from /dev/sdX.
- Revalidate size, serial, slot, mounts, health, and pending operations before mutating.
- Rebuild/resync/clear and layout configuration are distinct operations.
- Do not automatically repeat an interrupted operation without reconciliation.
- Do not declare parity healthy by inference from the UI.

## Proof
Implementation located in packages/backend/src/nmd/, diskQueue/, parity/, cache/, shares/, emptyDisk/, fileMove/ and routes/array.ts. Real operation with hardware and fault tolerance requires specific validation.

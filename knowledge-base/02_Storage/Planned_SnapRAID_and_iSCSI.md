---
title: "SnapRAID and iSCSI — planned direction"
version: 1.0.0
updated: "2026-12-20"
status: active
doc_type: status
domain: storage
authority: canonical
source_of_truth: false
rag:
  index: true
---

# SnapRAID and iSCSI — planned direction

## Version History

| Version | Date | Change |
|---|---|---|
| 1.0.0 | 2026-12-20 | Initial inventory based on code and configuration; explicit validation limits. |

## Not Delivered
There is no integrated SnapRAID engine or iSCSI session controller in the inspected backend. The host's open-iscsi/iscsid services and the tools/tests/boot-safety.sh test are not equivalent to a target management API.

## Direction
```mermaid
flowchart TD
  T["External iSCSI Target"] --> I["open-iscsi on Linux (future control)"]
  I --> D["Identity inventory and validation"]
  D --> N["Existing NonRAID"]
  D --> S["Future SnapRAID"]
  N --> M["mergerFS and shares"]
  S --> M
```
SnapRAID has offline/asynchronous parity; do not represent it as real-time rebuild. Reconcile iSCSI before starting the engine and shares. Define the engine model, configuration, and persistence before coding. See docs/architecture.md §12.

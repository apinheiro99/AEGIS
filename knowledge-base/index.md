---
title: "AEGIS Knowledge Base"
version: 1.3.0
updated: "2026-12-23"
status: active
doc_type: index
domain: aegis
authority: canonical
source_of_truth: false
rag:
  index: true
---

# AEGIS Knowledge Base

The Knowledge Base documents durable AEGIS architecture, storage behavior, delivery, security, quality, and proposed MCP integration. Source code, configuration, hardware/runtime state, and authoritative external systems remain the implementation sources of truth.

## Start here
| Topic | Canonical entry |
|---|---|
| How agents work | [[03_Delivery/Agent_Working_Agreement|Agent Working Agreement]] |
| Current implementation | [[00_Overview/Implementation_Status|Implementation Status]] |
| Architecture and components | [[01_Architecture/Components_and_Boundaries|Components and Boundaries]] |
| API and persistence | [[01_Architecture/API_and_Persistence|API and Persistence]] |
| NonRAID storage | [[02_Storage/NonRAID_and_Storage_Operations|NonRAID and Storage Operations]] |
| Planned SnapRAID / iSCSI | [[02_Storage/Planned_SnapRAID_and_iSCSI|Planned SnapRAID and iSCSI]] |
| Production requirements | [[03_Delivery/Production_Requirements|Production Requirements]] |
| CI/CD and delivery | [[03_Delivery/CI_CD_Pipeline|CI/CD Pipeline]] |
| Staging branch | [[03_Delivery/Staging_Branch|Staging Branch]] |
| Operations and recovery | [[03_Delivery/Operations_and_Recovery|Operations and Recovery]] |
| Security boundaries | [[04_Security/Identity_Authentication_and_Boundaries|Identity, Authentication, and Boundaries]] |
| Risks and open items | [[05_Quality/Risks_and_Open_Items|Risks and Open Items]] |
| Test evidence | [[05_Quality/Tests_and_Evidence|Tests and Evidence]] |
| Proposed MCP contract | [[06_MCP/Query_and_Operation_Model|Proposed MCP Query and Operation Model]] |

## Domain navigation
- [[00_Overview/00_Index|Overview]]
- [[01_Architecture/00_Index|Architecture]]
- [[02_Storage/00_Index|Storage]]
- [[03_Delivery/00_Index|Delivery and Operations]]
- [[04_Security/00_Index|Security]]
- [[05_Quality/00_Index|Quality]]
- [[00_Framework/01_Knowledge_Base_Engineering_Framework|Knowledge Base Engineering Framework]]
- [[00_Framework/02_Writing_Guide|Writing Guide]]
- [[00_Framework/03_Standard_Template|Standard Template]]

## Rules
1. Use the minimum relevant context; do not load the entire KB by default.
2. Prefer canonical documents over duplicated summaries.
3. Treat implementation claims as evidence-bound; proposed features remain proposals until verified in code/runtime.
4. Never store secrets or private infrastructure values in this public KB.
5. `docs/architecture.md` remains the detailed repository architecture reference; this KB provides navigable durable knowledge around it.

## Version history
| Version | Date | Change |
|---|---|---|
| 1.3.0 | 2026-12-23 | Add Agent Working Agreement. |
| 1.2.0 | 2026-12-21 | Public English edition and navigation consolidation. |
| 1.1.0 | 2026-12-21 | Post-migration AEGIS consolidation and staging evidence. |
| 1.0.0 | 2026-12-20 | Initial code/configuration-based inventory. |

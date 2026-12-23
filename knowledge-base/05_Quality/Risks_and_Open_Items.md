---
title: "Risks, pending items, and open decisions"
version: 1.1.0
updated: "2026-12-21"
status: active
doc_type: status
domain: quality
authority: canonical
source_of_truth: false
rag:
  index: true
---

# Risks, pending items, and open decisions

## Version history

| Version | Date | Change |
|---|---|---|
| 1.0.0 | 2026-12-20 | Initial inventory based on code and configuration; explicit validation limits. |

## Confirmed as pending in the inventory
- SnapRAID and iSCSI control not yet integrated into the application.
- Multi-engine model decisions, boot owner, and iSCSI persistence.
- Real failure coverage and recovery on hardware insufficient for certification.

## Historical findings requiring revalidation in HEAD
- Unresolvable trust proxy fallback to broad trust.
- Invalid TLS potentially falling back to HTTP.
- Multiple topology mutation paths without demonstrated global lock.
- Privileged backup extraction risks and incomplete recovery.
- Boot test with fixed expectation of six mappings.

## Post-migration state
`docs/architecture.md` was reconciled on 2026-12-21 with the `packages/` structure, AEGIS identity, and evidence from pipeline #1442. The migration does not transform planned SnapRAID/iSCSI into delivered features nor certify real/production hardware.

## Next validations
Audit HEAD behavior and runtime before converting historical risks into current bugs. Track live work in the issue tracker. [[../00_Overview/Implementation_Status]].

## Risks identified in the second review
- The public surface scanner only covers tracked files; publication of packages, logs, and runtime values requires independent controls.
- GitHub publication is a plain push: GitHub refuses it when its main is not an ancestor of the tested commit.
- The Knowledge Base must identify MCP integration as a proposal, not as a delivered capability.
- Credentials and private configuration must remain outside the public base. [[../04_Security/Private_Repository_and_Secrets]].

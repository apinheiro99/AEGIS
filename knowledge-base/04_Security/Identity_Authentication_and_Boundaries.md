---
title: "Identity, authentication, and boundaries"
version: 1.2.0
updated: "2026-12-29"
status: active
doc_type: reference
domain: security
authority: canonical
source_of_truth: false
rag:
  index: true
---

# Identity, authentication, and boundaries

## Version history

| Version | Date | Change |
|---|---|---|
| 1.1.0 | 2026-12-22 | Consolidated the former standalone share-server safety notes and corrected AEGIS source paths. |
| 1.2.0 | 2026-12-29 | Removed public share authentication boundary and service. |
| 1.0.0 | 2026-12-20 | Initial inventory based on code and configuration; explicit validation limits. |

## Implemented
Administrative auth: session, API tokens (`full` or `read-only` scope), and step-up re-authentication for selected actions. Backend holds host privileges and manages native storage operations. Shared path-sandbox and signed-payload contracts remain in packages/shared/.


## Risks and limits
- The separation of the private database does not imply full isolation of files that the public process can read through the operating system.
- The architecture review from 2026-12-16 reported a dangerous trust proxy fallback when the hostname fails to resolve; **revalidate in HEAD before asserting it still exists**.
- TLS terminates at an external proxy; keep proxy trust and Secure-cookie behavior aligned with the deployed topology.
- Never place keys, tokens, real users, or secrets in documentation.
- Test Linux/Samba permissions and native SMB/NFS behavior in staging.

## Sources
`packages/backend/src/auth/`, `packages/backend/src/users/`, `packages/shared/`, `tools/systemd/aegis.service`, `docs/architecture.md` §9.

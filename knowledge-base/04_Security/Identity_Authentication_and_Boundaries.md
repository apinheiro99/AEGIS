---
title: "Identity, authentication, and boundaries"
version: 1.0.0
updated: "2026-12-20"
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
| 1.0.0 | 2026-12-20 | Initial inventory based on code and configuration; explicit validation limits. |

## Implemented
Administrative auth: session, tokens, MFA TOTP, passkeys, recovery codes, and step-up authentication for selected actions. Backend holds host privileges; public share-server is a separate process and communicates via Unix socket with the backend. Shared path-sandbox and RPC contracts in packages/shared/.

## Risks and limits
- The separation of the private database does not imply full isolation of files that the public process can read through the operating system.
- The architecture review from 2026-12-16 reported a dangerous trust proxy fallback when the hostname fails to resolve; **revalidate in HEAD before asserting it still exists**.
- The same document recorded a TLS fallback to HTTP; confirm policy in the current code before external exposure.
- Never place keys, tokens, real users, or secrets in documentation.
- Test Linux/Samba permissions and public surface isolation in staging.

## Sources
backend/src/auth/, shareLinks/, tls/, users/, packages/shared/, share-server/, docs/architecture.md §9.

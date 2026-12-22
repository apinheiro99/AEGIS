---
title: "Identity, authentication, and boundaries"
version: 1.1.0
updated: "2026-12-22"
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
| 1.0.0 | 2026-12-20 | Initial inventory based on code and configuration; explicit validation limits. |

## Implemented
Administrative auth: session, tokens, MFA TOTP, passkeys, recovery codes, and step-up authentication for selected actions. Backend holds host privileges; public share-server is a separate process and communicates via Unix socket with the backend. Shared path-sandbox and RPC contracts in packages/shared/.

## Public share security model
- `aegis-share-server.service` runs as the dedicated unprivileged `aegis-share` account with `NoNewPrivileges=true` and `PrivateTmp=true`; the privileged administrative backend remains the sole owner of the public-link database.
- The public process obtains one identified share at a time through the narrow Unix-socket RPC boundary and does not receive password hashes. Shared path-sandbox logic prevents traversal/symlink escape outside the allowed storage root.
- Link tokens use 192 bits of randomness and SHA-256 lookup; optional passwords use scrypt with random salt and timing-safe comparison in the administrative backend. Unlock cookies are HTTP-only, independently signed, bound to the current token hash, and expire without a server-side session store.
- Access modes are enforced server-side. Upload-only links intentionally expose no directory listing. Upload quotas are reserved atomically before bytes are accepted and per-file limits are enforced while streaming.
- Inline media uses an explicit content-type allowlist plus `X-Content-Type-Options: nosniff`; active formats such as SVG/HTML/XML are excluded.
- Public transport uses Cloudflare Tunnel. The tunnel token is stored in a mode-0600 environment file. Share operations are audited with timestamp and client IP.

## Risks and limits
- The separation of the private database does not imply full isolation of files that the public process can read through the operating system.
- The architecture review from 2026-12-16 reported a dangerous trust proxy fallback when the hostname fails to resolve; **revalidate in HEAD before asserting it still exists**.
- The same document recorded a TLS fallback to HTTP; confirm policy in the current code before external exposure.
- Never place keys, tokens, real users, or secrets in documentation.
- Test Linux/Samba permissions and public surface isolation in staging.

## Sources
`packages/backend/src/auth/`, `packages/backend/src/shareLinks/`, `packages/backend/src/tls/`, `packages/backend/src/users/`, `packages/shared/`, `packages/share-server/`, `tools/systemd/aegis-share-server.service`, `docs/architecture.md` §9.

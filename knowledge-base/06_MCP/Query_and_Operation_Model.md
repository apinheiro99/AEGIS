---
title: "MCP and AI-assisted operation — proposed contract"
version: 1.0.0
updated: "2026-12-20"
status: active
doc_type: reference
domain: architecture
authority: supporting
source_of_truth: false
rag:
  index: true
---

# MCP and AI-assisted operation — proposed contract

## Version History

| Version | Date | Change |
|---|---|---|
| 1.0.0 | 2026-12-20 | Code review and sanitized inventory. |

## Status
The integration of a specific AEGIS MCP is **planned**; this documentation does not demonstrate an implemented AEGIS MCP or one authorized to alter hardware. The existing GitLab MCP includes documentation tools and serves as a conceptual reference, not proof of AEGIS integration.

## Proposed Flow
```mermaid
flowchart TD
  Q["Operator request"] --> KB["MCP consults index and documents"]
  KB --> OBS["Read-only query of actual state"]
  OBS --> P{"State change?"}
  P -->|No| R["Response with evidence and constraints"]
  P -->|Yes| A["Permission verification and explicit authorization"]
  A --> V["Pre-conditions: identity, health, impact"]
  V --> EX["Operation via official contract"]
  EX --> AUD["Audit and post-verification"]
```

## Requirements before implementation
- Versioned documentation linked to the software SHA; navigation via index and wikilinks.
- Separation of read and write, with permission scope per operation.
- Disk, parity, mounts, accounts, and production commands require specific authorization and an audit trail.
- Never use another tool, SSH, or direct Git to bypass MCP permissions without prior explicit authorization.
- Verify stable identity, host state, and idempotency; destructive operations must fail closed.
- The MCP must not claim success based solely on a command's return value: re-query the actual state.
- Do not expose secrets or private configurations through documentation or diagnostic tools.

## References
[[../00_Overview/Implementation_Status]], [[../01_Architecture/API_and_Persistence]], [[../04_Security/Private_Repository_and_Secrets]], [[../05_Quality/Risks_and_Open_Items]].

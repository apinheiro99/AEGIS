---
title: Knowledge Base Standard Template
version: 3.0.0
updated: 2026-12-21
status: active
doc_type: template
domain: knowledge-management
authority: canonical
source_of_truth: false
rag:
  index: false
---

# Knowledge Base Standard Template

Use only the sections required by the document. Do not keep empty ceremonial sections.

```markdown
---
title: "Document title"
version: 1.0.0
updated: "YYYY-MM-DD"
status: active
doc_type: reference
domain: architecture
authority: canonical
source_of_truth: false
rag:
  index: true
---

# Document title

## Purpose
What this document owns and when to use it.

## Scope
What is included and explicitly excluded.

## Current behavior / contract
Durable facts, interfaces, invariants, and constraints.

## Procedure
Only when the document is operational: prerequisites, ordered steps, expected results, stop conditions, and recovery.

## Validation
How to prove the documented behavior or procedure succeeded.

## Risks and limitations
Known boundaries, failure modes, and unverified assumptions.

## Evidence / sources
Code paths, configuration, runtime evidence, external standards, or canonical references.

## Related documents
Semantic wikilinks only.

## Version history
| Version | Date | Change |
|---|---|---|
| 1.0.0 | YYYY-MM-DD | Initial version. |
```

## Specialized additions
For a **decision**, add Options, Decision, Rationale, Consequences, and Revisit Conditions.

For **troubleshooting**, add Symptoms, Evidence to Collect, Diagnosis, Remediation, and Post-fix Validation.

For an **incident**, add Timeline, Impact, Root Cause, Resolution, and Durable Follow-up; move reusable procedures into their canonical operational document.

For an **index**, keep only scope, navigation, and a minimal version history.

## Rules
- Do not invent metadata.
- Do not copy secrets or private configuration.
- Do not duplicate canonical facts merely to fill a template.
- Remove unused sections.
- Keep code, commands, paths, API names, and identifiers exact.
- Label proposals and historical observations explicitly.
- Prefer KISS/YAGNI over documentation ceremony.

## Version history
| Version | Date | Change |
|---|---|---|
| 3.0.0 | 2026-12-21 | Rewritten in English as the compact public AEGIS documentation template. |
| 2.8.0 | 2026-12-20 | Previous internal template baseline. |

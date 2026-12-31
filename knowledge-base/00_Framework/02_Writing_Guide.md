---
title: Knowledge Base Writing Guide
version: 3.0.0
updated: 2026-12-21
status: active
doc_type: procedure
domain: knowledge-management
authority: supporting
source_of_truth: false
rag:
  index: true
---

# Knowledge Base Writing Guide

This guide explains how to apply the rules in [[01_Knowledge_Base_Engineering_Framework|Knowledge Base Engineering Framework]]. Use [[03_Standard_Template|Standard Template]] when creating a document.

## Before writing
Answer these questions first:
1. Who will use this information and for what task?
2. What is the authoritative source?
3. Is the knowledge durable or merely current work state?
4. Does an existing canonical document already own this fact?
5. Is any part sensitive or private?

If the information is transient, keep it in the work-management/audit system instead of the KB.

## Choose the document type
- Use **reference/concept** for architecture, contracts, definitions, and behavior.
- Use **procedure/runbook** for repeatable operations.
- Use **troubleshooting** for diagnosis and remediation.
- Use **decision** when the important fact is why an option was chosen.
- Use **incident/history** to preserve a past event.
- Use **index** only when navigation complexity justifies it.
- Use **status** for durable implementation boundaries and known gaps.

## Write a reference document
State the scope first, then the behavior, invariants, interfaces, dependencies, limitations, evidence, and related documents. Keep implementation identifiers exact.

## Write a procedure
Include:
1. Purpose and applicability.
2. Preconditions and required permissions.
3. Safety constraints.
4. Ordered steps.
5. Expected result after each risky step.
6. Validation.
7. Failure/stop conditions.
8. Recovery or rollback.
9. Sources and related documents.

A procedure must be executable without relying on chat history.

## Write troubleshooting
Capture symptom, likely causes, observations to collect, diagnostic sequence, remediation, and post-fix validation. Do not turn troubleshooting into a transcript of the incident that discovered it.

## Write a decision
Record context, constraints, considered options, selected option, rationale, consequences, and conditions that would justify revisiting the decision.

## Human + RAG style
Use descriptive headings and self-contained paragraphs. Repeat a technical noun when that prevents ambiguity. Keep exact commands and identifiers in code formatting. Avoid unexplained “this”, “that”, “it”, or references to prior conversations.

Good:
> The staging deploy job must verify `/health` before running destructive E2E fixtures.

Weak:
> It should be checked before doing that.

## Links
Use links to express real semantic relationships. Prefer the canonical target. When the reader needs to understand why, link to a concept or decision; when the reader needs to act, link to a procedure.

## Indexes
Create a domain index only when the domain contains enough material to justify dedicated navigation. An index should route readers to canonical documents, not duplicate their contents.

## Frontmatter
Start with the minimum schema defined by the framework. Set `source_of_truth: true` only when the document itself is authoritative. Set `rag.index: false` for navigation-only or intentionally excluded content.

## Review checklist
Before committing:
- factual claims checked against current source/runtime evidence;
- no secret or private value present;
- no duplicate canonical content;
- terminology consistent with the current product;
- proposals and historical observations clearly labeled;
- wikilinks resolve;
- version/date updated for meaningful changes;
- Markdown and Mermaid remain valid;
- obsolete text removed rather than merely contradicted later.

## Version history
| Version | Date | Change |
|---|---|---|
| 3.0.0 | 2026-12-21 | Rewritten in English and simplified for the public AEGIS Knowledge Base. |
| 2.8.0 | 2026-12-20 | Previous internal guide baseline. |

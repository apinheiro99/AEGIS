---
title: Knowledge Base Engineering Framework
alias: KB Framework
version: 3.0.0
updated: 2026-12-21
status: active
doc_type: standard
domain: knowledge-management
authority: canonical
source_of_truth: true
rag:
  index: true
---

# Knowledge Base Engineering Framework

> [!NOTE]
> This directory is the constitution of the AEGIS Knowledge Base. A human or agent with no prior project context must be able to use these framework documents to discover, create, reorganize, maintain, and index the KB safely.

## Mission
The Knowledge Base is a versioned technical knowledge system, not a collection of Markdown files. It must remain understandable by humans, navigable, reusable by agents, retrievable by RAG, maintainable, explicit about authority and history, and resistant to duplication and stale knowledge.

**Core rule:** every important fact must have one logical home, a clear documentation role, and a known authority.

## Reading workflow
Before changing a KB domain:
1. Read this canonical framework.
2. Use [[02_Writing_Guide|Writing Guide]] when practical guidance is needed.
3. Use [[03_Standard_Template|Standard Template]] when creating or refactoring a document.
4. Inspect only the target domain and sources required for the change.
5. Identify sources of truth, duplication, history, and sensitive content.
6. Modify only after that inspection.

Apply minimum context first. Do not load unrelated documentation merely because it exists.

## Knowledge engineering principles
### Single responsibility
A document should have one primary responsibility. Split unrelated architecture, procedures, troubleshooting, references, incidents, and decisions instead of accumulating them in one file.

### One canonical home
Do not duplicate canonical facts. Link to the authoritative document and add local context only when it materially improves comprehension.

### Explicit authority
Distinguish:
- **canonical** — authoritative KB statement for the subject;
- **supporting** — explanation or context that does not override the canonical source;
- **source of truth** — only when the document itself is the operational authority.

Runtime, source code, configuration, external systems, and hardware state remain authoritative when the fact belongs to them.

### Durable knowledge vs. transient state
The KB stores durable architecture, procedures, standards, decisions, constraints, and reusable troubleshooting. Active work, temporary status, pipeline chatter, and short-lived findings belong in the work-management or audit system unless they become durable knowledge.

### Evidence before assertion
Mark content as one of: normative rule, verified implementation, proposal, historical observation, or transient state. Never present a proposal as implemented behavior.

### KISS/YAGNI
Create structure only when it improves retrieval or maintenance. Small domains do not need ceremonial indexes, excessive metadata, or duplicated summaries.

## Document classes
Use the smallest class that fits the content:
- **concept/reference** — explains architecture, contracts, behavior, or facts;
- **procedure/runbook** — executable operational steps with prerequisites, validation, and recovery;
- **troubleshooting** — symptom, diagnosis, evidence, remediation, verification;
- **decision** — context, options, decision, consequences;
- **incident/history** — preserves an event without becoming the current procedure;
- **index** — navigation only when a domain is complex enough to need it;
- **status** — durable implementation state or known gaps, not task tracking.

## Required frontmatter
Keep metadata minimal:
```yaml
---
title: Human-readable title
version: 1.0.0
updated: YYYY-MM-DD
status: active
doc_type: reference
domain: architecture
authority: canonical
source_of_truth: false
rag:
  index: true
---
```
Only add fields that are actually consumed or materially useful. Never invent author, owner, location, path, purpose, or other metadata.

## Version history
Every maintained canonical document should record meaningful changes newest first. Do not create a version bump for whitespace-only edits.

## Linking rules
Use relative wikilinks. Link semantic dependencies, canonical definitions, procedures, and related decisions. Do not link documents merely because they share a keyword. A link target must exist or be explicitly external.

## Writing for humans and RAG
- Put the answer close to the heading that names the question.
- Use explicit nouns instead of ambiguous pronouns.
- Keep prerequisites, invariants, commands, expected results, failure conditions, and recovery together.
- Preserve exact technical identifiers in code formatting.
- Avoid chat history, filler, marketing language, and unsupported certainty.
- Prefer compact tables for structured comparisons and Mermaid for architecture/flows when a diagram improves comprehension.

## Security
Never store secrets, credentials, private keys, tokens, personal data, private infrastructure values, or production-only configuration in the public KB. Describe secret names, boundaries, and procedures without secret values.

## RAG requirements
A document marked `rag.index: true` must be useful when retrieved independently. Headings and nearby prose must provide enough context to understand the fact without requiring the entire repository. Do not add synthetic keyword stuffing.

## Maintenance workflow
1. Inspect the current document and its authoritative sources.
2. Determine whether to update, split, merge, move, or retire content.
3. Preserve durable knowledge; remove obsolete duplication.
4. Update links and version history.
5. Validate Markdown structure and link targets.
6. Search for stale terminology and contradictions.
7. Confirm no sensitive data was introduced.

## Quality gate
A KB change is complete only when:
- the canonical location is clear;
- claims match current evidence;
- proposals are labeled as proposals;
- links resolve;
- sensitive data is absent;
- the document can be understood without prior chat context;
- obsolete duplicates and temporary artifacts are removed.

## Version history
| Version | Date | Change |
|---|---|---|
| 3.0.0 | 2026-12-21 | Rewritten in English for the public AEGIS repository; consolidated the existing framework into a concise canonical standard. |
| 2.8.0 | 2026-12-20 | Previous internal framework baseline. |

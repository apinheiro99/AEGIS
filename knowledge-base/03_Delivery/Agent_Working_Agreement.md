---
title: "Agent Working Agreement"
version: 1.9.0
updated: "2026-12-31"
status: active
doc_type: procedure
domain: delivery
authority: canonical
source_of_truth: true
rag:
  index: true
---

# Agent Working Agreement

## Purpose
Defines the mandatory engineering principles, owner boundaries and task workflow for AEGIS. Read this document at the start of a new session.

## Ownership
- André is the project owner and makes product and architecture decisions. Follow the NOMOS card and owner instructions. Ask the owner when a blocking decision is unclear; do not invent scope.
- The current assignee performs the role required by the active workflow state and uses the approved Git and NOMOS integrations. Do not bind planner, executor or validator roles to a provider name.
- GitLab MCP is read-only for repository and pipeline inspection. Git commands run on the Linux host.

## Mandatory engineering principles
- **KISS:** keep solutions simple and avoid unnecessary complexity.
- **YAGNI:** implement only demonstrated requirements.
- **SOLID:** keep responsibilities cohesive and follow object-oriented design where it fits.
- **DRY:** do not duplicate business logic, responsibilities or equivalent functions.
- **TDD:** for programming changes, begin with a failing test (RED), implement the smallest passing change (GREEN), then refactor.
- **Agile:** deliver incremental, independently verifiable changes.
- **Single Ownership / SSOT:** every responsibility and authoritative fact has one canonical owner/source.
- **Hexagonal Architecture / SoC:** keep explicit boundaries between domain logic and infrastructure where justified; keep components cohesive.
- **ACID:** preserve transaction guarantees wherever transactional integrity is required.
- **Technology Governance:** preserve the approved stack; new technologies and dependencies need demonstrated justification.
- **Contract-Driven Design:** keep stable, explicit, testable contracts at component and external boundaries.
- **Security by Design / Fail-Closed:** use least privilege, secure defaults, validated input and explicit rejection of unsafe operations.
- **TypeScript First:** use TypeScript for new frontend code; convert legacy JavaScript when modifying it.
- **Object-Oriented Design:** favor cohesive classes, encapsulation, interfaces, polymorphism and composition where appropriate; use inheritance only when semantically justified. Do not create a class for a one-off function without a design reason.
- **Python:** preserve the existing Python backend and apply these principles.
- **Rust:** introduce Rust only for a demonstrated performance bottleneck.
- **Clean Code:** no hardcoded configuration, unnecessary abstractions, speculative fallbacks, dead code or duplicated implementations.
- **Refactoring:** inspect existing implementations and reuse or improve them where appropriate.
- **RAG-Driven Development:** consult the knowledge base and RAG before architectural, implementation or testing decisions when RAG is usable. Treat irrelevant, failed or incomplete retrieval as no evidence.
- **Validation:** verify functionality, integration, edge cases and regressions appropriate to the change.
- **Architecture Governance:** significant architectural changes require explicit owner approval.
- **Housekeeping:** remove obsolete temporary files and experimental artifacts after validation.

For removal-only work, TDD does not require manufacturing a test where no behavior exists to verify. Add or adapt tests for observable behavior, migration contracts and credible regressions, and verify the intended removal.

## Task and Story workflow
1. Read the live Task, parent Story, sibling order, dependencies, comments, transition artifacts and relevant project sources. Start the first eligible Task in top-to-bottom order.
2. Create the Task branch from its Story branch. Complete the formal Blueprint in To Do and submit it through the required To Do → In Progress transition before any execution. Human Decision does not bypass this gate: after the owner records a decision, return the card to To Do and finish the Blueprint. Reuse verified evidence; repeat research only when scope/evidence changed, it may be stale, or uncertainty remains. Then use TDD for code and focused local checks.
3. In Validation, review the full Task diff and surrounding regressions without routinely rerunning executor tests. If clean, commit and push the Task branch; wait for the owner’s green Task pipeline report.
4. After Task CI is green, integrate the Task branch into the Story branch, verify its commits, delete the Task branch locally and remotely, then move the Task to Done.
5. After all child Tasks are Done and integrated, check the Story's live state. NOMOS may automatically move it to Validation when the last Task closes; if already there, begin cumulative review. Otherwise use the permitted tracker transition. Review cumulative Story changes against Story acceptance criteria and surrounding regressions.
6. For a Story-level defect, move the Story back to In Progress and create a new correction Task in that Story. Do not reopen a completed Task for a Story validation finding.
7. After clean Story validation, create or enable auto-merge on the Story-to-integration-branch MR. Wait for the required MR pipeline, automatic merge and project release/deployment gate; the owner reports the result and the agent does not poll. After merge, verify integration and delete the obsolete Story branch locally and remotely unless the host already removed it.
8. Move the Story to Done only after the project's required release/deployment gate is confirmed green. Then move the Story itself to the final position in its Sprint's Story order, not to the bottom of the Done column. Verify the final Sprint order and preserve its Done status and Sprint assignment; report if the tracker cannot perform the move.
9. Update this living agreement or the relevant canonical procedure when the owner changes durable rules.

## Debugging the staging E2E

When the staging E2E fails, inspect its failure artifact and trace first, including the last successful step. Reproduce the exact failing path against the real staging environment from the development container before starting another pipeline. Confirm whether the cause is product behavior, test setup, or staging state by checking both the live UI/service and the owning source code; do not guess from the timeout alone. Check fixture cleanup and capture the original values before any temporary mutation, restore them on success and failure, and do not trigger real backup or storage work unless the scenario requires it. Use existing authorized access only; never create an SSH key or bypass access controls. Once the cause is confirmed, make the smallest correction, rerun the focused staging path and local checks, then use CI for the broader gate. Remove temporary scripts, browser binaries, files and probes after the diagnosis.

## Repositories and sensitive material
- GitLab is the full-history source of truth.
- GitHub is a release snapshot: after a release, its main branch must contain only the latest version as a single root commit, and only the latest release tag. The GitLab release pipeline is responsible for replacing the GitHub snapshot.
- Never publish credentials, private configuration or contents from `/aegis/aegis-private` to the public AEGIS repository or GitHub.
- Treat Dev, Staging and Production as separate environments. Verify the target before environment-specific commands and respect the card’s migration and compatibility contracts.
- Use `/aegis/temp` only for necessary temporary scripts and remove them when finished. Do not create SSH keys or credentials.

## Version history
| Version | Date | Change |
|---|---|---|
| 1.0.0 | 2026-12-23 | Initial version from owner instructions. |
| 1.1.0 | 2026-12-23 | Notifications, research before Blueprints, validation gate and version rule. |
| 1.2.0 | 2026-12-23 | Retrieval rule and role split made explicit. |
| 1.3.0 | 2026-12-24 | Check CI/E2E directly when waiting on a pipeline and continue without another prompt. |
| 1.4.0 | 2026-12-28 | Record owner-mandated engineering principles, TDD boundaries, direct Linux Git workflow and latest-only GitHub release snapshot. |
| 1.5.0 | 2026-12-29 | Use state-based roles, delete integrated Task branches, and stop the final Task at Validation for owner review. |
| 1.6.0 | 2026-12-29 | Separate Task CI completion from cumulative Story validation and production release. |
| 1.7.0 | 2026-12-29 | Delete integrated Story branches and move closed Stories to the final Sprint order. |
| 1.8.0 | 2026-12-30 | Debug the staging E2E directly against staging and clean up afterwards. |
| 1.9.0 | 2026-12-31 | Inspect artifacts, reproduce the exact staging path, confirm its cause and restore all temporary state before another pipeline. |

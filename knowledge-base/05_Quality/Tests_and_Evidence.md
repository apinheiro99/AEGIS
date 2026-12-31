---
title: "Tests and evidence of operation"
version: 1.3.0
updated: "2026-12-31"
status: active
doc_type: reference
domain: quality
authority: canonical
source_of_truth: false
rag:
  index: true
---

# Tests and evidence of operation

## Version history

| Version | Date | Change |
|---|---|---|
| 1.3.0 | 2026-12-31 | Add release-publisher, updater package-verification and real staging manual-check evidence. |
| 1.2.0 | 2026-12-29 | Removed public sharing and added release cleanup regression coverage. |
| 1.0.0 | 2026-12-20 | Initial inventory based on code and configuration; explicit validation limits. |

## Levels of evidence
1. Code exists: proof of implementation, not execution.
2. Automated test green: proof only of the contract and the tested scenario.
3. Pipeline green: proof of the SHA and the executed gates.
4. Staging/E2E: proof of flow in the environment and respective fixture.
5. Real hardware/production: requires its own evidence of integrity and recovery.

## Existing coverage
npm test (Vitest), lint (oxlint), TypeScript/Vite build, backend builds and typechecks, shared tests, tools/ci tests, packaging, release rollback, state migration and manual updater contracts. `updateService.test.ts` validates Release metadata and kernel policy; `updateApply.test.ts` proves digest verification precedes installer preparation. `publish-github-release.test.mjs` covers exact assets, GitHub digest verification and failure ordering. The staging Playwright flow now uses the real Settings UI and GitHub check endpoint and asserts that checking never calls apply; this added step still requires a green staging pipeline run. Pipeline #1442 (`1a3a700`) had green Build Release, Deploy Staging, and E2E. The E2E confirmed health, Web UI, authentication, discovery and virtual disk assignment, start, XFS, mount, read/write, stop, and persistence after restart.

## Gaps
The architecture from 2026-12-16 identified low coverage for driver and real failures, queue, restore, ACL, services, and concurrency. The file tools/tests/boot-safety.sh depends on a real host and a six-device map; it is not a portable test. Re-evaluate this gap in the current code.

## Sources
.gitlab-ci.yml, tools/tests/, src/**/*.test.ts, backend/test/, docs/architecture.md §13.

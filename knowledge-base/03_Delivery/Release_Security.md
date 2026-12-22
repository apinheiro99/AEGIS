---
title: "Publishing and promotion controls"
version: 1.0.0
updated: "2026-12-20"
status: active
doc_type: reference
domain: reference
authority: supporting
source_of_truth: false
rag:
  index: true
---

# Publishing and promotion controls

## Version history

| Version | Date | Change |
|---|---|---|
| 1.0.0 | 2026-12-20 | Code review and sanitized inventory. |

## Pipeline status
The .gitlab-ci.yml defines branch validation, packaging and staging deploy on main, E2E, release tag, optional GitHub publishing, and optional production deployment. External publishing depends on flags and protected variables. Production deployment depends on specific configuration; do not assume it is active.

## Code observations
- public-surface.mjs analyzes tracked files and reports category/location without printing the found value.
- publish-github.sh uses force-with-lease on remote main; it is not strictly a fast-forward push.
- deploy-prod.sh delivers artifacts via SSH and executes a privileged remote installer.
- deploy-staging.sh and E2E depend on staging credentials and prepared hosts.
- reuse-validation.sh requires an identical tree and a successful previous pipeline to reuse validation; otherwise, it runs gates.

## Limits and risks
Do not assume that a push to a branch does not trigger CI; it may execute validation gates. Do not push without explicit orders. Review the force-with-lease policy and the scanner scope before declaring publishing as safe. See [[../04_Security/Private_Repository_and_Secrets]].

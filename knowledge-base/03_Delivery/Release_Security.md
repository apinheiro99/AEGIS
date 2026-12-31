---
title: "Publishing and promotion controls"
version: 1.1.0
updated: "2026-12-31"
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
| 1.1.0 | 2026-12-31 | Document GitHub Release API token scope and digest-verified update assets. |
| 1.0.0 | 2026-12-20 | Code review and sanitized inventory. |

## Pipeline status
The .gitlab-ci.yml validates branches, packages and deploys staging, runs E2E, creates the GitLab release tag, optionally publishes a latest-only GitHub source snapshot and Release assets, then optionally deploys production. Release assets use masked/protected `GITHUB_RELEASE_TOKEN` with repository Contents read/write permission. The existing SSH key is only for Git refs, not the Release API. Production deployment still depends on its configured variables.

## Code observations
- public-surface.mjs analyzes tracked files and reports category/location without printing the found value.
- `publish-github.sh` force-updates GitHub `main` to a root commit and removes old refs/tags by design; `publish-github-release.mjs` separately manages Release objects and assets.
- deploy.sh delivers artifacts via SSH and executes a privileged remote installer.
- deploy.sh and E2E depend on staging credentials and prepared hosts.
- reuse-validation.sh requires an identical tree and a successful previous pipeline to reuse validation; otherwise, it runs gates.

## Limits and risks
Do not assume that a push to a branch does not trigger CI; it may execute validation gates. Do not push without explicit orders. Review the scanner scope before declaring publishing as safe. See [[../04_Security/Private_Repository_and_Secrets]].

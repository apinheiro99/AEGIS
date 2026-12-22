---
title: "Private repository and secrets management"
version: 1.0.0
updated: "2026-12-20"
status: active
doc_type: reference
domain: security
authority: supporting
source_of_truth: false
rag:
  index: true
---

# Private repository and secrets management

## Version history

| Version | Date | Change |
|---|---|---|
| 1.0.0 | 2026-12-20 | Code review and sanitized inventory. |

## Publication scope
AEGIS has a **separate and private** repository that maintains deployment credentials, SSH keys, publishing configurations, and staging authentication. No content, real host paths, variable values, secrets, or credentials from this repository must be copied to the public repository or Knowledge Base.

## Sanitized inventory
- Staging credentials used by E2E tests; delivered to the authorized job at runtime.
- Distinct SSH identities for staging deployment, production deployment, and external repository publishing.
- Private external publishing configuration.
- Local editor preferences with no operational relevance to releases.

## Security contract
The public `.gitlab-ci.yml` configuration consumes protected GitLab variables. The source of each secret must remain in GitLab CI/CD or approved private storage; it must **never** be embedded into the public package. Verify least privilege access, branch protection, and rotation via operational procedures. The `tools/ci/public-surface.mjs` script scans **tracked files** in the public Git, but does not certify generated artifacts, logs, runtime variables, or the private repository.

## Publication risk
`tools/ci/publish-github.sh` pushes the tested SHA to GitHub `main` with a plain push (never forced), then the release tag. The job always runs on `main` and skips unless `AEGIS_PUBLISH_GITHUB` is `true`. The key is the instance variable `GITHUB_SSH_KEY_B64`; deploys use `DEPLOY_SSH_KEY_B64`. Do not execute this script outside of the pipeline or use REACH to bypass GitLab MCP permissions.

## Audit scope and limitations
The structure and filenames of the private repository were inspected **without opening credential values**. Public configuration and CI scripts were read. No verification of secret content or production connection testing was performed.

---
title: "AEGIS Staging Branch"
version: 1.2.0
updated: "2026-12-31"
status: active
doc_type: procedure
domain: aegis
authority: canonical
source_of_truth: true
rag:
  index: true
---

# AEGIS Staging Branch

## Objective

Test a branch on the staging server without reaching production.

## Procedure

`staging` is a temporary pipeline target, not a development branch to merge. Its protection rule allows Maintainers to force-push. A push to it runs the pipeline up to the staging E2E: no release tag, no GitHub publication, no production. Every other branch only validates.

1. The branch under test contains the current `main`.
2. `git push --force gitlab <branch>:staging` (`gitlab` is the GitLab remote; `origin` is GitHub and runs no pipeline). Tests are skipped when that commit already passed with the same Node.
3. If a fix is made directly on `staging`, first bring it back to its source branch through a merge request. Do not discard a commit that has no equivalent change in the source branch or `main`.
4. After the final staging pipeline passes, confirm there is no open merge request from `staging` and no unique change left there. If a pipeline fails, keep `staging` until its cause is fixed, the fix is returned to its source branch, and the final staging pipeline passes. Then remove the branch ref so a completed validation does not remain as a dead branch:
   - Remove the branch's protection through the GitLab MCP `unprotect_branch` tool.
   - Delete the ref with `git push gitlab --delete staging`.
   - Recreate the protection rule through GitLab MCP `protect_branch` for `staging`, with Maintainers allowed to push and merge and force push enabled. The rule remains ready for the next staging run, while the branch itself stays absent.
   - Verify that GitLab no longer lists the branch and that the protection rule still exists. The next staging push recreates the ref.

## Rules

- `staging` uses the same keys as `main`: review any change to `.gitlab-ci.yml` or `tools/ci` before pushing.
- The E2E resets its own fixture; other state on the staging server is kept between runs.

## Version history

| Version | Date | Change |
|---|---|---|
| 1.1.0 | 2026-12-23 | Documented the protected staging pipeline target and how to return fixes to their source branch. |
| 1.2.0 | 2026-12-31 | Treat `staging` as a temporary ref: remove it after the final pipeline, preserve its protection rule, and verify no unique work is lost. |

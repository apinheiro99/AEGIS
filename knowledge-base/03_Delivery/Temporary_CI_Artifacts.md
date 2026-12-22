---
title: "ci-plan, ci-results, and ci-summary directories"
version: 1.0.0
updated: "2026-12-20"
status: active
doc_type: reference
domain: delivery
authority: canonical
source_of_truth: false
rag:
  index: true
---

# ci-plan, ci-results, and ci-summary directories

## Version History

| Version | Date | Change |
|---|---|---|
| 1.0.0 | 2026-12-20 | Initial inventory based on code and configuration; explicit validation limits. |

## Decision: exclusive generation in the pipeline, no versioned local results
The three directories **are not functional leftovers**:
- ci-plan/: child pipeline YAML, shard manifest, and duration history; consumed by the GitLab trigger.
- ci-results/: shard timings and aggregated history for test balancing.
- ci-summary/: JSON/TXT gate results, collected as artifacts for observability.

Scripts and CI configuration use these paths only during automated execution. Local residues have been removed by the operator; do not run scripts manually to recreate them. See [[CI_CD_Pipeline]].

## Operational Correction (2026-12-20)
The generated local folders were removed by the operator; CI scripts generate artifacts **within the pipeline**. There is no reason to keep them in the development checkout. The existence of path references in the scripts does not require running the scripts manually. This document supersedes the previous recommendation to preserve local directories.

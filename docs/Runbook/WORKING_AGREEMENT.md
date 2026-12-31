# AEGIS Runbook

This is the AEGIS-specific working agreement. The generic Task and Story lifecycle is in [Task and Story Workflow](TASK_STORY_WORKFLOW.md); the canonical engineering principles are in [Agent Working Agreement](../../knowledge-base/03_Delivery/Agent_Working_Agreement.md).

## Owner-approved branch and task flow

1. Read the current Git branch and working tree, then read the NOMOS/Taiga Task, parent Story, sibling Tasks, dependencies, acceptance criteria and handoff requirements. Start only the first eligible Task in the board’s top-to-bottom To Do order; do not start another Task while one is active outside To Do. Dependencies are prerequisite gates: verify their current state; Done/closed means the gate is satisfied. Preserve historical dependency records unless the owner authorizes a card edit.
2. Finish a predecessor Task by integrating its branch into the Story branch. Verify its commits are present, then delete the obsolete Task branch locally and remotely; keep the Story branch.
3. Complete the formal Blueprint while the Task is in To Do, then submit it with the permitted To Do → In Progress transition through the connected tracker. Do not start implementation or bypass the Blueprint from Human Decision; after an owner decision, return the card to To Do and finish the Blueprint first.
4. For programming changes, start with a real failing test (RED), implement the smallest passing change (GREEN), and refactor. Add tests only for observable behavior, integration contracts or credible regressions.
5. Run focused checks for changed behavior, record exact commands and evidence, then move the Task to Validation through the tracker. Validation reviews the surrounding system for regressions beyond the already-tested behavior.
6. When Task review is clean, commit and push its branch. Wait for the owner to report the Task pipeline result; do not poll. If green, integrate the Task into its Story branch, verify the merge, delete the Task branch locally and remotely, then move the Task to Done.
7. Once all Tasks are Done and integrated, check the Story’s live state. NOMOS may automatically move it to Validation when the last Task closes; if already there, begin cumulative review. Otherwise use the permitted tracker transition. Review the cumulative Story diff and acceptance criteria.
8. If Story validation finds a defect, move the Story back to In Progress and create a new correction Task in that Story. Run the new Task through the normal Task flow, then repeat Story validation.
9. If Story validation is clean, create the Story-to-integration-branch MR or enable auto-merge on the existing MR. Wait for the required pipeline, merge and project release/deployment gate; the owner reports the outcome. Verify the merge, then delete the obsolete Story branch locally and remotely unless the host already removed it.
10. Move the Story to Done only after the automatic merge and the project's required release/deployment gate are confirmed green.
11. After Done, move the Story itself to the final position in its Sprint's Story order, not to the bottom of the Done column. Verify the final Sprint order and preserve the Story's status and Sprint assignment. If the tracker cannot perform this ordering, stop and report the limitation.
12. GitLab retains the complete history. The GitHub release pipeline replaces its main branch with one root commit for the latest version and retains only that release tag.

## Owner direction on engineering work

- Follow the card, owner decisions and the canonical engineering principles. Do not invent requirements, architecture, abstractions, test layers or cleanup scope.
- Inspection and investigation are not authorization to mutate. Do not change cards, code, branches or other artifacts unless the owner explicitly asks or authorizes that change. Restore only an unauthorized change and record the lesson.
- State verified facts separately from assumptions. If evidence or a decision is missing and could change the implementation, stop that part and ask the owner.
- The independent validator may be a different coding agent or person. Keep code, tests, documentation and acceptance evidence consistent so another reviewer can reproduce the result.
- TypeScript is required for new frontend and tests added to the project workflow. When modifying legacy JavaScript, convert the touched file to TypeScript. Keep that conversion scoped to files the current task needs; do not stop a task to convert unrelated files. Do not create new JavaScript files.

## Working locations and boundaries

- Source checkout: `/aegis/aegis` on the Linux host; mapped as `X:\aegis\aegis` on Windows.
- Run Git commands through explicitly authorized existing SSH access to the Linux host; never create keys, credentials or extra access. Use the configured GitLab MCP for its supported GitLab operations, including MR management and project/pipeline reads; do not use it to run Git commands. Never work around an access or permission boundary.
- `/aegis/aegis-private` contains sensitive project material. Never publish it to GitHub.
- `/aegis/temp` is for necessary temporary scripts; remove each after use.
- Keep Dev, Staging and Production distinct. Verify target and migration impact before operational cleanup.

## Historical note — Task 13

The GitHub publishing job previously attempted a normal fast-forward push and retained old tags. A local regression test now requires the GitHub main ref to contain the tested release tree as a single-root commit and requires only main and the current release tag, with no other branch refs. The release script change is covered by a bare-repository test and is added to the Tool Tests CI job.


Task 13 was moved to Validation before commits. Its changes are split into focused commits for application identity, Samba marker migration, the GitHub snapshot pipeline, and project documentation. The local Story 11 branch was verified as a descendant of GitLab main; if the story branch is absent on GitLab, push that branch before opening the Task 13 merge request against it. Enable auto-merge and source-branch removal on the final Story -> main MR. GitLab merges after the configured MR pipeline succeeds; the main pipeline then runs release publication. After handing off the MR and pipeline link, stop. The Product Owner alone watches the pipeline and reports green or failure; do not poll. Green means close the Story. Failure means fix the confirmed failing cause, run only relevant checks, push the correction and stop for the Product Owner's next signal.

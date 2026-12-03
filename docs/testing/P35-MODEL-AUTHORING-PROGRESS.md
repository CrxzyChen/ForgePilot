# P35 shared authoring — work in progress

Date: 2026-09-07. Product acceptance remains open.

The shared Studio registry now routes `model.create` and `model.edit` through
`ModelAuthoringService`, which returns a mutation without writing files. The
registry journal applies the resulting file transaction; AI proposals use the
existing ChangeSet service, materialization, authorization, audit and rollback.
The service does not introduce a new approval bypass or a second history store.

Read commands include describe/query/validate/preview and a headless build.
MCP exposes describe/query/validate/preview; model.create/edit are proposed via
the existing `change.propose` tool. Discovery embeds the recipe schema. MCP
errors retain the model diagnostic code and field path. Build output is explicitly
not a published game resource; asynchronous build/publication is still pending.

Every write requires a source-hash precondition (null only for creation). Batch
operations address part/parameter/material IDs and validate the complete result
and its geometry before any project write. Preview reports direct part changes
and derived affected part IDs, including parameter and material effects.
Model paths are project-owned `models/*.model.json` files; path traversal and
symbolic-link/junction traversal are rejected. Undo/redo of model transactions
rejects unexpected current file bytes rather than overwriting external edits.

`npm run check:p35:model-authoring` creates a temporary real project and verifies:

- preview/proposal leaves model source untouched;
- unapproved ChangeSet application fails;
- human registry edits and AI ChangeSet edits produce identical source bytes;
- stale source hashes and invalid batch operations leave source unchanged;
- ChangeSet rollback restores exact source bytes and records audit events;
- undo/redo survives reopening and refuses conflicting external edits;
- path escape/junction writes fail;
- a separate MCP server process advertises model tools/schema, reads the current
  source hash and returns structured conflict diagnostics.

These are developer-executed machine tests, not an independent Copilot game run.
Idempotent job recovery, worker cancellation, cache/stale state, publication and
the complete P35 acceptance gate remain unfinished. No checklist item is marked
complete by this progress note.

The earlier full regression reached release preparation but was invalidated by
source changes during packaging; that candidate is not delivery evidence. Run
the next full regression against a stable source state before accepting work.

## Follow-up: multi-instance history and commit boundary

The stable-source retry of `npm run check` passed, including ZIP extraction and
portable install/uninstall (`artifacts/r6-p35-authoring-full-check.log`). Its
archive hash is `cbc0f099c570b0dfb5ecc96a7848e6d9157852b46bee8f03faf696608fb794c9`.
It predates the additional concurrency fixes below and is not their regression
evidence or a Round 06 release.

A two-registry diagnostic reproduced history loss: two sequential edits left
one history entry. Writers now serialize through a project lock and reload the
shared history before mutation/recovery/undo/redo. ChangeSet apply and rollback
also pass their expected per-file hashes into the locked commit boundary.
The authoring gate now verifies both history entries survive, a separate process
cannot write while the lock is held, and a write inserted after approval but
before commit is rejected without overwriting it. Type checking and targeted
lint pass. Relevant existing authoring/ChangeSet regressions must also pass.

At this checkpoint crash-owned file locks failed closed with
`WORKSPACE_WRITE_BUSY`. The Windows follow-up below supersedes that limitation;
other platforms and unknown legacy ownership still fail closed.

## Follow-up: recovery conflict protection

Pending recovery now checks the complete file set before writing. Prepared
transactions accept only exact before/after bytes; applied transactions require
exact after bytes. External changes produce `WORKSPACE_RECOVERY_CONFLICT` and
preserve both source and journal. Unknown phases and mismatched file sets fail
closed. The source authoring gate passes prepared/applied conflict and recovery
cases. This protection alone does not complete P35.

## Follow-up: Windows OS-owned mutex and actual process termination

Windows managed writers now acquire a project-addressed named pipe through a
fixed-function worker. The OS releases it when its process exits; a second
process receives `WORKSPACE_WRITE_BUSY`. The worker accepts no scripts and uses
no project source as executable code. Non-Windows implementations retain the
conservative file lock and have not gained crash-recovery certification.
Legacy locks owned by a confirmed exited PID are archived under the mutex;
live/unknown owners are preserved. No age-based lock stealing is used.

`npm run check:p35:workspace-lock` passes real child-process forced termination
in both prepared and applied journal phases, subsequent recovery, cross-process
exclusion, same-process exclusion, and legacy owner handling. One measured run
completed 100 acquire/release cycles in 117.1ms including worker startup. History
and pending JSON replacements now use rename rather than copying over the live
file. Source authoring/jobs and bundled MCP authoring checks pass.

The attempted full check (`artifacts/r6-p35-recovery-full-check.log`) failed in
the existing P15 layout test: its requested 1440px window was still 960px when
measured after a fixed sleep. The gate now waits for the actual renderer width
with a bounded timeout and reports native bounds on failure; no dock limits or
visual tokens changed. Real Electron quality passes after this correction
(`artifacts/r6-p35-os-lock-ui.log`). A fresh full regression is still required.

That fresh `npm run check` subsequently passed with exit code 0
(`artifacts/r6-p35-os-lock-full-check.log`), including ZIP extraction, clean
install and portable uninstall. Archive SHA-256:
`2800f050134b7f5533ede7ad1f647a24d44ba94c553a0f763f393e0511dbffdb`.
This checkpoint predates the persistence-retry follow-up; it is not a Round 06
delivery or acceptance of P36–P40.

## Follow-up: crash-safe undo and redo

Acceptance review found a missing case despite the earlier eight-part kernel
gate passing: terminating a two-file undo after the first deletion left only one
file and no journal, while the history cursor still described both files.
The in-flight full check in `artifacts/r6-p35-kernel-full-check.log` was therefore
stopped deliberately for this verified defect; it is not passing evidence.

Undo and redo now record prepared/applied file states plus the before/after
history cursor in the same journal. Recovery validates the referenced original
history entry and cursor, rolls prepared work back, or finishes an applied
operation without appending a duplicate history entry. Unknown or conflicting
recovery data fails closed. Existing commit journals remain compatible.

`check:p35:history-recovery` uses real child-process termination after the first
file operation and after the applied journal replacement for both undo and redo.
All four cases pass with two model files, matching history cursors, subsequent
undo/redo, and preservation of an intervening external edit. P32 ChangeSet
isolation/publication regressions also pass.

The expanded nine-part `check:p35:model-kernel` passes, including both bundled
checks. Receipt: `artifacts/p35-model-kernel-75UhJV/report.json`; source content
hash `dbfdc7c631f9b5896b5933bfd11acc98d897a363a6f396bd7faac3fca9d34dd0`.
Full regression of this history-recovery snapshot is pending. No P35 product
item is marked complete based solely on the aggregate test.

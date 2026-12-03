# P38-09 — Original-kernel delivery boundary and regression

2026-09-08. Owner approved keeping upstream Codex unmodified and deferring
seamless model/effort switching during an active Goal. Product remains **28/40**;
P38-09 is not accepted. This decision supersedes the active-switch requirement
in earlier P38-09 experiment notes, not their empirical results.

## Implemented boundary

- Model and effort controls lock while Goal is active, including between turns,
  and while a paused Goal still has an in-progress turn.
- Main-process setters enforce the same rule and also reject changes during Goal
  submission. Attempts do not pause, interrupt, or mutate the Goal ledger.
- UI explains explicit stop/wait/select/continue; ordinary conversation next-turn
  selection and immutable current-request snapshots remain available.
- Round specification, checklist and local board-download documents reflect the
  owner's decision. Online publication was not performed.

## Current verified regression

Serial session **43042 exited 0**: unified P38 and full `npm run check` passed.

- `artifacts/r6-p38-original-kernel-host-v2.log`
- `artifacts/r6-p38-original-kernel-full-v3.log`
- Real Electron production model-controls fixture:
  `artifacts/p38-model-controls-IBh8YT` (100%/150%, lock/unlock, text bounds).
- Full Workbench progress evidence:
  `artifacts/p32-plan-status-ui-SHpaHr`.
- Regression Windows ZIP: `artifacts/studio-windows/AI-Game-Studio-0.4.0-preview.1-win-x64.zip`
- SHA-256: `6eae409f901332d07828560a902c155ed54d49e68b933ae5e8c0be3fcf8dc26d`
- 524 files; bundled Codex 0.153.4. This is a dirty-worktree regression package,
  not P40 clean-source release or independent observer acceptance.

Earlier failed runs remain in artifacts: sandbox Electron page load failure,
old P32 active-selection expectation, formatter mismatch and a11y static-role
lint. The final run includes their fixes; failures were not labeled passes.

## Remaining paused-Continue defect and verified candidate

The current production Continue submits a turn while paused, then activates Goal.
Actual isolated sidecar tests demonstrate a race: three 15-token responses record
45 when activated before completion, but only 30 when the first response completes
before activation. Evidence `p38-local-goal-pause-IrMWgs` / `MPOwtC` under artifacts.
Therefore the green regression does not establish full budget correctness.

An alternative using only existing APIs passed an isolated actual-sidecar probe:
close the idle owned client, reconnect with the same state directory, resume the
same thread with explicit model B/low, verify the unchanged paused Goal, then
activate. No generation occurs before activation; all subsequent requests use
B/low and three responses record 45 tokens. Evidence:
`artifacts/p38-local-goal-pause-mKZ2YT/evidence.json`, log
`artifacts/r6-p38-reconnect-goal-accounting.log`, exit 0. The fourth deliberately
incomplete stream bounds the probe; its blocked state is not a real service error.

This candidate is **not yet integrated** into the production manager. Pending:
idle/approval/other-work guards, ownership and cancellation during reconnect,
account/catalog validation, MCP/Skill/security binding, nonzero ledger preservation,
explicit failure recovery, maintained tests, and authorized real-account matrix.
No external model calls or user project changes were made by these synthetic
loopback probes. Codex sources/binary were not patched.

## Production integration in progress (after the frozen regression above)

`CodexProcessManager.setGoalStatus('active')` now routes to idle reconnect/resume,
not a paused warm-up turn. The obsolete resume branch in turn submission was
removed. Preflight checks loaded thread states, other active Goals, approvals,
original ledger and ownership. Reconnect restores Skills, refreshes the account
catalog, resumes the exact thread with selected configuration and project MCP
binding, verifies server acknowledgement and original ledger, then activates.
Late acknowledgement does not overwrite a newer streamed Goal object.

New maintained `scripts/check-p38-idle-goal-resume.ts` replaces the old warm-up
ordering test in the catalog gate. Eight mocked-transport actual-manager scenarios
passed: success, resume failure, wrong model, account change, ledger change, busy
thread, duplicate and cancellation. Success preserves existing 123 tokens / 42
seconds / budget 1000; all scenarios assert zero explicit turn/start requests.
Catalog, input, P32 progress, lint and typecheck passed after this integration.

This newer source is **not covered by the earlier full-regression ZIP**. Remaining
work includes reconnect busy-state UI verification, repeat recovery after failed
connection/configuration, expanded concurrency cases and full regression. No
P38-09 acceptance or completion count change is claimed.

## Integrated regression completed

Session **92320 exited 0** after unified P38 and full `npm run check`.
Logs: `artifacts/r6-p38-idle-resume-unified.log` and
`artifacts/r6-p38-idle-resume-full.log`. Maintained idle-resume test now has 10
passing scenarios, adding successful retry after a failed resume and refusal to
reconnect while another Goal is active. Real Workbench evidence:
`artifacts/p32-plan-status-ui-xbVrha/goal-resume.json` (unified) and
`artifacts/p32-plan-status-ui-T0C4ab/goal-resume.json` (full). Pending state survives
catalog epoch changes; error feedback is 10px, visible and contained. No global
Studio style changes were made.

The current integrated regression ZIP contains 524 files, SHA-256
`9a2203449ec52568243d127e626904f819ffeb46f50857cdda4a8fde2366256e`.
Pong, 3D collection and Tank each completed 100 deterministic runs with one state
hash; native GPU pixel validation, ZIP extraction/install, portable uninstall and
user-data preservation passed. This remains a dirty-worktree regression bundle,
not P40 clean-source release.

Acceptance is still withheld at **28/40**: explicitly cover Plan/Agent dispatch,
audit concurrent conversation-selection/integration changes during reconnect and
transport failure recovery, and retain the separate real-account matrix requirement.
The preceding pending-regression paragraph is historical; these newer results
cover the integrated code and UI as built in session 92320.

## Final concurrency and recovery regression

Session **5164 exited 0** after `npm run check`; log:
`artifacts/r6-p38-idle-resume-final-full-retry.log`. The unified P38 gate also
passed in `artifacts/r6-p38-idle-resume-final-unified-retry.log`.
The initial sandbox Electron launch failure and interrupted full run (session
8202, no terminal result) remain recorded; neither is counted as a pass.

The maintained idle-resume test now covers 13 scenarios. New coverage verifies
integration-setting changes during reconnect, explicit project reopen after
transport failure, and concurrent conversation creation. The latter cannot
activate the old Goal or overwrite the new conversation with a stale error.
The request guard includes conversation request identity, project integration
preferences and broker connection identity. Explicit Plan and Agent dispatch
asserts model/effort plus each mode's existing permission policy.

The resulting regression ZIP has 524 files and SHA-256
`8a4b866b492c391d5d98db69a975e77379d76b0d726abf7a3da5e500f0c13542`.
Installed-package checks passed ZIP extraction, portable uninstall, user-data
preservation and legacy Tank exclusion. The bundled official Codex is 0.153.4.
This remains a dirty-worktree regression package, not a P40 release candidate.

These results close the local test gaps listed in the preceding section, not
the real-account matrix or independent observation requirements. Product count
remains 28/40 pending the remaining acceptance evidence. The evidence-scope audit
is `artifacts/r6-p38-09-acceptance-audit.md`; local synthetic-provider results must
not be described as production-account resumed Goal results.

## Real-account cross-model matrix completed

Following explicit owner approval to resubmit, session **41777 exited 0** on
2026-09-08. Evidence: `artifacts/p38-live-selection-2NG54f/evidence.json`.
The current Studio manager and official Codex 0.153.4 completed four text-only
Ask turns: Astra/medium, Sol/low, Astra/low, then Astra/medium. The first turn's
request snapshot remained Astra/medium while the next selection changed to Sol.
Reopening the same thread returned server-confirmed OpenAI Astra/low before the
final explicit change back to medium. The catalog contained nine entries.

This replaces the earlier NOT_RUN matrix status. It proves actual request values,
completed responses and server-confirmed resume configuration, not an independent
effective-model acknowledgement for each turn: `turn/start` did not return that
field. No attachments or game source were sent. This was an actual-manager test,
not live Electron interaction, not a Goal run and not P39 game authorship.
P38-09/10 acceptance consolidation and P39/P40 remain outstanding.

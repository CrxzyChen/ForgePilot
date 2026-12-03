# P38-09 — Goal resume selection gap

2026-09-08. R6 remains 28/40. P38-09 is not accepted.

## Reproduction

The actual CodexProcessManager with an isolated mock transport starts with a paused Goal and server configuration `fixture:a / high`. Selecting `fixture:b` changes the local model and effort to `fixture:b / low`. Calling `setGoalStatus('active')` emits only:

```json
{
  "method": "thread/goal/set",
  "params": { "threadId": "fixture:goal", "status": "active" }
}
```

No model/effort configuration reaches the server. The assertion that Goal continuation receives the selected model fails (exit 1).

- Probe: `artifacts/check-p38-goal-resume-selection-probe.ts`
- Log: `artifacts/r6-p38-goal-resume-selection-probe.log`
- Evidence: `artifacts/p38-goal-selection-probe-JSd1P0/evidence.json`

This is a local protocol reproduction, not a production-account request. No owner project, credentials, game files or external provider are involved. The probe remains outside passing maintained gates until the behavior is fixed.

## Why existing evidence did not cover it

`check-p32-progress-sync.ts` verifies explicit startTurn and retry snapshots, then manually emits an automatic turn notification. That does not establish automatic Goal continuation receives a pending selection. The visible Continue button directly calls setGoalStatus, whose current implementation only writes status. setModel/setReasoningEffort persist local preferences but do not update the server configuration.

The [official app-server reference](https://learn.chatgpt.com/docs/app-server) separates Goal status updates from turn configuration. The bound `ThreadGoalSetParams` has no model/effort fields. Documentation of thread/resume overrides and turn/start defaults is not proof of safe mid-turn override behavior; that boundary still requires validation against the bound sidecar.

## Required repair and tests

### Paused Continue implementation progress

The production manager now routes `setGoalStatus('active')` for a nonterminal paused Goal through the existing configuration-bearing turn submission, then sends only `{threadId, status: 'active'}` after turn/start succeeds. It preserves the objective, token budget and usage rather than creating a new Goal. The existing submission lock guards duplicate clicks. Captured connection/project/account/permission checks and a Goal-control epoch prevent reactivation after replacement, pause, clear or stop during preparation. The response must identify the original Goal before local state is updated.

`scripts/check-p38-goal-resume-selection.ts` passed eight isolated actual-manager transport scenarios: success, turn failure, activation failure, duplicate resume, next-selection change, pause during submission, Goal replacement and connection close. It asserts request ordering, selected model/effort, original budget/usage and unchanged approval/network boundaries. Added to `check:p38:copilot-catalog`. The original failing probe now passes (`artifacts/r6-p38-goal-resume-selection-fixed.log`). Existing P32 progress and P38 input checks pass.

This is not full P38-09 acceptance. An activation failure can leave the explicitly submitted turn running while the Goal remains paused. The Continue control now exposes pending/disabled state and an error explaining that distinction and how to stop an already-started turn. It retains the existing Midnight Workshop button and feedback styles, and prevents retry while a turn is running. Old-Goal responses are scoped by project/thread/Goal/account epoch.

Actual Workbench/preload/IPC recovery passed P15 in session **75331, exit 0**: `artifacts/r6-p38-goal-resume-ui.log`, evidence `artifacts/p32-plan-status-ui-9g2ILu/goal-resume.json`. Assertions cover double-click single-flight, visible bounded error text, running-turn retry prevention, error clearing on retry, and late old-Goal error isolation. Responses are fixtures with zero provider calls, not live Goal execution. UI contract, lint, typecheck and Electron build passed.

The unified P38 gate and following full `npm run check` passed in process **42536, exit 0**. Logs: `artifacts/r6-p38-goal-resume-unified.log` and `artifacts/r6-p38-goal-resume-full.log`; unified Electron evidence: `artifacts/p32-plan-status-ui-a0qtJD`. The Windows regression ZIP has 524 files and SHA-256 `0135449d8d57a777113889e3799d0e669c39c5f01a696d822ecc40535e3034b7`. Actual ZIP extraction/install, portable uninstall and user-data preservation passed. This is a dirty-worktree regression package, not the P40 clean release. This paragraph was added after the frozen-source build.

Mid-turn automatic Goal configuration changes and the real-account matrix remain open. No unsupported claim that the server returned an effective turn configuration was added. The full regression validates the implemented paused-Continue slice, not the still-missing automatic transition; P38-09 remains unchecked at 28/40.

### Bound-sidecar experiment (not a mock)

`artifacts/check-p38-offline-resume-overrides.ts` ran Studio's actual Codex **0.153.4**, with an isolated empty authentication directory and loopback-only proxy settings. No generation or Goal activation was requested. A local `thread/inject_items` fixture created a persisted rollout after the first attempt returned “no rollout found.”

The loaded thread began as `fixture-model-a / high`; a raw `thread/resume` requested `fixture-model-b / low` without overwriting sandbox/tool configuration. The response still reported **fixture-model-a / high**. Evidence: `artifacts/p38-offline-resume-3Vd7cD/evidence.json`, log `artifacts/r6-p38-offline-resume-overrides-v2.log` (exit 0 means experiment completed, not overrides applied). No real model access or availability is established by these fixture names.

Consequently, updating paused-Goal configuration via resume of an already loaded thread is not an established fix. Continue must use an explicit configuration-bearing turn submission (or another genuinely supported, verified update mechanism). Activation ordering must ensure the Goal cannot auto-start under the old configuration; changing only the local preference or adding an ignored resume override is insufficient. The remaining active-turn/automatic-continuation boundary is still open.

- A paused Goal must apply and verify the selected configuration before enabling continuation, preserving its objective, usage and project/security/tool bindings.
- Switching the next configuration during an active turn must not interrupt or mutate that turn. Define and verify when the pending configuration reaches automatic continuation; do not merely relabel UI text.
- Failed configuration application must not resume with old parameters or silently fall back.
- Capture account/project/thread/Goal ownership across async operations; prevent duplicate activation and stale acknowledgements affecting a new context.
- Test actual request order, failure and concurrent selection, then real account behavior when authorized. Preserve the original cross-model matrix and screenshot transmission restrictions; do not bypass them.

The preceding P38-08 acceptance remains scoped to explicit model/effort selection and attachment compatibility. It does not claim this Goal-resume behavior passed.

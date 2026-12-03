# P38-08 — Draft recovery and effort dispatch progress

2026-09-08. P38-08 remains unchecked; R6 stays 27/40 until current-source gates and acceptance review pass.

## Executed

- `check:p38:copilot-input` passed. The actual manager with a fixture transport rejects image input before Goal writes, preserves immutable retry bytes/model, rejects unsupported effort, and sends `effort: null` for a model with an empty supported-effort list. Switching the next selection cannot mutate the sent request.
- Typecheck and `check:studio-ui-contract` passed.
- The first P15 run failed before renderer assertions with GPU process exit -1073741515 / ERR_ABORTED. Log: `artifacts/r6-p38-draft-recovery-ui.log`.
- The isolated host P15 run (session 59527, exit 0) passed. Log: `artifacts/r6-p38-draft-recovery-ui-host.log`; evidence: `artifacts/p32-plan-status-ui-fUr8Fn/copilot-draft-recovery.json`.
- Real Workbench/preload/IPC assertions verify failure leaves the draft and attached current document intact, displays an actionable alert, resends identical input on retry, and clears the prompt after success.

## Boundaries

The UI rejection is an IPC fixture, using the current document attachment; it does not prove an actual provider image response or UI-driven model switching. Manager modality rejection is covered separately by an image fixture. No external model calls, owner conversation access, or game-file modification occur in this test. No new visual styling was introduced; tests follow the existing Studio UI contract.

The IPC test replacement is restored after the scenario. The subsequent unified P38 gate passed on the source including restoration mode validation (session 53672; log `artifacts/r6-p38-draft-unified.log`, evidence `artifacts/p32-plan-status-ui-H6ObNC`). Its following full regression stopped at formatting in `scripts/check-p38-copilot-input-turn.ts`, so the combined process exited 1. Log: `artifacts/r6-p38-draft-full.log`. The formatter was then applied without changing assertions; full regression must be rerun. Real cross-model account matrix and the previously denied screenshot transmission remain NOT_RUN.

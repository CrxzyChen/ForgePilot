# P38-09 — Active Goal transition: actual sidecar findings

2026-09-08. Product progress remains 28/40; P38-09 is not accepted.

## Local experiment, not a production account

`artifacts/check-p38-local-goal-pause.ts` runs the bundled Codex 0.153.4 against a synthetic Responses HTTP endpoint bound to `127.0.0.1`. It uses an empty isolated Codex state directory, an allowlisted environment without credentials, and dead-loopback proxies for other hosts. No external model service or owner project is used. This fixture provider is not added to Studio's public provider choices.

The local response stream is held open while the experiment changes Goal status, then released with a synthetic 15-token completed response. All observations are bounded; the no-pause control intentionally ends its fourth stream without a completion event to avoid unlimited local continuation.

## Results

1. Pause during the held response did not interrupt the turn or close its stream. Releasing the response completed that same turn normally. No automatic follow-up was observed during the following 500ms. Evidence: `artifacts/p38-local-goal-pause-a4WA68/evidence.json`, log `artifacts/r6-p38-local-goal-pause-v2.log`, exit 0.
2. However, the paused Goal's `tokensUsed` remained **0** after that completed response. The experiment does not establish that the usage ledger can be preserved during this transition.
3. In the no-pause control, three synthetic responses completed and the Goal recorded **45 tokens**. Automatic turns occurred; the deliberately incomplete fourth response failed and the Goal became blocked. Evidence: `artifacts/p38-local-goal-pause-e22gkM/evidence.json`, log `artifacts/r6-p38-local-goal-pause-control.log`, exit 0. That final blocked status is a fixture termination condition, not a production service error.
4. The first unknown fixture-model request omitted effort at the local Responses wire layer, while later automatic requests included medium. This does not prove any production model's effort handling. Request-level and provider-effective configuration must remain distinguished.

## Design consequence

Do not implement hidden pause/resume as if it were a transparent next-model switch: it changes Goal accounting. Do not patch displayed totals, reduce the objective, or silently exempt tokens merely to make a test pass. The earlier experiment also demonstrated that `thread/resume` of a loaded thread ignores requested model overrides.

A reliable implementation needs a supported way to update **future turn defaults without changing the active turn or Goal lifecycle/accounting**, with a server acknowledgement and ownership/revision guard. The currently bound generated client protocol has no dedicated next-turn-settings write request; turn/start overrides cannot be assumed to be safe mid-turn. A minimal upstream/sidecar extension is a candidate requiring an explicit maintenance decision, not yet implemented or authorized here.

The paused-Goal Continue fix and its successful full regression are recorded separately in [the Goal selection gap](P38-09-GOAL-SELECTION-GAP.md). They do not close this active automatic-continuation requirement.

Configuration reference used for the isolated fixture: [official advanced configuration](https://learn.chatgpt.com/docs/config-file/config-advanced). The empirical results above come from the bound binary, not from documentation inference.

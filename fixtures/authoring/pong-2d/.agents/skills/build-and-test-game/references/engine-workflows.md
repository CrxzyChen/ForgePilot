# Engine workflow details

These are conditional capability notes, not a mandatory itinerary. Use only the sections needed by the task; build/package/Player checks apply to corresponding delivery or shared-runtime work.

# Build and test the game

When a Studio completion Goal is active and its tools are available, call
`completion.run_current` to recover recorded work, including after a restart.
This does not apply to unrelated local or Codex Goals. Its Run ID, active Plan step, waiting
reason, linked Tool Calls/jobs/ChangeSets/runtime/tests/builds/packages,
checkpoint, and budget are the durable recovery authority. Resume the recorded
wait or next unfinished step; never repeat a provider call, ChangeSet, test,
build, or package merely because transient UI progress is absent.

First identify the project's selected backend and manifest version. The replay,
checkpoint and SDK-discovery instructions below apply only where that backend
implements the corresponding tools; do not switch backends to obtain them.

When a script capability appears missing or the project predates the installed
Studio, use `script.api` if it describes the selected backend. It returns that backend's SDK and
whether `scripts/game-sdk.d.ts` matches it. Propose any declaration migration
through a reviewed ChangeSet; an old project declaration is not evidence that
the current runtime lacks an API.

## Executable tests

`test.run` executes structured `assertions` and/or replay `expectedHashes`.
Put explanatory prose in `documentation`, not in `assertions`. A run with no
assertions or hashes is a smoke check, not proof of the described behavior.
Assertion targets use the actual object and Component instance IDs from the
snapshot (not the Component type). For example, compare a paused player's
position against an earlier checkpoint:

```json
{
  "id": "assertion:player-stays-paused",
  "tick": 20,
  "target": {
    "objectId": "game:player",
    "componentId": "game:player/transform",
    "field": "position"
  },
  "operator": "equals",
  "compareTick": 10
}
```

Use `expected` instead of `compareTick` for a literal. Choose checkpoints
that the test actually executes; missing snapshots or targets fail. Test-file
`scene`, `ticks`, `seed`, and inputs are respected; a referenced replay supplies
its own defaults. For a regression, establish that the incorrect expectation
or unrepaired behavior fails before calling the repair verified. Keep
deliberately failing probes separate from the normal passing release suite.

For UI content clearance, use `fitsUiContent` when the installed `test.run`
descriptor exposes it. It is an assertion operator, not a separate tool or
project capability; an unchanged MCP transport version does not mean it is
absent. The descriptor provides the exact expectation format: text/button
semantic target, image/button container, fractional artwork `inset`, explicit
`viewport`, and pixel `minimumMargin`. Do not add `field` or `compareTick`.

Measure a conservative interior against the actual panel artwork and check
every required line/title/button at the supported resolutions and UI states.
Matching an authored anchor or layout size does not prove glyph containment.
Read `test.result` failure diagnostics (`state.uiContent`) for measured bounds
and four margins. Repair the layout rather than loosening artwork insets or
removing failing assertions. Passing geometry still requires real-frame review
for decorative borders, contrast and visual quality; never add fake measured
state to game Components just to make a test pass.

## Validation and release workflow

For a long deterministic checkpoint, use `runtime.navigate_checkpoint` to start
a bounded prefix and pause. Then read `runtime.read_state` and call
`runtime.advance_ticks` with its `sessionId`, `generation`, `tick` as
`expectedTick`, and a batch of 1–200 `ticks`. Each batch stays paused, preserves
the current world, queued inputs and seed, and returns every snapshot in that
batch. Capture/review the required resulting checkpoints. A stale checkpoint
fails instead of advancing twice; after an uncertain response, read current
state before deciding whether to continue. Project budgets and native execution
guards still apply to each batch. Reduce batch size for expensive scenes rather
than raising safety limits. `runtime.resume` starts live playback and is not a
deterministic batch-navigation substitute; `runtime.step_tick` remains one Tick.

At a successful paused checkpoint, call `runtime.export_input_log` with the
current `sessionId`, `generation`, and `expectedTick`. It retains initial Scene,
seed and consumed semantic inputs, commands and controls, including earlier
batches. Use the returned content-addressed `inputLogId` with
`runtime.compare_player`, a descriptive `checkpointId` and viewport. Do not
also override its ticks/inputs/seed. The tool independently runs Studio and the
packaged Player in batches of at most 200 Ticks (10000 total), checks the
recorded final state, and compares actual frame/resource/audio evidence.
The checkpoint name alone is only a label and cannot recover a route. Export
before restarting or closing a session. A changed project revision, incomplete
recording, corrupt log or unsuccessful batch requires a new recording or a
reported defect, not a fallback menu comparison. Local exported logs survive
Studio restart but are derived evidence, not approved game source; use a
ChangeSet when promoting a recipe into the project's release replays.

1. Run `project.validate` through the `ai-game-engine` MCP server.
2. Run the narrowest relevant replay or test; expand to the full project suite only for affected shared behavior or an explicit acceptance task.
3. For interactive diagnosis, call `runtime.run`, then use
   `runtime.read_state`, `runtime.input`, `runtime.pause`,
   `runtime.step_tick`, `runtime.resume`, `runtime.restart`, and
   `runtime.stop`. Preserve the returned `sessionId`; a single step must
   advance the paused world by exactly one Tick without replaying Tick zero.
4. Read `renderSnapshot`, `debugSnapshot`, diagnostics, state hash, generation,
   and sequence from the runtime result instead of guessing viewport state.
5. Report failures with stable code, file path, JSON pointer, Tick, system, and semantic entity ID when available.
6. If the requested delivery needs a build, run its configured target after applicable validation and tests pass.
7. For a requested build, read the build report and verify that only reachable Scenes, Prefabs,
   scripts, images, audio, and fonts are packaged; inspect orphan diagnostics.
8. For shared-runtime changes, compare the affected Studio and Player behavior at matching source and runtime versions. Choose state, input, physics, visual or audio evidence according to the changed behavior. For standalone delivery, also satisfy the release acceptance criteria; a startup verification does not establish gameplay completion.
9. Discover tests with `test.list`; never infer success from an empty suite. Run
   a named test with `test.run`, then use source diagnostics, call stack, scopes,
   watches, and fixed-Tick stepping to explain failures.
10. Inspect `source_control.status` and Diff before version-control work. Commit
    only reviewed/staged files; preserve unrelated work through branch, Stash,
    conflict, and remote operations.

# MVP product contract

Current owner direction (2026-11-15): N14 plan revision124 separates authoring01–07 from runtime08–10 (scene/state handoff, behavior instance lifecycle, gameplay pause/input routing). See [mainline](development/GAME-CREATION-MAINLINE.md) and [runtime contract](development/contracts/N14-RUNTIME-GAMEPLAY.md). Current task remains N14-01. Documentation only; peripheral expansion paused; original behavior/failures and independent environment/performance/device qualification retained. Earlier scope/scheduling below stays historical.


Current scope update (2026-11-13): the product is no longer restricted to Windows desktop or single-player. See [capability scope v2](design/ENGINE-CAPABILITY-SCOPE.md) and the [Server/Platform capability plan](development/SERVER-PLATFORM-CAPABILITY-PLAN.md). N12-01 capability profiles/admission, N12-02 providers, N12-03 window/display/text/lifecycle, N12-04 project fonts/basic shaping, N12-05 Rendering glyph atlas , N12-06 device input , N12-07 compound bodies/basic joints , N12-08 XY navigation/bounded local avoidance, N12-09 audio routing/low-pass/stereo panning and N12-10 explicit rendering feature tiers/bounded effects have source-bound functional acceptance; the remaining N12/N13 items are planned, not implemented; Windows package statements below describe the original MVP delivery slice. Existing acceptance and separate performance/device qualification remain unchanged.

This document records the historical MVP scope. Accepted later-round extensions
are recorded in architecture decisions. Round 06 adds bounded static-model
authoring within Studio and its game-resource/runtime integration; see
[ADR 0025](architecture/0025-ai-native-model-resources.md) and the
[Round 06 specification](rounds/ROUND-06-MODEL-AUTHORING.md). This does not expand
the MVP retrospectively or promise sculpting, skeletal animation or a CAD suite.

The owner has selected [Round 08: Studio animation](rounds/ROUND-08-ANIMATION.md)
as the next iteration direction. It adds a separate, planned animation workstream;
this historical MVP scope and completed acceptance claims remain unchanged.

## Outcome

A solo developer can ask the Studio to add or modify one feature in the sample
2D strategy game. Codex produces a structured change set, the human can preview
and approve it, the kernel applies it transactionally, headless tests verify it,
and the developer can run or roll it back.

## Required vertical slice

- Explore one finite 2D map with a player-controlled unit.
- Merge compatible neutral units into the player's force.
- Capture a granary, armory, and factory.
- Let captured sites produce resources or upgrade units automatically.
- Encounter simple hostile units and choose an exploration order.
- Reach and persist a deterministic victory state.
- Add one resource site through an AI request without editing Rust code.

## Required AI loop

1. Inspect project schema and current world.
2. Produce a typed `ChangeSet` without mutating files.
3. Validate references, invariants, and expected effects.
4. Present a human-readable and machine-readable diff.
5. Apply only after approval and record an audit event.
6. Run deterministic simulation and acceptance tests.
7. Explain failures by file, field path, tick, system, and semantic entity ID.
8. Commit or atomically roll back the entire change.

## Non-goals

- General-purpose Unity, Unreal, Godot, or Cocos compatibility.
- 3D rendering, skeletal animation, visual shader graphs, or multiplayer.
- A marketplace, asset store, mobile export, or collaborative cloud editor.
- Inventing a renderer, physics engine, audio codec, or general programming
  language.
- Letting AI drive a scene editor through mouse and keyboard automation.

## Release acceptance

- A clean machine reaches the first approved AI change within 30 minutes.
- One command runs formatting, type checks, unit tests, deterministic replay, and
  the vertical-slice smoke test.
- The Windows package contains Studio, runtime, sample project, and diagnostics.
- Repeating the same world, commands, and seed produces the same snapshot hash.

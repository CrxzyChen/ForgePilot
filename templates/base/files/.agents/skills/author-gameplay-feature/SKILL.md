---
name: author-gameplay-feature
description: Add or change runtime gameplay through the installed Game SDK, semantic engine tools, ChangeSets, and deterministic tests.
---

# Author gameplay with the installed Game SDK

Inspect `scripts/runtime.json`, the installed `scripts/game-sdk.d.ts`, relevant
Scenes, Component schemas and input actions. Game SDK is the sole SDK; import
`@aigame/sdk` and check `runtime.sdk.describe` when available. A registered
Component or listed optional method does not prove that the selected backend
admits it. Do not reuse historical SDK APIs or silently upgrade a project.

For SDK 2, `defineSystem`/`defineBehavior` declare synchronous `onFixedUpdate(ctx)`
and `onEvent(event, ctx)` callbacks returning `undefined`. Do not invent startup,
frame, collision or destroy hooks. Keep authoritative gameplay data in Components
or `ctx.getState`/`ctx.setState`; module variables are not persistent gameplay
storage. Use `ctx.tick`, `ctx.randomU32`, declared semantic input actions and
queued typed Events. Callback contexts/views expire; detached copies are values,
not live world ownership. Never add guest wall clock, ambient randomness,
filesystem, network, process or reentrant Event delivery.

Declare modules, systems, query filters, object namespace, writable Component
keys and optional backend resources in the selected manifest. Use stable IDs and
typed operations such as `spawnTyped`, `instantiatePrefab` and `destroy` only
within their installed authority. Physical bodies require selected physical
birth/death operations. Generic transform writes do not move a solver body.
Let the engine own simulation, path following, spatial indices and resource
residency; avoid repeated full-world scans and copying internal state into scripts.

When a selected persistence mailbox admits them, use `requestSave`, `requestLoad`
or `requestScene` and consume the matching `takePersistenceResult` terminal
receipt. A request ID is not completed I/O or a scene switch. Physical/navigation
continuation requires the host's selected complete solver save; a Component
checkpoint cannot promise it. Audio and animation controls are also selected
capabilities; intent/clock state is separate from audible or rendered output.

For native physics, characters or navigation, read the installed
[motion contract notes](../author-scene/references/native-motion-contracts.md).
This companion resource is installed by the base template; verify its presence
and backend applicability before using it in an existing project.

Use semantic authoring commands for the change. Preview and validate the complete
ChangeSet, then apply within existing task authorization and the effective
approval policy. Preserve local rules, transaction audit and exact authoring
rollback. Guest intent failure, failed solver sessions and external I/O have
different recovery guarantees. Add or reuse a deterministic observable scenario,
run the affected checks and continue through relevant fixes. Compare Studio and
Player when shared behavior or the requested acceptance requires both hosts.

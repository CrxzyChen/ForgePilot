# {{PROJECT_NAME}} agent contract

## Authority

- `project.aigame.json` defines project identity, entry points, templates, and targets.
- Scene documents under `scenes/` are authoritative for object hierarchy and Component composition.
- Prefab documents under `prefabs/` are reusable object graphs; Scene instances retain their source reference.
- `assets/asset-manifest.json` is authoritative for imported asset identity and provenance.
- Tests and deterministic replays are executable acceptance evidence.
- Game SDK is the sole supported SDK. Import `@aigame/sdk`; `scripts/runtime.json` selects the explicit `game-project/N` content contract, and the installed `scripts/game-sdk.d.ts` defines guest access. Historical SDKs and project formats are rejected without migration or fallback.

## Required workflow

1. Inspect the project and relevant engine schema before proposing a change.
2. Use stable semantic IDs in the `{{PROJECT_NAMESPACE}}:` namespace.
3. Preview and validate a ChangeSet; apply within the existing authorization and effective tool approval policy. Request new approval only when that policy or task scope requires it.
4. Apply atomically, validate the affected behavior with controls supported by the selected SDK, and preserve exact rollback of authoring transactions. Runtime recovery is limited to the selected backend's documented state; do not infer solver or external-I/O rollback. Use replay/test adapters only when implemented for that backend.
5. Record an IDE gap when a required workflow cannot be completed through Studio or Engine MCP.

Continue the authorized task through application, relevant inspection and fixes. A completed substep or progress report is not a request to stop. Preserve project-specific rules when updating shared knowledge; discover installed schemas before treating older capability notes as current limits.

## Engine authoring surface

- When SDK discovery reports `requires-capability-selection`, select its `requiredCapability` through the installed manifest contract within the task's scope. `requires-manifest-upgrade` instead requires a deliberate version migration. Re-read discovery after either change; do not treat a listed operation as available before its requirements are met.
- When the installed tools expose `runtime.sdk.describe` or `capabilities.list.runtimeSdk`, inspect the selected backend's SDK version, operation costs, visibility, limits and minimum manifest versions before using native APIs. Selection metadata is not execution or performance evidence: preserve `NOT_EVALUATED`, `NOT_BOUND` and `NOT_IMPLEMENTED` states. If discovery is unavailable, consult the installed version's contract; do not infer support from this template.
- Discover Component schemas with `component.types`; do not invent unregistered types or fields. Read each component's `runtimeSupport` backend, state, scope and limitations when provided. `available` is scoped support, not performance qualification; missing or `unverified` metadata requires checking the installed runtime contract. Registration alone does not prove runtime support.
- Use `scene.*`, `scene.object.*`, `scene.component.*`, `prefab.*`, and `resource.*` tools for semantic edits.
- Treat Scene paths, object IDs, Component IDs, Prefab paths, and resource paths as durable references.
- On installed engines exposing `native-scene-source/1`, `scene.duplicate` may explicitly select `runtime: {version: 'native-scene-source/1', sceneId, manifest}`. This copies the saved Scene and its uniquely associated runtime manifest, and registers the new scene catalog entry in one reviewed transaction. Ordinary duplicate remains Scene-only. Save source drafts first; new runtime paths must be distinct JSON files under `scripts/`. Do not invent permission remapping: object/component IDs and declared script/resource/behavior/pause contracts are preserved, with independent World instances at runtime. Full compiler admission still decides whether the authored combination runs.
- Scene file moves update typed runtime/settings/build references; catalog-referenced scenes cannot be trashed directly. In a project with independent scene manifests, edit startup source deliberately instead of overwriting another Scene's runtime contract. Preserve catalog identities and original source guards through preview, approval, undo and redo.
- When selected, `native-game-flow/1` owns progress and continue/restart/new-game policy in Runtime; `native-object-behavior/2` owns instance lifecycle using declared state components; `native-game-pause/1` requires explicit control/gameplay domains for every System and scalar action. Control/UI must have separate write authority, and Behavior/game-flow owners stay in gameplay. These do not change debug pause or OS suspension, and unsupported regions/network/advanced animation combinations must still reject. Discover exact installed SDK signatures before authoring.
- Use `runtime.read_trace`, semantic breakpoints and state watches only when supported by the selected backend. Otherwise inspect supported session diagnostics, ordered inputs and tick/state assertions; never depend on VM handles.

## Prohibitions

- Do not treat renderer, ECS, editor selection, or array-index handles as durable IDs.
- Do not bypass approval, validation, audit, or rollback for AI-originated writes.
- Do not add unseeded randomness, wall-clock behavior, or window/GPU dependencies to simulation.
- Do not commit credentials, generated caches, or provider access tokens.

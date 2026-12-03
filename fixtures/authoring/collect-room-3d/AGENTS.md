# collect-room-3d authoring fixture agent contract

## Authority

- `project.aigame.json` defines project identity, entry points, templates, and targets.
- Scene documents under `scenes/` are authoritative for object hierarchy and Component composition.
- Prefab documents under `prefabs/` are reusable object graphs; Scene instances retain their source reference.
- `assets/asset-manifest.json` is authoritative for imported asset identity and provenance.
- Tests and deterministic replays are executable acceptance evidence.
- Game SDK is the sole supported SDK. Import `@aigame/sdk`; `scripts/runtime.json` selects the explicit `game-project/N` content contract, and the installed `scripts/game-sdk.d.ts` defines guest access. Historical SDKs and project formats are rejected without migration or fallback.

## Required workflow

1. Inspect the project and relevant engine schema before proposing a change.
2. Use stable semantic IDs in the `collect-room-3d:` namespace.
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
- Use `runtime.read_trace`, semantic breakpoints and state watches only when supported by the selected backend. Otherwise inspect supported session diagnostics, ordered inputs and tick/state assertions; never depend on VM handles.

## Prohibitions

- Do not treat renderer, ECS, editor selection, or array-index handles as durable IDs.
- Do not bypass approval, validation, audit, or rollback for AI-originated writes.
- Do not add unseeded randomness, wall-clock behavior, or window/GPU dependencies to simulation.
- Do not commit credentials, generated caches, or provider access tokens.

## 3D authoring rules

- Use Transform3D, Camera3D, Mesh, Material, Light, and Collider registrations from the 3D capability.
- Keep simulation independent from frame rate, viewport size, renderer handles, and physical key codes.
- Treat meshes, materials, and textures as referenced resources with stable semantic IDs.
- For parametric game props and buildings, use `.agents/skills/author-static-model/SKILL.md`; for imported models, use `.agents/skills/edit-imported-model/SKILL.md`.
- For reference-driven props, buildings and environment assets, use `.agents/skills/refine-static-assets/SKILL.md`: inspect supplementary views, compare camera-matched overlays and revise editable controls. This experience does not include character modeling recipes.
- Use `model.observe` with the current source revision for actual model images. Observation is read-only and does not publish a game resource.
- Read `.agents/skills/model-art-direction/SKILL.md` and its editable style guide for model appearance. No fixed game art style is imposed by Studio.
- Use `.agents/skills/author-prefab-resource/SKILL.md` for shared instances, generated assets and provenance; model publication and game validation are distinct steps.

## Empty project authoring rules

- Add only the capabilities the game actually needs.
- Use Scene, object, Component, Prefab, resource, System, Command, and Event semantic operations.
- Keep gameplay vocabulary in project scripts and project Component schemas, never in engine-core files.
- Validate affected references and behavior after application; deterministic tests are required when gameplay semantics change, not for unrelated instruction or cosmetic edits.

## Windows release rules

- Development and Release builds are separate products with separate contents.
- Release output excludes Studio, Codex, project instructions, source, tests, caches, audit logs, and credentials.
- Build reports include engine/project versions, hashes, licenses, and selected asset provenance.

## Game SDK project contract

Use `scripts/runtime.json` and the installed `scripts/game-sdk.d.ts`.
The dimensional template selects the initial manifest version; read the actual
project manifest before using APIs that require an explicit capability selection.
Historical SDKs are unsupported; missing capabilities must be reported to the engine.

- Source Scene and project code remain authoritative. The native manifest lists
  module source paths, ordered systems/exports, writable component instances,
  optional object namespaces, seed and input action types.
- `builtin_components` selects ordinary implemented engine types. Capabilities
  with separate manifest selection, such as audio, admit their schemas through
  that selection; consult the gameplay skill for the installed contract.
  Declare custom types in `capabilities/components.json`; do not duplicate or
  override engine type definitions.
- Metadata tags and `core:prefab-instance` provenance are supported stored data.
  Flat instances created by the authoring tools run from their expanded Scene
  components; playback does not re-read or expand the prefab source. This does
  not by itself register a runtime prefab. To instantiate by prefab ID, explicitly
  use `game-project/4` with `prefabs: ["prefabs/example.prefab.json"]`, then
  call `instantiatePrefab(prefabId, instanceId)`. It queues the full typed group
  at callback exit and returns a source-to-instance ID map. The catalog is loaded
  once and included in revision checks. Version /4 rejects hierarchical, hidden
  or disabled prefab objects. Explicit /5 supports those object states with parent
  IDs remapped per instance, native world affine transforms, and rectangular shape
  rendering in Studio/Player. Source component flags are supported in /5 scenes and prefab catalogs.
- Game 2D presentation supports transforms, cameras and rectangular
  shapes; /5 preserves hierarchy, shear and inherited object flags. Hidden objects
  continue gameplay; systems remain global even when particular objects are
  disabled. Explicit /5 cameras support full invertible 2D affine transforms plus zoom,
  including inherited shear and reflection. Singular or GPU-unrepresentable
  camera matrices are rejected. Earlier flat manifests retain their camera limits.
  Check the installed adapters separately for sprites, audio and UI; legacy
  registration is not evidence of native support. The gameplay skill
  routes to their supported selection and host delivery contracts.
- Explicit /6 (2D) and /7 (3D) can select `native-scene-physics/1` through
  the installed manifest contract. Read the gameplay skill for supported
  body composition, query/motion SDKs and persistence restrictions. Internal
  solver features are not automatically available to project scripts.
- Explicit /7 can select 3D transforms, spatial bounds, Camera3D, cube Mesh3D
  and opaque Material tint/roughness in a 3D scene. Check installed discovery:
  resource meshes require the installed resource-catalog adapter and an explicit
  /7 `resource_catalog` (`native-resource-catalog/1`, OBJ/GLB mesh IDs, relative
  paths and content hashes). Bind by declared mesh ID; undeclared editor assets
  are not admitted. Texture overrides, other primitives, transparency and lights
  require their own native support. This does not upgrade an existing /3 project or
  certify performance; do not generate geometry implicitly from spatial bounds.
- Explicit /8 selects a mixed scene and both dimensional spatial indexes. Use
  independent transforms/cameras; 3D draws before the 2D overlay. A single object
  may carry both supported groups. Spatial requests require `space: "2d" | "3d"`;
  /6 and /7 reject this additional field. /8 may select one 2D or 3D physics solver
  and the supported resource catalog; it does not supply dual solvers. Game UI
  requires its own supported catalog and host integration. Physical persistence requires a separately supported host save contract;
  consult the gameplay skill. Ordinary source and installed discovery remain authority.
- Use synchronous `onFixedUpdate(context)` and `onEvent(event, context)`.
  Explicit `game-project/6` retains /5 object behavior and adds
  `querySpatialSnapshot` when supported by the installed runtime. Queries read
  the last committed whole-Tick snapshot, including after current-Tick writes;
  returned object IDs may no longer exist in current component state. These are
  bounds queries, not physics or precise mesh hits. Check SDK discovery for
  request limits and costs; do not upgrade the manifest merely to follow a recipe.
  Components and `getState`/`setState` own gameplay state across Ticks, not automatic
  disk saves. For disk persistence, consult SDK discovery and the native gameplay
  skill's explicit mailbox capability and host restrictions. Module locals
  are reset each Tick, while compiled modules stay resident. SDK handles expire
  after their callback; views also expire after component writes.
- Scene switching is host-specific. Where installed discovery supports it,
  Studio/Worker dispatches `requestScene(sceneId)` with explicit
  `native-persistence-mailbox/2` and `scripts/scenes.json`. Read the native
  gameplay skill for this path. Independent Player window workers require the
  exported `native-player/4` compiled scene catalog; /2 and /3 bundles do not
  dispatch scenes. A Studio switch alone does not establish standalone delivery.
- `readComponentEnabled`/`setComponentEnabled` read and write local component flags.
  Writes use component authority and are immediately visible, expire old views,
  and roll back with a failed Tick; no-op flags do not create changes. Disabled
  components remain readable/queryable; rendering skips disabled shapes/cameras
  and a disabled Transform2D supplies identity locally. System callbacks remain global.
- Component/field calls use object ID plus component instance ID, not component
  type. Field writes are immediately visible; structure queues commit after each
  callback. Events deliver in order on the next Tick. Failed Ticks roll back
  component and system state and discard pending commands. A failure after the
  physics phase starts can leave solver state changed; the session is failed
  and cannot continue. Do not claim full solver rollback or resume that session.
- Read the gameplay skill for manifest edits and the native validation
  skill for supported controls. Unsupported replay/debug operations must be reported as engine gaps.

The template selects the native path; it does not certify full R10 capability or
performance qualification. Continue authorized work and preserve shared
ChangeSet validation, effective approval policy, audit and exact rollback of
authoring transactions; runtime recovery remains subject to the boundaries above.

## Native 3D preset

New empty-3d projects start with `game-project/7`: hierarchy, Transform3D,
spatial bounds, affine Camera3D, cube Mesh3D and opaque material tint/roughness.
Use the shared Game SDK gameplay and validation skills. Registered editor
components are not automatically supported by this runtime. Select resources,
physics and persistence through their installed contracts when needed; do not
create a legacy manifest to bypass a missing native feature. Lights, transparency,
other primitives, animation, audio and game UI need their own native adapters.
This preset does not certify complete 3D rendering or R10 performance.

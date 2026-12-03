## Game SDK project contract

Use `scripts/runtime.json` and the installed `scripts/game-sdk.d.ts`.
The dimensional template selects the initial manifest version; read the actual
project manifest before using APIs that require an explicit capability selection.
Historical SDKs are unsupported; missing capabilities must be reported to the engine.

For project /9 rendering1 and pinned animation/3 controllers, read the installed
gameplay skill's `references/render-animation.md`. The engine owns poses, root
solver intents, skin/morph GPU work and semantic socket followers. Scripts use
existing Game SDK intent and writable parameters; source selection is not a
performance guarantee.

For Project10 audio2, read the gameplay skill's
`references/audio2.md` after checking the installed compiler/runtime and host.
Project10 selects audio2 and/or UI catalog5 with rendering1. It keeps Game SDK2;
older manifests keep their own selection contracts. Generated Player15/16
packages require matching independent admission and output consumers.

For Project10 UI catalog5/document2, read the gameplay skill's
`references/ui2.md` alongside `references/ui.md`. Check the selected compiler,
engine-owned font/image admission and affected Studio/Player host. The current
pinned AIGameSansSC font includes U+FFFD for the replacement policy. Check the
installed font's coverage when authoring for a different engine version.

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

For explicit Scene instances and object Behavior, read the gameplay skill's `references/scene-composition.md`. Factory names alone do not select object behavior.

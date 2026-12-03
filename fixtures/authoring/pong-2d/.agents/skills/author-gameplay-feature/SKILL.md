---
name: author-gameplay-feature
description: Author gameplay in this Game SDK project using typed components, ordered systems, native input, events and explicit state.
---

# Author native gameplay

Read `scripts/runtime.json`, `scripts/game-sdk.d.ts`, the affected Scene
and `capabilities/components.json`. Use `@aigame/sdk`'s `defineSystem` with
synchronous `onFixedUpdate(context)` or `onEvent(event, context)`. The declaration
file documents available methods and limits; do not copy legacy lifecycle APIs.

Register each source module as `{id, source}` and each ordered system as
`{id, module, export, writable:[{object,component}], object_namespace}`. Set the
namespace to null when creation/destruction authority is unnecessary. IDs include
a namespace; component references identify instances, separately from types.
Select ordinary builtins through the installed `builtin_components` contract;
capabilities with their own selection (such as audio) install their engine schemas
through that selection. Custom descriptors belong only in
`capabilities/components.json`. Match every required field and type.

Keep state across Ticks in components or per-system `getState`/`setState`; never
rely on module locals surviving a Tick. Read/write fields with JSON Pointers.
Batch at most 256 accesses; copied results are independent, views become stale
after writes or callback exit. For type-specific work, page through the engine's
`queryComponents(type, after, limit)` index (at most 256 keys per page), rather
than querying every object and probing its components. Disabled members are
included; inspect flags when behavior depends on activation. Each page observes
current committed structure; a cursor is a lexical boundary, not a retained world
snapshot. Use `queryObjects()` only when the operation needs every object (O(N)).
`spawnTyped`, `addTypedComponent`, `removeComponent` and `destroy` queue structural
work at callback safe points. Events deliver next Tick in order. Use seeded
`randomU32` and `context.tick`; wall clock, filesystem and networking are absent.

For runtime Prefabs, explicitly select a supported catalog manifest (starting at
`game-project/4`) and list source paths in `prefabs`. Use
`instantiatePrefab(prefabId, instanceId)`, not legacy `spawnPrefab` or its override
arguments. Returned IDs identify the queued objects; they become available after
callback exit. Follow the installed contract's metadata/component limits and
validate the source catalog before playback.

For a mixed /8 scene, spatial queries require `space: '2d' | '3d'`; the result
identifies that space. Object hierarchy is shared but dimensional transforms and
cameras are independent. Use semantic components in the intended space; an absent
transform supplies local identity. Earlier single-space manifests reject `space`.

Declare semantic input types in the native manifest and bindings in
`input/actions.json`. Held values persist until an explicit release; null means
no input received. Current Studio keyboard/pointer input supports number/boolean.

For disk saves or scene transitions, read
[references/persistence-and-scenes.md](references/persistence-and-scenes.md).
Check the installed mailbox and host contracts: component state is not a disk
save, Studio and Player save formats differ, and standalone scene dispatch
requires a compiled scene catalog. Physical saves require the installed host's
complete solver-save path; select the checks described in that reference.

For physics authoring, read [references/physics.md](references/physics.md) for
scene admission, queries, motion, characters and physical Prefabs. Check the
installed manifest and SDK first; internal solver support does not establish
project access.

For pathfinding, engine character following or changing navigation obstacles, read
[references/navigation.md](references/navigation.md). Check the explicit navigation
selection and system writer permissions; navigation boxes do not create colliders.

For audio, check discovery for `native-scene-audio/1` and the installed manifest's
selection contract. Read [references/audio.md](references/audio.md) for semantic
component creation, binding and resource admission. Bind engine-owned
`audio:voice` components and use the declared `controlAudio`/`readAudio` methods
with explicit writer permissions;
do not substitute legacy `audio:source` or update playback position every Tick.
Check resource delivery and the affected host's playback support separately:
committed voice state and a packaged clip do not prove audible output.

For game UI, verify the installed project's supported source/manifest admission,
script bindings and the affected host's layout and interaction path. Read
[references/ui.md](references/ui.md) when selecting a UI catalog or wiring buttons.
An internal
UI document, host session test, registered `ui:*` component or rendered 2D overlay
does not establish ordinary project access. Do not insert internal UI protocol
fields into the game manifest unless its installed schema admits them.
For either capability, report missing engine
links and continue independent supported work; do not substitute custom
descriptors for unsupported engine components.

Prepare and inspect the complete source change, then apply through the existing
authorization and effective tool policy. Validate changed runtime behavior with
native start/step/read_trace and stable component IDs; send a reproducible input
sequence when input affects the behavior. For source-only changes, use the relevant
compiler or declaration checks; exercise runtime behavior when those changes can
affect execution. Inspect source diagnostics on failure. Capabilities unavailable through the
selected project compiler and SDK require engine work, not a legacy fallback.

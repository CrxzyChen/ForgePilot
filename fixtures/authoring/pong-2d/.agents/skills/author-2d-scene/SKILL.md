---
name: author-2d-scene
description: Compose a 2D Scene using the camera, visual, input and interaction capabilities supported by the project's selected runtime.
---

# Author a 2D Scene

Check the selected runtime manifest and installed SDK declarations before choosing
components. For Game SDK, follow the selected manifest contract: use
Transform2D, Camera2D and rectangular Shape2D with semantic input. Manifests /3
and /4 require flat, enabled, visible objects; explicit /5 supports hierarchy,
inherited object flags and affine rectangular shapes in Studio and Player.
Manifest /6 retains these /5 behaviors and adds explicit spatial snapshot queries.
Check the installed contract for newer versions rather than treating this list
as exhaustive. Spatial bounds queries do not imply a physics adapter.
With manifest /5, native cameras support translation, rotation, scale, inherited
shear/reflection and zoom; singular or GPU-unrepresentable bases are rejected.
Component flags are supported in /5 source scenes; disabled shapes/cameras do
not render and a disabled Transform2D supplies identity locally. The sprite,
physics, text, audio and UI recipes below apply only to a runtime that implements
them. Missing adapters require engine work; do not switch the project to legacy.

Use only Component schemas returned by `component.types`. Treat Transform2D positions as continuous scene units unless the project defines explicit snapping. Keep simulation independent from camera, viewport, and frame rate; gameplay input uses semantic actions rather than physical keys.

Create one primary `render:camera2d`; use the transforms supported by the
selected manifest and verify the same projection in Studio and Player when
camera behavior changes across runtimes.

## Recipes for runtimes with the corresponding adapters

Prefer
`render:sprite2d` for shipped visuals. Reference a ready manifest asset by
stable ID, then set world-unit `size`, normalized `pivot`, `tint`, `filter`,
`layer`, and optional pixel `atlasRegion`. Never embed a texture or native
renderer handle in Scene JSON.

For physical interaction, combine `physics:collider2d` with an optional
`physics:rigidbody2d`. Put authoritative responses in collision enter/stay/
exit hooks and verify object ID, Collider ID, phase, normal, contact point, and
Tick from the runtime trace. Do not manufacture collision events as inputs.

Prefer reusable Prefabs for repeated object graphs. Preview and validate the ChangeSet, then apply within existing task authorization and the effective tool approval policy. Validate object references and run a deterministic behavior test when gameplay changed.

Use `render:text2d` for world-space labels, scores, instructions, and game-over text. It accepts `text`, world-unit `fontSize`, `color`, and `align` (`left`, `center`, or `right`). Use `ui:text` with `core:ui-transform` when the project enables the UI capability and the label must be anchored to the viewport.

Use `ui:button` for semantic pointer actions and `ui:image` for anchored
images. Declare all keyboard and pointer bindings in `input/actions.json`.
Use `context.playAudio` with an asset-manifest ID and an audio bus from
`audio/buses.json`; pause/resume/stop an instance or change bus volume/mute
through the corresponding context methods. Validate the affected Studio behavior. For cross-runtime changes or requested standalone delivery, also verify the corresponding Player package and reachable resources.

Resolve selections through `scene.object.pick` and stable object IDs. Apply viewport-equivalent edits with `scene.transform.move`, `scene.transform.rotate`, and `scene.transform.scale`; never guess array indexes or rewrite the whole Scene for a gizmo-sized change.

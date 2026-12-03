---
name: author-ui
description: Build and verify a game's menus, HUD, overlays, and semantic buttons with the AI Game Kernel UI capability. Does not style Studio chrome.
---

# Author game UI

For a Game SDK project, use the installed
`../author-gameplay-feature/references/ui.md` contract for UI catalogs, button
events and host support, then verify the affected presentation and interaction.
If that reference is absent, inspect the installed native descriptors before
authoring; do not fall through to the legacy component workflow below. Native
host session patches do not by themselves provide persistent guest UI state.

The component workflow below applies to the legacy runtime.

Identify the selected runtime manifest first. Read `capabilities.list`,
`component.types` and its `runtimeSupport`, the target Scene, input actions and
existing UI state. Use `script.api` only when it describes that backend. The UI
components and APIs below apply only where the installed runtime supports them;
registration or enabling `ui` does not implement an unsupported native capability.
Report the missing capability rather than switching backends or inventing APIs.
Where supported, enable `ui` through an approved `capability.set` ChangeSet if
needed. This guide's presence does not mean the capability is enabled.

Use `core:ui-transform` with `ui:text`, `ui:image`, or `ui:button` for screen UI.
`render:text2d` is world text, not a screen-layout substitute. UI anchors are
normalized, with `(0,0)` at the top left and `(1,1)` at the bottom right. The
runtime projection uses a 1280 by 720 reference canvas; size and fontSize are
reference-canvas units. Do not assume CSS layout, automatic wrapping, responsive
reflow, or that a Transform size clips or measures text. Inspect actual runtime
frames at the target aspect ratios and viewport sizes.

Keep object and Component IDs stable when replacing presentation Components.
Preserve gameplay, collision and state Components. Declare new Systems and
semantic actions in the project protocols; set `ui:button.action` to a real
action understood by the game's input/Command path. When adding or changing actions, activation states or input handling, exercise
the affected path, including hidden/disabled rejection and supported keyboard
or pointer interaction; a matching action string alone is insufficient.

Keep UI state, score, health, volume and mute in Components. Bind labels to the
real state; when bindings or state updates change, verify transitions as well
as initial values. Scene transitions must
use the installed SDK's supported state transfer; module globals do not survive
all runtime request boundaries. When navigation or pause behavior changes, test
the affected return destinations, gameplay freeze and restart/menu transitions.

Use ready project resource IDs or paths for images. `atlasRegion` is a source
pixel rectangle `x,y,width,height`; retain its aspect ratio for icons. A button
icon is not a scalable blank panel. Judge transparency from alpha/compositing,
not RGB hidden under transparent pixels. Generated resources keep the project's
review, provenance, import and rollback workflow; changing layout is not by
itself a reason to bill for another generation.

Submit a coherent ChangeSet for the requested presentation and bindings. Reuse
relevant checks; add regression tests when they protect meaningful behavior.
Cosmetic edits do not require new test infrastructure. Apply within existing task
authorization and the effective tool approval policy. Then use
the selected backend's supported test, input, tick/state and frame-observation
controls. Use `test.run`, replay and `runtime.capture_frame` /
`runtime.observation.read` only where implemented for that backend.
Inspect affected frames for clipping, overlap, atlas proportions and contrast.
Check values, reachable controls and menu/overlay states affected by the change. Structured
UI bounds and diagnostics are evidence, not a substitute for viewing the frame:
no overflow warning does not prove readable text or correct button behavior.
Compare Studio with Player when changing their shared runtime behavior or delivering standalone UI; a local preview edit does not itself require packaging.

Follow this game's art direction, not the Studio shell theme. Record missing
engine capabilities or missing files as project gaps. Use semantic engine tools
for authoring; keyboard or pointer automation may verify actual interaction but
does not replace the authoring protocol. Preserve existing gameplay assertions.

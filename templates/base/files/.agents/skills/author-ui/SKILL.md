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

For an explicitly selected Project10 / catalog5 / document2 project, Studio's
UI document editor can preview the current draft without starting a game. It
uses the installed native layout and resource backend, and its button activations
never dispatch gameplay actions. Select a semantic node to edit text, anchors,
offsets, visibility or enabled state; preview the changed draft again, then use
the normal source save and undo workflow. External-file conflicts require an
explicit reload or resolution. This editor does not migrate older documents,
establish guest SDK access, or replace ordinary Player/Studio game validation.
AI-originated durable changes still require the project's ChangeSet review.

For document2, add ordinary panels, labels or buttons, copy a subtree, or delete
an unbound subtree in the node inspector. IDs remain stable; copied nodes do not
inherit gameplay bindings. Deleting a catalog-bound node requires an explicit
coordinated binding edit, not silent removal. Select/drag mode uses the native
preview's visible rectangles and commits one undoable offset change at release;
Escape cancels. Refresh native preview after edits. Virtual-list rows retain
native positioning and cannot be moved or structurally edited through this tool.
Turn off select/drag mode to test native button interaction without gameplay.

The document2 inspector edits shared `native-ui-styles/1` rules and each node's
style reference. Review the displayed reference count before editing a shared
rule; copy a rule for an independent variation. Referenced rules cannot be
deleted. Normal/focused/pressed/disabled color overrides, border width and text
padding remain source data; color controls show sRGB and store linear RGB while
preserving unedited channels. Apply creates one ordinary source undo unit, then
refresh the native draft preview before further edits. Save/reopen and compare
the affected states in ordinary Player/Studio; preview does not publish gameplay.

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

For explicit Project10 / catalog5 / document2 authoring, reusable components are
single-root `.ui-component.json` document2 source files. Extract ordinary node
subtrees with only their referenced skins. Studio uses native raw admission
before importing, with an explicit instance namespace and parent; node and skin
collisions are errors. Insertion is an independent source copy under existing
undo/save and ChangeSet rules, not a live runtime component link. Unstyled nodes
inherit the target theme; font contracts must match. Image dependencies must be
imported into the target resource catalog first. Do not transfer catalog action
or state bindings implicitly. Virtual-list extraction is not supported. Keep
4096-node, 128-skin and 4MiB source bounds; missing dependencies and stale source
hashes are failures. Removing an original component file does not remove its
already inserted instances. Library cataloging and automatic instance upgrades
are not implied by this source-level component workflow.

Document2 theme parameters edit the four linear RGBA palette fields of
`native-ui-theme/1`. Studio reads engine defaults from admitted native paint;
reset removes the optional source theme. Explicit node skins keep their own
colors. Color controls display sRGB; only edited channels convert back to linear,
while untouched source values retain precision. Theme edits use existing source
undo/save and stale-version rejection. Do not interpret theme editing as a new
runtime layout system or exact browser/native text pixel parity.

The document2 authoring canvas composites admitted layers in linear light over
the Studio preview background, using one bounded WebGL2 surface. It preserves
source alpha and native input/paint ordering; do not brighten alpha to compensate
for browser blending. Images retain straight RGB through decoding. This opaque
editing background is not a rendered game scene, and glyph rasterization still
differs from native Player. GPU unavailability or context loss is an explicit
preview failure; source editing and a fresh preview remain available.

Text labels and buttons expose existing multiline source text, size8–96 and
left/center/right alignment in the document2 inspector. Explicit newlines remain
source content; do not call them automatic wrapping. Typography edits share the
same undo/save and version boundary. Panel/image nodes do not accept text, and
aggregate source UTF-8 text remains bounded at65536 bytes. Where the installed
native build admits `native-ui-text-flow/1`, the inspector also exposes automatic
word/grapheme wrapping, clipping/ellipsis and a maximum of1–256 lines. The source
selection lives in `text_style.flow`; absence preserves explicit-newline behavior.
Both Studio and Player consume native-derived lines without rewriting source
text. Text width/height after padding constrains flow; parent clipping does not
reflow. Older native builds reject the new field. Verify installed admission and
both ordinary hosts before selecting it. This is not content-driven height,
full Unicode line breaking, complex-script shaping or bidirectional layout.

For installed native builds admitting `native-ui-container/1`, ordinary panels
can own row/column layout, gap, content padding and cross-axis alignment. Each
direct child selects `native-ui-layout-item/1` with a baseline width/height and
grow weight; its anchors and offsets are zero. Native layout alone allocates
rectangles and clipping. Studio captures admitted full bounds when converting
free positioning, uses existing source undo/save, and disables managed dragging.
Hidden children retain space. Insufficient space clips instead of shrinking the
baseline or inventing negative sizes. Font/skin padding remains separate.
Verify source admission and both ordinary hosts before selection; old builds
reject unsupported fields. This is not CSS flex/grid or content-derived size.
Containers do not coexist with fixed_list on one node or inside list rows.
Exporting a managed component root uses its declared baseline size; inserting
a component into a container requires an explicitly fixed-size root.

When the installed build admits column dependencies for `native-ui-content-height/1`,
a text leaf may select `layout_item.content_height:{version:"native-ui-content-height/1"}`.
Explicit text flow is required. Rows allow start/center/end (not height stretch);
columns allow all cross alignments. Width is allocated first; native line metrics
plus text padding set the minimum height before column grow distributes surplus.
A text change with unchanged natural height does not lay out siblings. Changed
height invalidates the owning column and only its dependent geometry, clipping,
list range and focus; the same bounded transaction restores all on rejection.
Containers themselves still have explicit sizes, not child-derived height.
Export the containing container rather than discard parent sizing dependencies.
Verify the installed native build: the initial row-only build rejects columns.
Existing budgets, fixed-size source, undo/save and failure handling remain.

Installed viewport adaptation may explicitly select container
`responsive:{version:"native-ui-responsive/1",rules:[{min_width:960,direction:"row",gap:12,padding:[8,8,8,8],align:"start"}]}`.
Rules are1–8 full settings, ordered by strictly increasing logical viewport width
in (0,1000000]. Below the first threshold use the base; at/above thresholds use
the last matching rule. Every branch is validated, including unselected ones;
row/stretch cannot coexist with content-height children. Only layout settings
change, never semantic IDs, actions, topology or visibility. Native preparation
owns selection on source/viewport change and text updates reuse that selection.
Studio edits base/rules in the same undo/save transaction; components keep rules.
Old builds reject explicit responsive selection. This is not CSS/media-query
execution, per-Tick reflow, automatic wrapping or device/DPI qualification.

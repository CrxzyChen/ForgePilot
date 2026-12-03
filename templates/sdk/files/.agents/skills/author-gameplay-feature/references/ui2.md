# Selected Project10 game UI

Read `scripts/runtime.json`, `scripts/game-sdk.d.ts`, `runtime.sdk.describe`
and the affected host's installed contract. These notes target the `game-runtime`
backend with Game SDK2, Project10, UI catalog5/document2 and Player15/16. Keep
project-local instructions. Earlier manifests retain their own UI selections;
changing a version label is not a migration or an engine installation.

Project10 selects `rendering: {version: "native-scene-render/1"}` and at least
one of UI catalog5 or audio2. UI-only projects may omit audio. Select
`ui: {version: "native-ui-catalog/5", source: "ui/catalog.json"}` in the
manifest. For a combined game, read [audio2.md](audio2.md) separately.
The rendering selection also requires the scene's enabled primary 2D camera;
an empty dimensional template has no camera object. Author it using the installed
`render:camera2d` descriptor and the game's intended transforms before compiling.

The following catalog and document are complete source examples. Declare
`ui:activate` as a number input in the manifest and provide its keyboard binding
through the ordinary `input/actions.json` contract. The example has no dynamic
state bindings; its empty array is required. Author actual semantic IDs and
project-relative paths for the game.

```json
{
  "version": "native-ui-catalog/5",
  "entry": "ui:main",
  "documents": [{
    "id": "ui:main",
    "source": "ui/menu.ui.json",
    "bindings": [{"node": "start", "action": "ui:activate"}],
    "stateBindings": []
  }]
}
```

```json
{
  "version": "native-ui-document/2",
  "font": {
    "face": "font:noto-sans-sc",
    "missingFace": "reject",
    "missingGlyph": "reject"
  },
  "nodes": [
    {
      "id": "menu", "parent": null, "kind": "panel", "text": "",
      "anchors_min": [0, 0], "anchors_max": [1, 1], "offsets": [0, 0, 0, 0],
      "visible": true, "enabled": true, "clip_children": true,
      "text_style": null, "image": null, "fixed_list": null
    },
    {
      "id": "start", "parent": "menu", "kind": "button", "text": "开始",
      "anchors_min": [0, 0], "anchors_max": [0, 0], "offsets": [16, 16, 216, 48],
      "visible": true, "enabled": true, "clip_children": true,
      "text_style": {"size": 16, "align": "left"},
      "image": null, "fixed_list": null
    }
  ]
}
```

Document2 uses exact fields, including explicit nulls. Panel/image text is empty;
buttons and labels declare `text_style` with size 8–96 and alignment
`left`, `center` or `right`. Preserve authored parent and paint order. A fixed
list is a panel with `fixed_list: {row_height: positiveNumber}`; its direct rows
use `anchors_min: [0,0]`, `anchors_max: [1,0]` and zero offsets. The authored
row order and list row height determine their vertical placement.
The engine selects visible rows, clips hit testing
and owns scroll state. Nested fixed lists and malformed offscreen geometry
reject. Do not create a separate list item for every viewport pixel or rebuild
the entire document on each Tick.

For dynamic text/visibility/enabled state, declare the existing catalog
`stateBindings: [{node,key:{object,component},maxTextBytes}]` with actual
`ui:state` components and writer permissions, then use ordinary Game SDK
`writeField`/`writeBatch`. Follow [ui.md](ui.md) for state data and UTF-8
reservations; Project10/catalog5 is the selection here. The compiler installs
the schema. Every authored `ui:state` component must have a declared state binding;
a static document with no state bindings needs no `ui:state` components.
Static layout, images, font selection and binding IDs remain source;
the guest SDK does not expose renderer handles or arbitrary layout mutations.
Handle bound activations using `context.inputEvents()` and preserve their Tick
order. Runtime patch tools cannot override bound component state.

The engine owns the pinned font and decoder paths. `missingFace` explicitly
selects rejection or `bundled-default`; fallback reports `UI_FONT_FALLBACK`.
`missingGlyph` selects rejection or replacement. Verify the installed pinned font
coverage: the current AIGameSansSC weight400 asset includes U+FFFD, while earlier
builds may not. Unavailable replacement still fails with
`NATIVE_UI_REPLACEMENT_UNAVAILABLE`; it never silently draws an OS font. The
example chooses rejection. Missing text under rejection fails before native
source writes.

Image nodes declare `image: {resource: semanticImageId, fit: "contain" | "stretch"}`
and null `text_style`/`fixed_list`. Declare PNG/JPEG resources through the selected
resource catalog with inspected content hashes. Each physical alias is checked;
decoding and residency are content-owned. Current cold limits are 8192 per axis,
25 MiB encoded, 64 MiB decoded per image and 256 MiB unique decoded aggregate.
Do not put executable, font file or GPU identities in game source.

Compile through the ordinary project loader and independent Player admission.
Standalone export uses UI bundle3/registry4 with Player15 for one scene and
Player16 for independently admitted scene catalogs. Every child source is
validated, including inactive documents and scenes. Source/resource changes
require an admitted reopen; preserve exact resource identities and reject stale
tokens. Scene replacement/restore clears old focus, capture and UI owners.

Verify actual Studio and Player windows for the changed interaction: button
activation, focus, clipping, held-key release, resize, scrolling and scene exit.
Read the installed build-and-test skill's window-input and standalone-delivery
references for the affected host. Compiler admission and deterministic SDK
state alone do not certify DPI, physical input, memory, GPU or audible output.

### Document palette

Current native UI2 admits an optional `theme` object owned by the UI document:
`{"version":"native-ui-theme/1","panel":[0.04,0.05,0.04,0.94],"button":[0.08,0.10,0.06,1],"focused":[0.2,0.3,0.14,1],"text":[0.92,0.87,0.70,1]}`.
All four colors are linear RGBA, finite and within [0,1]. Missing/null theme
preserves the previous palette. Unknown fields and versions fail admission.
This is source configuration, not a new guest action or transient patch field;
reopen the admitted source to change it. Older native builds reject the new field.
Keep IDs, input/state bindings, clipping and focus behavior independent of colors.

### Native shared paint styles

Where the installed native build admits `native-ui-styles/1`, document2 may
select `styles: {version: "native-ui-styles/1", rules: {"ui:primary": rule}}`.
Nodes reference a declared rule with `style: "ui:primary"`. Older builds reject
these fields; verify ordinary project admission and Player before selecting them.
This does not select an HTML/CSS renderer or change Game SDK2.

A rule contains `normal: {background: RGBA, text: RGBA, border: RGBA}`,
`border_width` from0to8 logical pixels, and `padding: [top,right,bottom,left]`
from0to64. Optional `focused`, `pressed`, `disabled` each contain the same complete
color group; priority is disabled, pressed, focused, normal, with missing states
falling back to normal. Colors are finite linear RGBA in[0,1]; at most128 named
rules, existing source/node/paint budgets remain. Unknown versions, fields and
references reject. Styles are immutable source, not writable component state.

Padding in this version insets and clips text only; it does not change child
layout or the control's outer hit bounds. Borders follow authored edges and
ancestor clipping. Focus/capture still follow the actually presented version;
color changes reuse geometry and glyphs. This contract does not yet provide
hover, rounded corners, shadow, nine-slice, flex/grid, transitions or a visual
runtime layout features. Studio's source authoring tools do not establish those
runtime capabilities. Do not simulate them with per-Tick source rewrites.

### Optional native text flow

For an installed build supporting `native-ui-text-flow/1`, label/button nodes
may select `text_style: {size:24, align:"left", flow:{version:"native-ui-text-flow/1",
wrap:"word", overflow:"ellipsis", max_lines:3}}`. Wrap is `none`, `word` or
`grapheme`; overflow is `clip` or `ellipsis`; max_lines is an integer1–256.
Missing flow preserves old explicit-newline semantics. Null, unknown fields,
unsupported versions and non-text node selection reject. Older builds must
reject this source rather than ignore the selection. Verify ordinary project
compiler, native UI host and independent Player support; editor registration
alone does not select the feature or alter Game SDK2.

The shared native font metrics own derived `native-ui-text-layout/1` lines. Source
text stays authoritative for bindings, editing and accessibility; derived display
text is not a source field or guest-write target. Width/height after skin padding,
font size, missing-glyph policy and flow determine reflow. Parent clipping, pure
translation, focus and color changes reuse the paragraph. Word mode prefers word
boundaries and forces long words at extended grapheme boundaries. Explicit CR/LF
normalize only for display. Height and max_lines bound visible whole lines;
ellipsis handles omitted content and becomes empty if even the marker cannot fit.
Source remains65536 UTF-8 bytes aggregate; derived text is separately limited to
196608 bytes aggregate. Failure and stale-version rejection remain atomic.
This is not full UAX14, complex-script shaping, bidi or automatic content height.

Installed native container capability: panel `layout` may select
`{version:"native-ui-container/1",direction:"row",gap:8,padding:[8,8,8,8],align:"stretch"}`.
Direction is row/column; alignment start/center/end/stretch. Gap/padding are
0–4096 logical pixels. clip_children must be true. Every direct child selects
`layout_item:{version:"native-ui-layout-item/1",size:[160,40],grow:1}` and has zero
anchors/offsets. Baseline sizes are0–1000000, grow0–100. Positive remaining
main-axis space is allocated by weight; insufficient space clips without
shrinking. Hidden/disabled children keep slots. Nested containers resolve in
source topology; fixed_list cannot also be a container or contain one. A list
itself can be allocated by a parent container. Existing bounds/clipped records
remain native-owned, shared for input and drawing; source hash/version and
geometry capacity failures preserve previous state. Old binaries reject the
selection. This adds no guest layout mutation or alternate SDK; source/viewport
invalidation owns work, not each Tick. Content height and automatic wrapping of
container children into extra rows are not supported by this version.

Optional installed `layout_item.content_height:{version:"native-ui-content-height/1"}`
uses shared text-flow line metrics, including text padding, above size[1] minimum.
A label/button leaf with explicit flow is required. Rows exclude height stretch;
columns permit all cross alignments. Width precedes line preparation, then column
grow uses content minima. Old row-only builds reject column content dependencies.
Natural-height changes invalidate the owning column and only dependent geometry,
clipping, list ranges and navigation. Same-height text changes skip sibling layout.
All source, caches, offsets and visible input state commit or roll back together.
Content-sized parent containers, intrinsic width and children remain unsupported;
null/unknown versions reject. Component extraction retains the containing layout.
No SDK geometry handles or guest-authored derived bounds are exposed.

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

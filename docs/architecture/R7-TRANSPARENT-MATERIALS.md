# R7 transparent materials — active implementation, not delivery

R7 requires OPAQUE, MASK and BLEND, including texture alpha, double-sided
materials and demonstrated sorting limits. Merely accepting an alphaMode field
does not fulfill that requirement. Public recipe and strict import now support
BLEND. UI and same-machine package checks are now recorded below; broader spatial
cases and final character delivery remain pending. Project Skills now explain
mode selection, shared commands, publication and the known transparency limits.

## Native foundation

The bounded GLB decoder retains BLEND and factor alpha independently of MASK.
Derived GPU material parts carry a private blend flag and local bounds center.
The renderer expands imported objects into primitive draws, renders opaque depth
first, then stably sorts transparent parts back-to-front by projected center depth.
BLEND uses straight source alpha, linear-color blending, depth testing but no
depth writes. Mirrored and double-sided pipeline variants exist. Two-dimensional
items remain after the transparent 3D pass when transparency is present; legacy
draw ordering is unchanged when no transparent part exists.

Do not cast opaque shadows from BLEND surfaces: transmissive/colored shadows are
not implemented. BLEND plus inverted-hull outline currently produces an explicit
decoder error rather than silently losing the requested outline. This limitation
must remain visible in future authoring/import diagnostics.

`check-p43-blend-native.ts` creates only synthetic GLBs, temporarily assigning
standard BLEND to opaque exported fixtures. It is deliberately native-only, not
evidence of public recipe authoring. Six real GPU captures in
`artifacts/p43-blend-native-jUakYX` verify linear over-compositing, reversed node
order, swapped spatial depths, zero factor alpha, texture alpha × factor alpha,
and an opaque front layer occluding all transparent layers. Center RGB agrees
with analytic linear-to-sRGB values within two levels. The texture-alpha image
was inspected. Twelve GLB decoder tests and the native build pass; TypeScript and
affected lint pass. These results do not establish character quality.

## WebGL consumer integration

Both ModelPreviewRenderer and Scene now use `LinearCompositeTarget` when a
transparent part exists: SRGB8_ALPHA8 attachments perform linear blending, with
a shared multisample color/depth target (up to four device-supported samples),
resolve and final display pass. No floating-point extension is required. The
display pass handles transparent-canvas premultiplication; opaque materials
force alpha one, while BLEND multiplies factor and texture alpha. Targets resize,
reuse and release their GPU objects, enforce a 512 MiB allocation budget and
report incomplete framebuffer errors. Existing nontransparent scenes retain the
direct render path. No Studio chrome CSS, token or layout was changed.

Scene expands all imported model parts before sorting, so multiple objects do
not each render their transparent parts prematurely. Centers use model and camera
transforms; model preview also applies transient part transforms before sorting.
Both consumers exclude BLEND from opaque shadow casting and reject BLEND+outline.
These derived consumer paths do not alone establish a complete user-facing
authoring feature; source/import evidence is recorded below.

`p43-blend-native-a8f7nj` passes six synthetic three-consumer cases (12 native /
WebGL center-pixel comparisons). Model and Scene targets are resized before the
final frame; repeated draws report no WebGL errors. A transparent edge in the
model PNG retains straight red with alpha 64, verifying premultiplied canvas
presentation rather than only opaque-center colors. Model/Scene captures were
inspected in the preceding equivalent `Ze5jTs` run. Different clear backgrounds
are intentional and are not compared as equal material pixels.

The shared shader regression `p43-occlusion-native-PnbTqE` covers 20 existing
diffuse/Toon/PBR/emission/AO cases and 40 covered-region comparisons; worst mean
RGB difference is 0.33334/255. Typecheck, affected lint, native and Electron builds,
and the Studio UI token contract pass. No R6 or unrelated full regression ran.

## Required next consumer work

Native UI update: shared MaterialEditor offers BLEND with explicit sorting/shadow/
outline limitations. ImportedModelAlphaEditor uses the same revision-checked
`material.alpha` transaction as MCP; imported base color exposes A for MASK/BLEND
and disables it in OPAQUE. Existing Studio form primitives are reused without CSS
or token changes. `check-p43-occlusion-ui.ts --blend` uses isolated copies of the
AO fixtures: `p36-model-document-ui-mDuK1i` (shared) and `rMTB9x` (import) pass
preview-without-write, zero alpha, zero MASK cutoff, invalid cutoff, mode changes,
and 960×640 at 100%/150% computed styles. Import UI also restores exact descriptor
bytes through rollback. Both 150% screenshots were inspected; scoped rubric is
8/10 (1/2/2/2/1). The existing cramped center at minimum size is not claimed fixed.

`check-p44-shadow-package.ts --blend` applies shared BLEND alpha 0.25, publishes,
builds and runs the actual game, then edits alpha to one and republishes. The
extracted ZIP capture exactly matches the release-directory capture; 112892 pixels
change significantly between alpha settings (`p44-shadow-package-pnyBSP`). This
is same-machine evidence, not independent-machine portability or a character.
TypeScript, affected lint, Electron build and Studio UI contract pass.

Source/import update: Recipe 1.1 and shared material schemas accept BLEND, while
legacy recipes, BLEND+alphaCutoff and BLEND+positive outline width are rejected
by both JSON Schema and source parsers (`check-p43-blend-source.ts`). Shared
resolution preserves zero alpha without mutating the embedded source. Export
retains explicit BLEND; strict import, derived geometry and re-export retain mode,
texture and factor alpha. `p43-blend-native-2MqPWp` now creates actual BLEND source
and uses that material data directly in all three consumers, not private material
overrides or rewritten GLB material fields. Only node order is reversed in the
order-independence case. All six cases and strict round-trips pass.

`material.alpha {id,value:{alphaMode,alphaCutoff?}}` is available through the
shared imported overlay command and advertised MCP description. MASK cutoff is
bounded [0,1]; mode changes preserve factor alpha, OPAQUE ignores it, and switching
away from MASK removes its cutoff. `material.color` accepts alpha for BLEND.
`p43-occlusion-import-ExBfAY` verifies bundled MCP preview without writes, approved
application, zero-alpha retention through compatible reimport and built Worker,
GLB export, exact rollback and unchanged original GLB bytes, together with AO.
Affected source/material parser checks, TypeScript, lint and Electron build pass.
Older R6 acceptance statuses are unchanged; only affected current parser tests
were updated for the newly supported mode.

The extended nine-case run `p43-blend-native-eErnMK` adds mirrored GLB import,
closed double-sided source meshes and their combination, with 18 native/editor/
Scene center comparisons. Closed double-sided geometry correctly accumulates
both surfaces (effective 0.75 alpha for two 0.5 surfaces), not single-surface
opacity. The Scene fixture initially omitted materialSettings and was corrected
to carry the actual double-sided flags; this was not an engine defect. Recipe
negative scale remains unsupported: mirrored cases modify external GLB node
transforms before strict import and use reconstructed geometry in WebGL. These
tests do not prove scene-instance negative scale or arbitrary camera sorting.

Back-view coverage in `p43-blend-native-ilp58s` extends this to twelve cases and
24 native/editor/Scene comparisons. It uses the public `back` observation camera
and matching WebGL yaw: opaque foreground occludes transparent parts; moving the
opaque layer behind them exposes the reversed red/blue ordering; double-sided
closed surfaces retain the expected two-surface accumulation from the back.
Center RGB agrees with analytic linear compositing, and the back double-sided
Scene frame was inspected. This verifies front/back static observations, not a
continuous camera orbit, intersecting layers or multiple resource instances.
Typecheck and affected lint pass; no unrelated full regression was repeated.

`check-p43-blend-instances.ts` now creates three independent exported GLBs and
three scene drawables, rather than parts of one object. Evidence
`p43-blend-instances-mIc0Ru` passes seven native/Scene comparisons: front,
reversed drawable order, back opaque occlusion, moved opaque backing with reversed
transparent depth order, reversed drawables again, scene-instance negative X
scale, and restored front view. All Scene frames share one live WebGL renderer
and resource cache, so camera/object changes must be reflected without reopening
the scene. Native and Scene center RGB match exactly and agree with analytic
linear compositing within three levels. The mirrored back frame was inspected.
Scene resource payloads are assembled from actual built geometry for this focused
test; this is not resource Worker, publication, mouse-orbit or package evidence.
Typecheck and affected lint pass. Existing publication evidence is reused, not
misrepresented as this multiple-resource sequence.

Both project modeling Skills now describe BLEND/MASK selection, alpha-zero,
outline/shadow/sorting limits, revision-checked edits and separate publication.
Skill validation passes. `p38-project-knowledge-8Dz2dz` verifies initialization
from source and relocated templates, including byte-exact skill bodies; this is
not evidence of a real Copilot modeling turn. Typecheck and affected lint pass.

1. Extend covered-region evidence to multiple resource instances, camera changes,
   selection overlays and failure/recovery. Centered synthetic comparisons alone
   do not establish those requirements.
2. Preserve the linear-compositing invariant as additional lighting/material
   features are connected. Do not blend encoded sRGB values as a shortcut.
3. Verify broader Inspector failure/recovery scenarios
   around the source/import commands; basic real UI preview/apply/undo is above.
4. Extend resource Worker, editor/Scene/native and package evidence to the remaining
   spatial cases and actual character. Basic publication/extracted package is above.
   Update owner evidence without closing unrelated R7 items.

Primitive-center sorting is not order-independent transparency. Intersecting,
coplanar, nested or self-overlapping transparent surfaces may sort incorrectly;
closed double-sided meshes can accumulate both surfaces. Do not describe this as
physically correct glass/refraction. Thin separated garment layers are the intended
initial use. Visual observations must expose those limits rather than hiding them
with camera placement. More advanced sorting/transmission is separate work.

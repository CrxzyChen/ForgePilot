---
name: refine-static-assets
description: Refine props, buildings and environment assets from visual references using camera-matched overlays and editable surface controls in ForgePilot. Excludes character anatomy, head modeling and character reconstruction recipes.
---

# Reference-driven static assets

Use this for visual decisions, not as a substitute for the installed engine schema.
Read the adjacent `author-static-model` skill for recipe operations or
`edit-imported-model` for imported assets. Discover actual capabilities before
choosing an operation; an unavailable modeling or image tool is a capability gap,
not permission to invent a command or silently substitute a different product.

## Establish shape before detail

Treat the original design and the project's art direction as authority. Record
units, axes, overall dimensions, silhouette and attachment landmarks. Separate
parts that need independent editing or materials; do not split a continuous
surface merely to simplify a script. Keep editable source and stable semantic IDs.

Choose a small set of controls that corresponds to the visible form: connected
control meshes for surfaces, ordered cross-sections for varying profiles, sweep
or loft only when the installed engine supports it. More primitives, subdivision
or polygon count do not by themselves improve the intended shape. Check shared
boundaries and tangent continuity when joining surfaces; a watertight union can
still have a visibly poor junction.

## Obtain useful references proactively

When a missing side, underside, joint or local profile prevents a decision,
request that specific view through the project's configured generation tools,
within the user's upload and spending authorization. Do not wait for a reminder
or demand an arbitrary six-view sheet. Ask for consistent object, proportions,
part count, orientation, scale and neutral presentation. Separate independently
modeled parts only after planning how they attach to the whole.

Inspect generated references before use: count parts, check orientation and
asymmetry, silhouette, attachment locations and consistency with the original.
View labels are not proof of orientation. Reject contradictory views; regenerate
with a corrected brief only when it addresses the discrepancy and remains within
the authorized budget. If the same contradiction persists without useful new
evidence, revisit the reference or camera hypothesis before another paid attempt.
Do not deform the model to fit mutually inconsistent images. Unknown surfaces
remain design hypotheses, not recovered geometry.

## Compare the same thing

Render the actual saved model revision. Match the reference camera, projection,
framing and common scale as closely as evidence permits. Keep those settings
fixed across revisions and retain an unaligned image. For registration use
documented translation and uniform scale; do not independently stretch axes,
warp contours or mirror away a design difference to improve an overlay.

Overlay reference and render with visible opacity or contour distinction, then
inspect several complementary views together. Include local closeups when a
joint or profile is unresolved, and return to whole-object views afterward.
Distinguish camera or reference uncertainty from geometry errors before editing.
No guessed numeric similarity score or automated pass replaces visual review.

State a concrete discrepancy and a shape hypothesis before each useful iteration:
which silhouette, dimension, attachment or curvature should change, and which
other views must remain stable. Correct overall length, width and placement
before small details. Judge improvements across views, not a single flattering
angle. Save comparison images with source revision and observation settings.

## Revise controls, not just symptoms

Use neutral clay and consistent lighting to separate shape from texture and
shading. Normals and smooth shading cannot repair a wrong silhouette. If needed,
compare alternate lighting as a diagnostic, not as the acceptance image.

Abrupt profile changes, mismatched section correspondence and overlapping local
displacements can create ridges or dents. Inspect the cage and junction instead
of repeatedly smoothing the highlight. If repeated edits move the same defect
between views, reconsider topology, control placement or the reference/camera
hypothesis. Prefer a coordinated surface edit over accumulating corrective bumps.

Preview and validate changes against the current source hash, then apply through
the shared ChangeSet policy. Keep a last useful version; retain or reject each
candidate based on observations, with exact rollback when needed. Stop when the
requested quality is met, the user cancels, or further work requires a missing
capability or new authorization. A rising iteration count is not progress.

## Validate an asset, not merely an export

Check geometry diagnostics appropriate to the intended surface, UV distortion,
normals, unintended intersections, material channels and dependencies. Preserve
intended open surfaces; manifold geometry is not a universal requirement.
For local edits, inspect the affected source revision and preview. When delivering
a game resource, reopen and rebuild from source, publish and bind it through the
engine workflow, and inspect the actual scene/Player consumers in scope.

Record separately: executable checks, visual findings, unresolved defects and
user acceptance. Reuse valid unaffected evidence rather than running every test
for every local edit. An export, passing check or generated reference sheet does
not prove likeness or final quality. Keep private references private and verify
source rights before distributing resources.

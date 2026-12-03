# R7 path/profile sweep

P42-04 engineering acceptance is recorded in
`../testing/P42-CURVES-ACCEPTANCE.md`. Round 07 and P42-05 remain open.
Historical checkpoints below retain their original verification boundaries.

## Source-control discovery/query checkpoint

`model.describe.geometry` now includes `sweep`; its omission previously hid an
implemented capability from Copilot. MCP `model.query` selection supports
`path-node` and `profile-point` on sweep, and `loft-section` on loft, in addition
to existing control-mesh selections. Results contain a detached source element,
ordered source neighbor IDs, coordinate-space semantics, relevant parameters
and the current source hash. Profile neighbors wrap; open paths/section sequences
have null end neighbors. Generated stations, picking edges and array indices
are not accepted as controls. A full query remains necessary before replacing
the entire geometry through the existing preview/ChangeSet transaction.

`node scripts/check-p42-curve-query.ts --mcp --bundled` passes with evidence
`artifacts/p42-curve-query-W6MZwD`: actual source and bundled stdio transports,
capability discovery, semantic identity, detached results, end/wrap neighbors,
invalid-kind/ID/extra-field rejection and unchanged source bytes. It is an
engine API check, not a real Copilot production turn or final P42 acceptance.

Existing control-mesh query/build/transaction regression passes, as do affected
oxlint, TypeScript, Electron build and the updated Skill's validation and
knowledge-distribution checks (`artifacts/p38-project-knowledge-mMmYij`). The
required full `npm run check` again passes formatting/lint/types and P14, then
stops at P15 shell with the sandbox GPU exit -1073741515. No fresh desktop
escalation or workaround was attempted after the prior approval-service
usage-limit rejection. Downstream gates are not claimed as newly executed.

## Authoritative source

### Shared path selection: desktop verification recovered

After the user's explicit retry request, the normal desktop approval succeeded.
`node scripts/check-p42-model-ui.ts --sweep` exited 0 with real-client evidence
`artifacts/p36-model-document-ui-JcF8RJ`. Inspector-to-viewport selection,
viewport-to-Inspector selection, retention after source undo, pointer drag,
keyboard movement, Escape cancellation, exact undo, save/reopen, profile/UV
controls and 100%/150% layout assertions all passed. The path-control screenshot
was inspected and shows the selected middle path point in the existing shell.
This resolves the pending sweep-interaction verification below; the failure
record is retained as history. No full regression or P42 acceptance closure is
claimed from this targeted retry. The R7 Goal is active again.

Workbench now owns sweep path selection per model document using a separate
`{partId,nodeId}` identity, rather than treating path nodes as control-mesh
vertices. Inspector and viewport receive the same selection and callback.
Selecting a node does not mutate geometry. Source edits and undo retain the
selected source ID; if it no longer exists, Inspector displays an unavailable
option rather than silently changing the edit target. Other parts/documents
do not inherit that identity. No style tokens or layout constants changed.

Before this successful retry, the sweep Electron verifier asserted both directions of synchronization,
unchanged disk on selection and retained selection after edit/undo. TypeScript,
affected oxlint, Studio UI contract and Electron build pass. The relevant
`node scripts/check-p42-model-ui.ts --sweep` invocation failed during sandbox
GPU initialization (-1073741515), before these new assertions. Therefore this
interaction change was implemented but **not yet verified in the real client**;
older path-control screenshots do not prove the new synchronization. Do not
close P42-04/P42-05 or publish updated claims from this pending change.

### Source geometry

Recipe 1.1 `sweep` keeps ordered semantic path-node IDs with local XYZ position,
positive XY scale and roll in radians, plus an independently editable closed 2D
profile with semantic IDs. `up` defines the first section's U direction after
projection onto the path-normal plane. Nodes are not runtime vertices.

The path uses linear or Catmull–Rom interpolation; taper and unwrapped roll
interpolate linearly between source nodes. Discrete minimal rotations transport
the frame along sampled tangents. Derived sections feed the existing loft mesh,
UV and thickness builder and are disposable, never written back as authoring data.
Moving a path node therefore does not destroy the original profile or taper.

Current bounded contract: 2–128 path nodes, 3–64 counterclockwise profile points,
1–16 samples per path interval and at most 128 total sampled stations. This keeps
the derived-section path within the existing bounded builder. It is a documented
capacity limit, not adaptive tessellation. Closed paths are not yet supported.

Reject nonfinite input, duplicate identities, adjacent coincident nodes, zero or
negative taper, degenerate/reversing tangents, initial up parallel to path,
self-intersecting/touching profile edges and invalid winding. The path and all
derived operations are deterministic and cancellation-aware. Curvature can still
make a large profile or thickness self-intersect; no collision-free guarantee.

## Shared workflow

`model.describe` obtains the recipe schema. Query the source hash, edit semantic
source nodes/profile points, and use the existing `part.update` operation with a
complete geometry patch via `model.preview` and the normal ChangeSet path. Keep
all unaffected IDs and fields. No screen coordinates or generated station IDs are
accepted as path controls. Native Inspector edits use the same operation/reducer,
draft validation and save/undo history.

Inspector currently exposes path selection, XYZ, scale, roll, midpoint insertion,
node removal, profile-point XY, initial direction, interpolation, sampling, caps
and optional thickness. Insertion changes interpolated shape, not spline knot
insertion. Profile topology and UV mapping are source-editable; native topology/UV
controls and direct viewport path handles still need completion.

## Verification boundary

`scripts/check-p42-sweep.ts` covers deterministic topology, taper/roll, UV,
thickness, invalid inputs, cancellation, version rejection, recipe roundtrip,
shared reducer, artifact build and GLB output. This is developer test evidence,
not real Copilot production or final visual quality.

`scripts/check-p42-model-ui.ts --sweep` exercises real Inspector validation,
draft/save separation, shared-operation byte parity, reopen, exact undo and
100%/150% control styling. Results must be inspected before claiming UI acceptance.
MCP bundled invocation, native Player observations, publication/game binding and
all remaining P42 requirements must be covered before closing the phase.

The first UI test reached the reopen/style steps, then found that closing a model
tab discards its local undo stack. The test now checks undo/redo while the document
is open and separately checks persisted data after reopening; it does not claim
undo-history persistence across tab closure. Durable ChangeSet rollback remains a
separate workflow. Preserve this limitation in the P42-05 interaction review.

## Verified checkpoint — 2026-09-11

Core/source tests, TypeScript, affected lint and Electron build pass. Real sweep
UI evidence `artifacts/p36-model-document-ui-xe2SOj` passes invalid-input rejection,
preview without writes, shared reducer byte parity, undo/redo, saved-data reopen
and 100%/150% controls. Both screenshots inspected: the curved tapered test tube
is visible, with dark compact controls and no field overflow. High-zoom center
space remains cramped, as in the existing shell; no complete ergonomics claim.
The visual language reuses the existing control-mesh form grammar unchanged.

P15 real UI regression passes (`artifacts/p32-plan-status-ui-TVtoL3`), as does
the Studio UI contract. `npm run check` still stops at formatting (275 files at
the invocation; the two new files were then formatted, leaving pre-existing
format debt). Later chained gates were not executed by that command.

Next: actual source/bundled MCP and native Player observation with ChangeSet
rollback and publication; native profile topology/UV controls and viewport path
editing. Do not mark P42-04 complete at this checkpoint. No live user project,
character loop, Copilot production acceptance or public release was changed.

## MCP, observation and package slice — 2026-09-11

`node scripts/check-p42-sweep-integration.ts` passes with evidence at
`artifacts/p42-sweep-integration-QD17e0/result.json`. Actual source and bundled MCP
previews equal the shared reducer bytes and do not save; stale hashes reject.
Changes require isolated test-controller approval. Native before/after images
show the path edit and preserve readable topology, with visible low-sample facets.

Publication produces a ready GLB resource with matching SHA-256; actual MCP
queries match the resource service. Scene creation/binding and a release build
exercise the real resource dependency path. The copied Player verifies the mesh
and captures its GPU frame. An explicit camera and >2,000 visible-pixel assertion
replace the first inadequate, tiny default-camera capture. Final package image
inspected; this is a swept test pipe, not a finished art asset.

Binding, scene setup, resource publication and source modification roll back
exactly, restoring the scene/manifest/source and removing the published artifact.
The retained release ZIP is hashed in the result/build report. This is same-host
package verification, not fresh ZIP extraction or an independent machine test.
No real Copilot-authored production is claimed.

TypeScript and affected lint pass. Required `npm run check` again passes initial
contracts and stops at the unchanged 273-file formatting debt; downstream gates
are not claimed. This adds evidence without closing the remaining native profile,
UV and direct-manipulation gaps in P42-04/P42-05.

## Native profile/UV and Copilot guidance — 2026-09-11

Inspector now supports closed-profile edge-midpoint insertion and point removal
with stable IDs, plus optional parameter UV mapping, explicit seam selection,
scale and offset. Removing the current seam is disabled until the user selects
another seam or disables mapping. Duplicate IDs and topology limits are guarded;
the shared validator remains authoritative. The whole candidate is still a
previewed `part.update`, not an editor-only side channel.

Actual Electron evidence `artifacts/p36-model-document-ui-VD8VDp` verifies
insertion/removal, seam protection, byte parity with the AI reducer, readonly
preview, exact undo and persisted UV/topology after closing/reopening. Form
screenshots were inspected at 100% and 150%. The 150% stress case reduces the CSS
viewport below the normal minimum: it revealed a real vertical overflow caused
by the fixed 280px center minimum plus saved 190px console height. The bottom
dock now clamps to available height without overwriting its saved preference.
Scrolling Inspector no longer scrolls the titlebar out of view; an executable
assertion and ancestor geometry records cover the regression. Narrow/zoomed
center toolbar and gizmo remain cramped; do not claim P42-05 ergonomics complete.
The change reuses existing Midnight Workshop form classes and tokens.

The source template `author-static-model` now teaches sweep-vs-loft selection,
stable source IDs, frame/taper/roll semantics, preview/apply/observe/publication,
and actual limits. Its JSON example is executed by `check-p42-sweep.ts` through
the reducer, schema, builder and GLB exporter. Skill validation and
`check:p38:knowledge` pass (fresh source/relocated templates, conflict preservation,
transaction and rollback; initialization evidence `p38-project-knowledge-004hgh`).
This distributes knowledge; it does not prove a real Copilot modeling turn.

Affected lint, TypeScript, Electron build and UI contract pass. P15 real UI gate
passes after the height fix (`artifacts/p32-plan-status-ui-FS1iZh`). Required
`npm run check` stops at formatting (274 files including the newly edited Skill
at that invocation); that Skill was then formatted. The other pre-existing
format issues and downstream gates remain unresolved, so composite acceptance
checkboxes are not advanced. Viewport path handles, full UV authoring, real
Copilot production and independent delivery acceptance remain open.

## Follow-up: native path controls and current verification

The earlier formatting failure above is historical: repository formatting and
the baseline gate recovery are recorded in `../testing/R7-CHECK-RECOVERY.md`.
The sweep viewport now reuses control-vertex picking, screen-plane dragging,
keyboard nudging and Escape cancellation. Picking geometry is disposable;
only stable source path node IDs enter validated `part.update` operations.
Private display edge IDs never become authoring identities. Inspector node
selection and viewport path selection are not yet synchronized.

`scripts/check-p42-sweep-path.ts` verifies source isolation, node identity,
unchanged profile/taper/roll/UV data, reducer/build changes, and rejection of
missing IDs, non-finite coordinates and coincident nodes. Real Electron evidence
`artifacts/p36-model-document-ui-trcYDV` verifies pointer preview without saving,
Escape cancellation, commit/save, exact undo, and keyboard movement; it also
retains the form and layout checks at 100% and 150%. The path-control screenshot
was visually inspected. Shared control-mesh regression passes in
`artifacts/p36-model-document-ui-yxxTkN`.

Affected lint, TypeScript and Electron build pass. P15 quality passes in
`artifacts/p32-plan-status-ui-uIrITc`. The latest required `npm run check` passes
formatting, lint, type checking and P14, then fails at P15 shell because the
sandboxed Electron GPU process exits with -1073741515. The additional normal
desktop shell verification did not run: automatic approval review rejected it
because of the account usage limit. This is pending evidence, not a passing
check; no alternate launch was used to bypass the rejection. The previous
portable build predates these path controls. No R7 acceptance item is advanced
by this follow-up alone; real Copilot production and independent delivery
acceptance remain open.

The shipped `author-static-model` guide now describes these verified path
controls while directing Copilot to semantic source operations rather than
mouse simulation. Skill validation, the executable sweep recipe example and
path-operation checks pass. Knowledge initialization/upgrade/transaction checks
also pass (`artifacts/p38-project-knowledge-WWHTci`), including relocated
templates, custom-instruction conflict preservation and exact rollback. This
does not update an already-running client's installed templates automatically.

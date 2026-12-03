# P43 UV source and island workflow

Implementation/evidence update, 2026-09-11. No character acceptance or real
Copilot production claim. P43-02 engineering acceptance is closed by the gate
audit below; native full-workspace ergonomics remain P43-05.

## Shared UV semantics

### Selected-face visibility correction (2026-09-11)

The bounded face dropdown now retains the current live source face even when
it is outside the first 100 search results. Clearing/changing search no longer
makes a still-active target disappear from the selector. At most 100 search
matches plus one selected face are rendered; removed targets are not invented.
`check-p43-uv-face-options.ts` covers IDs at and beyond the page boundary,
including indices 2000/2200, unmatched search, uniqueness and source immutability.
This is a pure selection test, not a large-mesh native performance measurement.

Native UV regression `artifacts/p36-model-document-ui-cbuNHC` passes projection,
island/face dragging, Escape, texture-background validation/recovery, numeric
transforms, packing and exact undo. Its small fixture does not itself reproduce
the 100-face boundary; that boundary is covered by the helper check above.
Existing Midnight Workshop controls/styles were preserved. Required `npm run
check` passed static/UI contracts, typecheck and P14, then failed at sandbox
P15 shell startup; this is not a full-suite pass. P43-05 remains open.
The separate native P15 quality gate exited 0 (final sub-gate
`artifacts/p32-plan-status-ui-w6nUBd`). The 150% UV screenshot was inspected:
the existing dark controls remain consistent; parameters still require vertical
scrolling, and the toolbar uses horizontal scrolling at narrow widths.

### P43-05 central workspace increment (2026-09-11)

UV editing now opens from the model document toolbar's `UV` tab rather than
duplicating the editor in Inspector. It uses the same model operations, draft,
save and undo path. The 3D canvas stays mounted behind the workspace; UV mode
suppresses viewport transform shortcuts. Unsupported part geometry shows an
explicit empty/unsupported state, not an editable facade.

Native retry evidence: `artifacts/p36-model-document-ui-T40RTQ`, via
`node scripts/check-p42-model-ui.ts --uv`: projection, single-face/island
transform, untouched-island preservation, packing, saved-source equality and
exact undo passed. Screenshots cover 100% and 150% with a 960x640 logical
workspace (window dimensions scale accordingly). This does not certify a
960-pixel-wide window at 150%, whose central area is narrower. The first retry
incorrectly expected a UV canvas before projection; the empty-state assertion
was corrected. The second exposed a size assumption and a CSS specificity
collision; both are recorded rather than counted as passes.

The central panel still scrolls to its parameter controls. Full material
workspace and generated-resource binding remain unfinished P43-05 work.
No phase completion is claimed here.
Typecheck, build and static UI contract passed; the required `npm run check`
stopped at P15 shell because the sandbox GPU process exited -1073741515, after
static checks and P14 passed. This is not a full-suite pass.
The separate native `node scripts/check-p15-ui-quality.ts` retry passed,
including minimum-size/DPI layout, splitters, recovery, source control and
Copilot checks; final sub-gate evidence is `artifacts/p32-plan-status-ui-6xVFPe`.

### Native direct UV translation (2026-09-11)

`artifacts/p36-model-document-ui-64WEv7` extends the actual Electron journey
with native mouse down/move/up and Escape for both a single face and a connected
two-face island. Drag previews update SVG transforms directly; the source does
not change while held. Release submits one `mesh.uv.transform` with stable face
IDs through the existing draft path. Every resulting corner is checked against
the pointer displacement transformed by the SVG camera; the separate island is
unchanged. One undo restores the saved source byte-for-byte. Escape followed by
release preserves the saved source and saved-state indicator. Projection,
numeric transforms, packing and the 100%/150% layout checks also pass.

The gesture snapshots its coordinate mapping and target IDs. Pointer cancel,
lost capture, window blur, component cleanup, disabled state or a geometry
revision removes the transient preview. Only Escape has a native cancellation
test in this evidence; the other cancellation branches are not independently
certified. Numeric controls remain the keyboard path for transforms. This
increment implements translation, not direct rotation/scale or UV seam drawing.
Static checks and P14 passed; `npm run check` again stopped at the sandbox P15
GPU startup failure, not a full-suite pass.
The separate native P15 UI-quality gate passed after the drag addition; its
final sub-gate evidence is `artifacts/p32-plan-status-ui-IlNfN3`.

### Project texture background (2026-09-11)

The UV workspace can select registered project images as its 0–1 background.
It reuses `loadModelTextures` and the native resource preview endpoint: resource
version/hash, MIME, dimensions and decoded size are checked before display;
decoded bitmaps are closed after validation. Selection is read-only inspection,
not a material binding. SVG V increases upward while image row zero maps to V=0,
matching the renderer's unflipped texture upload. This view does not emulate
material tiling, transforms, sampler filters or color/data shader processing.

Native evidence `artifacts/p36-model-document-ui-B0FnD4` covers registering a
four-color PNG, selecting and displaying the exact checked bytes, manifest hash
mismatch clearing stale pixels with an error, restoring the version, and clearing
the selection without changing the model source. The same journey reruns native
single-face/island dragging, cancel, undo, numeric edits and layout checks.
`uv-background.png` was inspected. No generated image service was invoked;
generated-resource creation/binding is still separate unfinished work.
The post-change native P15 UI-quality gate passed (final sub-gate
`artifacts/p32-plan-status-ui-S2cjbQ`). Required `npm run check` passed static
checks and P14, then failed at sandbox P15 shell GPU initialization
(-1073741515); it is not reported as a full-suite pass.

UV source is face-corner data addressed by source face and vertex IDs. Shared
edges belong to the same island only when both endpoint UV coordinates agree.
`controlUvIslands` provides the same deterministic grouping for packing, the
native editor and semantic queries. Island identity is derived, not an opaque
renderer or array-index handle. Projection may overlap and shelf packing cannot
repair folded/degenerate islands; no automatic artistic unwrap is claimed.

The native UV panel now offers single-face or whole-island selection. Clicking
or keyboard-selecting a seed face highlights the corresponding face set and
shows the current island/selection count. Parameter edits dispatch the existing
`mesh.uv.transform` with complete stable face IDs. Single-face mode remains
available to deliberately separate face-corner coordinates. Saving/undo and
failure handling remain on the shared model draft/transaction path.

The maintain-studio-ui skill constrained the addition to the existing compact
select, label and SVG highlight grammar; no new visual tokens or global theme.
The central dedicated UV workspace and direct UV manipulator are not delivered
by this Inspector-panel change; full native workspace ergonomics remain P43-05.

## Copilot query

`model.query` accepts:

```json
{
  "path": "models/prop.model.json",
  "selection": {
    "partId": "part:surface",
    "kind": "uv-island",
    "id": "face:surface"
  }
}
```

The source face anchors its current island. The result includes sourceHash,
`faces.ids`, `faces.total`, `faces.truncated` and UV bounds. Returned IDs are
capped at 100; a truncated subset must NOT be transformed as a complete island.
Read full source to resolve that case and query again after source changes.
Queries do not change visible selection, write files or confer approval.

## Evidence

- `check-p43-control-uv.ts`: stable face/corner identity despite record reordering,
  seam preservation through subdivisions 0–3, projection, analytical UV affine
  transform, invalid values/IDs, deterministic island packing with nonoverlapping
  bounds, GLB UV attributes, and source topology split/extrude UV preservation.
  Added query checks cover correct membership, defensive returned arrays, missing
  face rejection and explicit truncation of a connected island over 100 faces.
- `artifacts/p43-uv-iTWyPk`: real source and bundled MCP query and corresponding
  shared transform previews are byte-identical and read-only; invalid anchors
  fail. The existing native checker scenario passes multi-view before/after
  observation, split/extrude/UV transform/pack, guarded approval/application and
  exact rollback, plus mapped loft shell observation. Before/after front and
  loft side captures inspected: the checker visibly changes and is present on
  the shell. These are developer surfaces, not a finished game asset.
- `artifacts/p36-model-document-ui-JhzYDr`: actual Studio opens a valid mesh with
  two UV-connected faces and a separate triangle; whole-island selection marks
  exactly two faces, moving them leaves the separate island unchanged, and undo
  restores exact source bytes. Existing single-face rotation, packing, invalid
  input, save and full undo regression passes. 100%/150% bounds pass; 150% capture
  inspected. Parameters and source operations agree byte-for-byte.
- `artifacts/p42-curve-query-fFynk4`: source/bundled path-node and loft-section
  discovery/query regressions pass after extending the selection protocol.
- TypeScript, affected lint, Electron build and UI token contract pass.

`npm run check` passed environment/contracts/format/lint/types/P14 then failed
P15 sandbox GPU initialization. Normal desktop shell and P31 request checks pass.
The first normal desktop quality run returned passing layout assertions but its
process exceeded the 90-second timeout (status null), so it is not counted as a
passing complete run. A single-gate retry is tracked below. Do not substitute
assertion output for successful process completion.

The retry also timed out (status null). Both runs retained the P31 failed-history
and unavailable-history screenshots but no package-verification summary. Source
inspection confirms that additional test/package feedback checks follow the
initial passing P15 layout record; therefore this is not proven to be an app-exit
hang. Stage diagnostics were added to that isolated verifier to locate the wait.
P43-02 was not advanced while this required gate remained incomplete.

Desktop retry audit: the diagnostic run reached package-verification-running
before the parent timeout. A subsequent run completed with exit 0:
`p31-test-feedback-ui-mLb7X6` (real ZIP/startup/five-frame package verification),
`p32-review-feedback-ui-kNqQ6L` (approval/rejection/inverse review), and
`p32-plan-status-ui-63i8Ug` (Goal/Plan state and dock geometry). Together with
the UV-specific evidence above, this closes P43-02, not the whole P43 phase.
The verifier now reports a failed package state immediately rather than waiting
for success, and cleanup errors cannot mask the primary failure. The timeout
budget was not increased; the intermittent timeout's root cause is not proven
fixed. Keep that limitation visible for later reliability work.

The successful 150% package screenshot was inspected: feedback stays inside
the dock and uses the existing dark controls. Its Problems dock also shows
duplicate SDK type identifiers after recovery; this separate diagnostic issue
needs investigation and is not covered by the passing package/UI assertions.

Reproducible phase command: `npm run check:p43:uv`. Does not prove P43-03/04/05,
three-consumer rendering parity, real Copilot authorship or independent delivery.

# P43-05 material generation workflow increment

2026-09-11. P43-05 remains unfinished; this is not real Copilot production or
paid-provider end-to-end acceptance.

## Product interaction

### Real Copilot candidate-pixel gap (2026-09-11)

The real signal-lantern review exposed that `asset.inspect_candidate` returned
metadata only, forcing an unnecessary local-viewer attempt. The broker now returns
hash-verified PNG/JPEG/WebP bytes and the MCP projection emits native image blocks,
keeping base64 out of text/structured metadata. SVG/audio remain metadata-only;
this does not add audio playback, review authority, selection or import.

`artifacts/p43-generated-material-H3zDy1` adds exact PNG transport, no base64 text
duplication, null-image fallback, immutable manifest and tampered-file rejection
to the existing simulated adapter/import/binding/rollback test. Typecheck passed.
Actual Copilot retry against the real generated PNG is pending; the prior review
explicitly did not see pixels. Its hold reason was stored using `asset.recommend`,
whose existing positive-only flag must not be mistaken for visual acceptance.

In a shared material document, choose one of five texture channels and select
`生成该通道贴图…`. Studio opens the existing asset-generation panel without
closing the material document. The draft names the material/path/channel,
describes color versus data-map requirements and inherits the project's resolved
image route. It does not embed a provider in the prompt helper or silently fall
back to a placeholder. An existing nonempty generation prompt requires explicit
replacement confirmation. Opening the draft does not submit a job or spend money.

Edit the prompt and configured generation parameters, submit/run under existing
authorization, inspect candidates, select one and review/apply its import
ChangeSet. Then select the registered PNG/JPEG in the material's channel control
and save. There is no automatic binding or overwrite of the previously bound
texture. SVG candidates are not model texture choices. Normal, occlusion and
packed metallic/roughness generation is only a request: generated pixels must
still be checked for direction, channel values and consistency with geometry.

The existing Midnight Workshop controls are reused per maintain-studio-ui.
The preview now offers sphere, plane and box, and document-buffer history supports
material undo/redo across saves and source-view changes (see evidence below).
Project recipe preview is available as described below; broader workspace
ergonomics and actual provider-to-material end-to-end evidence still need work.

## Evidence and limits

- `node scripts/check-p43-material-generation.ts`: five channels, lowercase safe
  output names including Chinese and long source names, semantic instructions,
  invalid channel rejection, no provider identity embedded in the request.
- `node scripts/check-p42-model-ui.ts --material`:
  `artifacts/p36-model-document-ui-PylohX`. Actual Electron entry creates a draft
  without altering material source. The real desktop broker runs a local SVG
  fixture; review/import uses actual ChangeSet approval and application. SVG is
  correctly excluded from material texture options.
- A **separate PNG fixture**, not provider-generated PNG, is imported through a
  guarded ChangeSet, selected in the material, saved and loaded by the shared GPU
  preview. Explicit unbinding and saving restores the material source exactly.
  Saving also updates the resource manifest; rolling back the older PNG import
  must reject the subsequent manifest change and preserve all files. This is
  conflict protection, not successful import rollback or material undo.
- Previous shared-material editing, copying/binding, detaching, model undo,
  manifest refresh and native 100%/150% layout checks also pass in that run.
  The screenshots were inspected; narrow layouts still require scrolling.

The initial run exposed an uppercase output filename rejected by the broker;
the product helper was corrected. A second assumption that the local provider
returned PNG was wrong (it returns SVG). The verifier now separates the two paths
explicitly. It does not fabricate PNG provider completion or bypass MIME checks.
The PNG fixture required complete test-labeled provenance. Old import rollback
after subsequent manifest edits was refused as designed and is tested as refusal.

Static checks/typecheck/build and P14 passed. Required `npm run check` stopped
at the known sandbox P15 shell GPU initialization failure (-1073741515); no full
suite pass is claimed. Paid-provider PNG generation-to-binding and actual Studio
Copilot ownership remain to be demonstrated in the real project workflow.
The separate native P15 UI-quality regression passed after this change;
final sub-gate evidence: `artifacts/p32-plan-status-ui-is8BCu`.

## Material history and preview shapes (2026-09-11)

`artifacts/p36-model-document-ui-1iEY5x` passes saved material edit, exact undo,
redo and re-save, plus native Ctrl+Z after a Monaco source edit. The source view
and graphical controls feed one document-buffer history. Uncommitted numeric/name
text fields retain their normal text undo; toolbar undo applies committed material
edits. History is in the open document buffer, so saving does not clear it; closing
the document or loading an external clean version does. Conflicts disable replay.

`check-p43-material-history.ts` covers branching after undo, no-op edits, late save
acknowledgement preserving newer edits, external baseline changes/conflicts,
untracked source revisions, and the 64-entry/16-MiB UTF-16 storage estimate cap.
An over-budget edit still succeeds but old snapshots are dropped with a visible
history-limit indicator. The existing `check-p36-editor-save-state.ts` also passes.

The same native gate switches sphere/plane/box, waits for the shared renderer,
compares distinct preview image bytes and checks the material file is unchanged.
The plane is front-facing; preview shape/rotation is disposable editor state, not
part of the material source. Native material generation fixture/binding and prior
shared-material checks continue to pass. These remain machine checks, not art
acceptance or actual paid/Copilot generation evidence.

Required `npm run check` again passes static checks/typecheck and P14, stopping
at sandbox P15 GPU initialization (-1073741515), not a full-suite pass.
The separate native P15 UI-quality gate passed after the history/preview change;
final sub-gate: `artifacts/p32-plan-status-ui-dX94it`.

## Project recipe preview (2026-09-11)

The material editor can choose a project `.model.json` and preview the current
material on its real geometry/UV. All material slots are temporarily replaced;
part IDs, transforms, arrays, parameters and geometry remain intact. This is a
disposable derived recipe in the Worker, never a write to the model or a formal
material binding. `重读项目模型` explicitly refreshes the disk version. Unsaved
model editor buffers and imported-model descriptors/GLB are not selected by this
control. Missing/invalid source produces an error without fallback geometry.

`check-p43-material-preview.ts` checks source immutability, exact part/parameter
and slot-ID preservation, unchanged geometry bounds, material replacement and
invalid-input rejection using the existing developer prop fixture.
`artifacts/p36-model-document-ui-YegFVf` runs the actual Worker/native renderer
on a project control mesh, verifies neither source is changed, corrupts only the
isolated test model, observes failure, restores it and verifies explicit reload
recovers. Material history, preview shapes, local broker/PNG fixture binding and
prior shared-material checks also pass. Preview controls reuse existing Studio
styles; the narrow preview block was enlarged to retain canvas space, and fields
remain accessible by scrolling. This is not visual art or Copilot acceptance.

Desktop retry (2026-09-11): `node scripts/check-p15-ui-quality.ts` exited 0
with `result: passed`; final sub-gate evidence is
`artifacts/p32-plan-status-ui-Goo2Hn`. It covers native minimum-window/150%
layout, pointer and keyboard splitters, focus, renderer recovery and Copilot
presentation. `npm run check:studio-ui-contract` also passed. The interrupted
terminal session was not counted as evidence; this is a fresh isolated retry.
The earlier required `npm run check` still stopped at sandbox P15 GPU startup;
this targeted native pass is not a full-suite pass. P43-05 remains open for the
complete generation-to-binding workflow, and R7 remains active.

## Same-output adapter integration (2026-09-11)

`node scripts/check-p43-generated-material-chain.ts` passes in
`artifacts/p43-generated-material-XNwk6j`. The production OpenAI adapter receives
an injected HTTP response containing one PNG. The same bytes/hash proceed through
the broker candidate, explicit review, guarded import and material source binding.
The request is not sent before approval; the manifest is unchanged before import
approval. Material creation and image import roll back in reverse order to the
exact prior manifest. The material request uses the existing UI prompt helper.

This closes the split-fixture gap at the adapter/service integration level only:
HTTP is simulated, no real credential or network request is used, and this run
does not exercise the native GPU or Studio Copilot. It must not be counted as
paid generation or P45 authorship. Existing native binding evidence remains
separate. P43-05 is still open. An initial fixture used model schema 1.1.0 for a
material and was correctly rejected; the fixture now uses material schema 1.0.0.

For this test-only addition, formatting, lint, typecheck, UI contract and P14
passed in the required `npm run check`. The command then stopped at sandbox
P15 shell GPU startup (-1073741515); a full-suite pass is not claimed. No
production UI code changed, so the preceding native UI pass is reused rather
than rerunning unchanged layout verification.

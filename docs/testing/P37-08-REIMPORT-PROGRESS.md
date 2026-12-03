# P37-08 — Reimport preview and conflict workflow

Status: implementation in progress; Round 06 remains 17/40. No checklist item accepted.

Baseline: the preceding independent-copy increment passed frozen full regression session 85150 (`artifacts/r6-import-copy-frozen-full.log`). That evidence predates this reimport worker increment and does not certify it.

## Implemented increment

- `ModelImportService.prepareReimport` shares the existing validated reconciliation/overlay preparation between synchronous command planning and isolated preview; transaction writes remain owned by the registry/ChangeSet path.
- `reimportPreviewData` is a private worker payload including verified image sources, current model/resource identity and the previous stable mapping. Ordinary reimport command results still exclude image bytes.
- `startImportedReimport` reuses the existing bounded subprocess executor, deadlines, progress, cancellation and response identity checks. The worker emits the rebuilt mesh/image preview, semantic nodes/materials and conflict report; unresolved conflicts have no fabricated preview.
- `StudioCommandRegistry.previewImportedReimport` uses the workspace abort controller and trusted toolchain/input-project paths. No renderer-provided absolute path or executable is introduced.

## Evidence

Session 16557 passed the source transaction gate (`artifacts/r6-reimport-worker.log`): real GLB replacement with a retained local parameterized part, event-loop responsiveness, reading/building progress, matching semantic mapping/nodes, real two-mesh preview, no ordinary-query image payload, cancellation, stale descriptor rejection and unchanged original model before apply. Existing copy/texture/publication/undo checks also remain in that gate.

Current typecheck and targeted lint passed (`artifacts/r6-reimport-worker-types.log`). Session 81416 completed exit 0 (`artifacts/r6-reimport-worker-owner.log`), adding registry-result parity and an edited-parent-removal conflict with a null preview. The worker reports the same conflict identities as synchronous reconciliation and preserves the source. These remain source-worker tests, not bundled or renderer acceptance.

## Remaining vertical slice

Request/IPC increment: implemented strict reimport envelope, source-reference/project-file exclusivity, bounded file and same-kind-resolution inputs, settings validation and detached request data. The shared ownership controller suppresses progress/results after cancellation or workspace switch and rechecks the descriptor hash after the worker completes. Main/preload expose `modelImportReimport` using the existing progress and cancellation channels. No toolbar/dialog is enabled yet.

`node scripts/check-p37-reimport-requests.ts` and the existing `check-p37-preview-requests.ts` passed, covering detached inputs, duplicate request IDs, cross-owner cancellation refusal, cancellation, workspace/revision staleness and invalid payloads. Current typecheck (`artifacts/r6-reimport-requests-types.log`) and targeted lint passed. Maintained combined entry: `npm run check:p37:reimport-preview`.

Real Electron build/authoring scope completed as session 89870, exit 0 (`artifacts/r6-reimport-ipc-build.log`, `artifacts/r6-reimport-ipc-electron.log`, evidence `artifacts/p36-model-document-ui-klcSo9`). It adds an actual preload/main/worker reimport round trip, progress, geometry parity and cancellation, within the established authoring gate. It predates the new dialog and does not certify that UI. The previous frozen full run does not certify this new request/IPC increment.

MCP settings increment: import inspection and reimport preview now advertise `missingNormals`, `materialPolicy`, bounded OBJ unit/axis settings and immutable `sourceRef`. Their schemas require either `sourceRef` alone or `sourcePath` plus `files`, not a mixture. Descriptions remove obsolete editing/publication exclusions, distinguish supported static subsets from universal format fidelity, and require snapshot/settings hashes when proposing changes. Publication remains explicit and separate from reimport.

Session 21388 completed exit 0 (`artifacts/r6-reimport-mcp-settings.log`): combined request/transaction checks, actual MCP tools/list assertions for both schemas, and a real OBJ tools/call with 0.01 meters/unit, Z-up and explicit base-color-only policy. Returned adapter settings match the request. This adds protocol evidence for OBJ inspection settings, not full three-format Copilot game acceptance or a complete sourceRef MCP journey. Typecheck and targeted lint passed (`artifacts/r6-reimport-mcp-types.log`). Electron session 89870 passed separately but its build predates these MCP descriptor changes.

## Reimport dialog increment — under verification

The imported-model toolbar now opens the existing `ModelImportDialog` with a captured model/import/resource identity, descriptor hash and persisted settings. It reuses background preview, external-source staging, configured ChangeSet approval and rollback. The dialog distinguishes reimport from first import and explains that publication is separate. Conflict choices use previous semantic IDs and same-kind source candidates; changing a choice requires another preview. Source files and licenses are not overwritten through this UI.

Session 25770 passed the authoring scope (`artifacts/r6-reimport-dialog-electron.log`, evidence `artifacts/p36-model-document-ui-mkpT7k`), including cancel, read-only preview, identity retention, application and exact undo. The screenshot was inspected at 960×640/150%.

The growing reimport journey now runs in a separate `--reimport-only` scope, included in `check:p36:model-document-ui` alongside the unchanged authoring and resource-viewport scopes. No old assertion or timeout was removed. Session 14474 passed functional conflict selection, but visual inspection revealed internal horizontal overflow that the dialog-level assertion missed. That result is not accepted as visual evidence. Added wrapping and a minimum-width rule scoped to the existing import form, then asserted both internal overflow and actual control visibility/focus.

Session 49229 passed (`artifacts/r6-reimport-conflict-wrap-electron.log`, screenshot `artifacts/p36-model-document-ui-qjRmjy/model-reimport-conflict.png`). The corrected screenshot was inspected: long semantic IDs wrap, the selector is visible/focused and no horizontal scrollbar remains. A generated two-identical-part source produces a real ambiguity, blocks writes and has no fabricated preview; an explicit semantic mapping plus renewed inspection resolves it without changing project files.

Session 10715 passed the latest scope (`artifacts/r6-reimport-external-electron.log`, evidence `artifacts/p36-model-document-ui-fxAgnt`). In addition to the above, a stubbed native chooser selects a real file outside the game project; the actual main/preload/worker stages it, the test moves the original before proposal, and the real ChangeSet applies and precisely rolls back using the immutable source reference. The chooser is stubbed, not claimed as human input. Source/model/resource identities remain fixed. This is a generated GLB fixture, not the external three-format matrix.

Reimport preparation now includes a bounded scene/Prefab stable-reference report, with document revisions and incomplete-scan diagnostics. UI distinguishes future publication effects from the current authoring-only change. Session 68154 passed the combined request/transaction checks (`artifacts/r6-reimport-references.log`), including worker/command reference-report parity. It does not prove every real scene/reference topology. Latest typecheck, lint and UI contract passed (`artifacts/r6-reimport-final-{types,lint,ui-contract}.log`). Scoped visual review is 9/10; broader acceptance remains withheld pending regression and remaining lifecycle scenarios.

Still required: non-empty affected-reference topology and stale-report evidence, conflict application/undo across the external format matrix, three-format reimport scenarios, imported-copy shared/native/package scenarios, and a frozen current-source full regression. Preserve unpublished/published separation, resource IDs, behavior and colliders. No complete format support or internal Copilot completion is claimed by these increments. Round 06 remains 17/40.

Frozen verification session 79492 completed exit 0: all maintained model-editor scopes followed by `npm run check` (`artifacts/r6-reimport-frozen-model-ui.log`, `artifacts/r6-reimport-frozen-full.log`). UI evidence directories: `p36-model-document-ui-SYpxre` (authoring/imports), `p36-model-document-ui-vcN8zb` (resource viewport) and `p36-model-document-ui-ltaA8h` (reimport). Session 57244 also completed the bundled transaction check, exit 0 (`artifacts/r6-reimport-frozen-bundled.log`). The full run includes P15 quality, legacy/runtime regressions, source consistency and clean installation/uninstallation with user data retained. Test Studio archive SHA256: `fd002d238ceb8afb92030e22f492aabd755a81493cbd667363d83b17067aaa7c`.

The source freeze was released only after terminal success. This closes this regression increment, not P37-08: no checklist or roadmap acceptance was changed. Subsequent external source-revision/matrix work is newer than this frozen evidence and needs its own relevant checks.

## External source revision groundwork

`check:p37:reimport-sources` now validates real geometric revisions of the pinned third-party-derived Lantern GLB/glTF/OBJ fixtures. The test-only helper changes root placement in GLB/glTF without re-exporting through ForgePilot, and shifts OBJ vertex coordinates. All three rebuild with bounds translated by 0.25 m, unchanged triangle/image counts and preserved semantic IDs. OBJ geometry edits first produce an unresolved edited-identity conflict; only an explicit fixture-author source-key mapping resolves it. That mapping is not a production automatic resolver. Original source bytes/hashes remain unchanged.

Session 10816 completed exit 0 (`artifacts/r6-external-source-revisions.log`); typecheck and lint passed. This is a prerequisite for the shared/copy reimport matrix, not runtime or package evidence. It is newer than the frozen full run above. Next connect these revisions to two shared scene instances plus an independent imported copy, actual behavior/collider preservation, publication/rollback and native game packages for each format.

Source-texture revision increment: `p37-reimport-texture-source.ts` changes only base-color image inputs in the pinned GLB/glTF/OBJ fixtures, preserving external geometry/accessors. The first test incorrectly expected an unedited, changed material to retain its old identity automatically; the geometry was unchanged but the material identity correctly differed. The strengthened test marks existing parts/materials edited, requires a real null-preview conflict, supplies explicit fixture-author same-kind/source-key resolutions and verifies stable mesh/material IDs, changed image/snapshot hashes, unchanged geometry/settings and untouched original files. Session 96772 passed (`artifacts/r6-source-texture-revisions-v2.log`). This does not implement an automatic material matcher or prove source-texture updates in native game packages; that lifecycle integration is next.

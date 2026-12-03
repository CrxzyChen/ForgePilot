# P37-08 — Shared instances and independent imported-copy reimport

Status: under verification. Round 06 remains 17/40; no acceptance item changed.

Latest real-editor evidence is tracked separately in [external UI progress](P37-EXTERNAL-UI-PROGRESS.md), including rejected intermediate screenshots and strengthened final-render checks.

## Scenario

`scripts/check-p37-shared-import-reimport.ts` uses the pinned third-party-derived Lantern GLB/glTF/OBJ fixtures, not ForgePilot-generated replacement models. Each disposable project imports the source, adds rename overlays, creates an independently owned imported copy and publishes both resources through ChangeSets.

Two scene objects share the original resource; a third uses the independent copy. A Prefab is created through the public command. All scene objects have manual 3D colliders and a real `onFixedUpdate` behavior. Five bounded ticks must move each object by 0.005, and the deterministic state must match before and after model publication and rollback. Scene, Prefab, script, runtime configuration and independent-copy bytes must remain unchanged.

Reimport changes actual source placement by 0.25 m in the original format using the preceding source-revision helper. OBJ requires explicit semantic conflict resolution. The impact report must include exactly the two shared scene objects plus the Prefab, excluding the independent resource. A changed Prefab invalidates an old reference revision before publication. Reimport alone must leave published draw data untouched; publication updates only the shared instances. Final rollback restores source, resource and projected scene state.

With `--packages`, both Development and Release game ZIPs are built, hashed, extracted into fresh directories, and checked by their own native Player with `--verify`. Both published model resources and the behavior must be reachable. This is package validation, not native GPU visual acceptance.

Maintained commands:

- `npm run check:p37:shared-import-reimport`: all three formats, headless/project assertions.
- `npm run check:p37:shared-import-packages`: the same scenarios plus both extracted game packages for each format.

## Current evidence

Initial attempts failed because the harness called `test.run` without a project test file. The engine correctly returned `TEST_SUITE_EMPTY`. The harness now uses bounded `runtime.start` with `continuous: false`, explicitly checks all three objects, then stops the session. No empty-suite protection was bypassed.

Second attempts reached stale-reference protection, which correctly returned “Resource references changed or are incomplete.” The harness's case-sensitive error matcher was wrong; it now matches the intended message case-insensitively. These failed attempts are not counted as passes. A proposed stop of an obsolete test performed no action because the process had already ended; no scratch evidence was removed.

The v3 checks completed successfully: sessions 64190/59464 (GLB/glTF pair) and 90040 (OBJ) all terminated with exit 0. Each log records two shared instances, one independent copy, nonempty scene/Prefab impact, stale-reference rejection, actual five-tick behavior, preserved manual colliders and copy snapshots, separate publication, exact undo and both extracted packages:

- `artifacts/r6-shared-import-reimport-glb-v3.log`
- `artifacts/r6-shared-import-reimport-gltf-v3.log`
- `artifacts/r6-shared-import-reimport-obj-v3.log`

Typecheck and lint passed while integrating the harness. The preceding full regression (`r6-reimport-frozen-full.log`) predates this harness and does not certify its new scenarios.

Game ZIP SHA256 receipts (test fixtures, not R6 final delivery):

| Format | Development                                                        | Release                                                            |
| ------ | ------------------------------------------------------------------ | ------------------------------------------------------------------ |
| GLB    | `50e98b47bd91e6389498a875174be2b100b06f8d01ebbde6660c3e297b8098f8` | `c4f88d320c0ff095a63282b54afe5382f4552699c9e9120362957e73aa9be738` |
| glTF   | `9b8ee0dd6ebaf72b990593d992852141a4b5382f2e86911ba8b3de13aaa3c144` | `9430f6f3e0f041b195045f31422dce5e80aa3b9ce11e96e1f491e6d6627d4ee7` |
| OBJ    | `fd106b86fe1db3be933ea64a50c52a4fe9b1868ae597e6418f05a43f903ab729` | `a3a400b8d44537bf1bf8e85cdf5dee97403ba854cb0515fe1434492129d65b99` |

## Native visual follow-up — pending

The new `--gpu` scope gives all three instances distinct positions and a primary perspective camera. It captures the actual Player window's first ready GPU frame, requires authoritative tick 1, then compares spatial bands: the two shared instances must change after publication, the independent copy must remain byte-identical, and rollback must restore all bands. Both updated package profiles are captured from their extracted directories. This scope is maintained as `check:p37:shared-import-native` and runs serially.

Session 66284 failed the GLB GPU scope (`artifacts/r6-shared-import-reimport-glb-gpu.log`): its first presented frame had already reached tick 2, not the required tick 1. This is not a visual pass. The Player now has an explicit bounded `--smoke-tick` parameter: simulation freezes at that authoritative tick and only target-tick presentations count toward smoke completion. The capture harness requests tick 1 rather than weakening its equality assertion. Player unit tests passed (28 tests, `artifacts/r6-native-fixed-tick-tests.log`); native revalidation remains pending.

Important observation gap: `crates/player/src/main.rs` currently skips `RenderItem::Mesh3D` in the legacy CPU `render_snapshot_png` path used by `--render-snapshot`. It cannot certify a 3D scene image. The above gate deliberately uses the real window/GPU path, not that CPU fallback. The agent-facing 3D observation path still needs a genuine implementation/diagnostic before P38 acceptance.

GLB native rerun passed (session 15512 exit 0, `artifacts/r6-shared-import-reimport-glb-gpu-v2.log`). All four captures are at authoritative tick 1. Both shared-instance pixel bands change in both extracted game profiles; the independent band remains byte-identical and rollback restores all three baseline bands. Before/after screenshots were visually inspected: three actual textured Lantern models, not placeholder cubes. Evidence directory: `D:/ForgePilot-Test-Temp-20260907/forgepilot-shared-reimport-glb-fNtZNg`. Development ZIP SHA256 `261cfde795295f10aae21cb212593c39918bc1fcef016138dc6108f02b239f5b`; Release `2f7be79016dd434e73c1d3f753e0fce51089edbab1a9ebbd63e2ecebf14f978f`. glTF and OBJ native scopes remain pending and run serially next. This does not close P37 or certify source-texture native changes.

The separate file-planner test now covers two resource aliases sharing one image snapshot plus a second revision of one resource, deterministic deduplicated destination files and rejection of a source changing between alias reads. It passed (`artifacts/r6-copy-alias-revisions-plan.log`), with typecheck/lint. Its byte stand-ins do not prove real image decode, publication or a complete copied-texture workflow.

The real transaction fixture now also authors this history using independently encoded PNG images and the normal import-edit ChangeSets. Global manifest/image inputs are restored before duplication, so historical revisions cannot be recovered accidentally from the current global asset. It verifies three snapshot records, alias file deduplication, distinct version bytes, offline publication after moving the original model/image out of the project, independent reimport/edit and exact undo. The first run passed with typecheck/lint (`artifacts/r6-copy-texture-history-transaction.log`, session 24678 exit 0). The strengthened scope also passed (`artifacts/r6-copy-texture-history-transaction-v2.log`, session 11431 exit 0), explicitly asserting all three publication/provenance records including the alias and new revision. Typecheck, lint and documentation/board contracts passed. This is real image ingestion/copy/publication evidence, not a native texture-history visual comparison or a new frozen full regression.

## Remaining scope

Initial GLB editor scope completed (session 81807 exit 0, `artifacts/r6-external-ui-glb.log`, `artifacts/p36-model-document-ui-MNLtFt`). Import/report/real 5394-triangle model, semantic rename, immutable source and exact undo assertions passed. Visual inspection of `external-glb-edited.png` caught an intermediate loading state with stale preview, so this is not accepted as final edited-screen evidence. The test now waits for both ready status and the Inspector's exact saved descriptor hash (and edited name), including after undo. No product styling or timeout was changed. The initial glTF/OBJ serial scope is still running; refreshed final-state screenshots require the strengthened gate/build. No visual score is assigned to the intermediate GLB screenshot.

All source-placement native formats are now terminal passes: GLB session 15512; glTF/OBJ serial session 7270 exit 0. OBJ receipt: `artifacts/r6-shared-import-reimport-obj-gpu.log`, evidence `D:/ForgePilot-Test-Temp-20260907/forgepilot-shared-reimport-obj-7TsZPf`. Both changed shared pixel bands, independent pixel preservation, fixed tick 1 and exact restored bands passed. OBJ Development ZIP `ec5ab28b820b8250871c20bdb1757af35cf0d86e3800320e4fcabc98ff4c1b9e`; Release `6be7251e5edb854d4ed4485cfcdd2d59833cadecdb857eb815a2c8ce65a7a20f`.

All source-texture CPU/package formats are terminal passes: GLB session 4896; glTF/OBJ session 42889 exit 0. OBJ receipt: `artifacts/r6-shared-source-texture-obj-packages.log`; Development ZIP `93562d7e0c543e4500e074c3e83a4cf351a7dc095732616ea131d724d22e222f`; Release `9a01dc47734776d97e49bdb706ebe3acc0f29b237e22b2dfe4ca1fbf86fd485d`. Native texture pixels and full conflict MCP parity remain pending.

External UI static checks/build completed (session 13194 exit 0: typecheck, lint, Studio UI contract, Electron build). Only after the native runner terminated, the first real GLB editor scope started (`artifacts/r6-external-ui-glb.log`, session 81807). No UI pass is claimed yet; broader P15/full regression remains required.

External editor coverage is being added in `model-external-import-verification.ts`, routed by `--external-format=glb|gltf|obj` in the real Electron gate and maintained as `check:p37:external-ui`. Each isolated project uses pinned third-party source files, actual import/settings/report controls, read-only preview/proposal checks, open-editor/semantic rename/apply/undo, source preservation and compact computed-style/viewport assertions. This is automated renderer interaction, not independent human evidence. The initial lint rejected an explicit `any` in the test adapter; it was replaced with bounded result types. Build/static checks are being rerun; no real UI result or visual score is claimed yet. Existing scopes and timeouts remain unchanged.

glTF source-texture package scope also passed (`artifacts/r6-shared-source-texture-gltf-packages.log`), and its serial runner proceeded to OBJ. Development ZIP `9145700fdbf12e68d2b31e46de648c5c712c5d08c0e8a97e2077290f7e956473`; Release `8b36f76ea1b014e92b457b77404259a51a1c9abf66974d7710e9264b6e0272a2`. Like the GLB CPU/package scope, it does not claim native pixel or MCP parity.

Latest results: glTF source-placement native scope passed (`artifacts/r6-shared-import-reimport-gltf-gpu.log`); the serial runner proceeded to the OBJ log. Its four captures retain tick 1, shared bands change, independent pixels stay exact and rollback restores baseline. Release screenshot was visually inspected. Development ZIP `54db3098387802bbbb83464b40a0748a142af66ce10f50dd731f6513c0256f1c`; Release `54531eb95aac07216ddce2a24e0ab68b47b55e35e8b4adf9ba9cbb66eb242088`.

GLB source-texture package scope passed (session 4896 exit 0, `artifacts/r6-shared-source-texture-glb-packages.log`), including explicit material conflict resolution, preserved names/mesh IDs, nonempty scene/Prefab effects, behavior/colliders, independent snapshots and exact undo. Both extracted native Players validated the models and executed behavior. Development ZIP `a172737dd6d60e77d580f21937ba8543d28ba06c03c258de3f5176258105a808`; Release `eda8ea674aeef261f0654eb3d1a6d5ba17605b605c894850b9ed7b97791de42b`. This run did not enable GPU or the subsequently added MCP option.

Real MCP parity increment: the shared harness accepts `--mcp`, comparing actual stdio `model.import.preview_reimport` responses before and after explicit resolutions against the service data, with unchanged authoring/copy/scene assertions. The retained external GLB project passed a real ready-preview transport check (`artifacts/r6-external-reimport-mcp-retained-glb.log`, session 58308 exit 0); typecheck/lint passed. Conflict transport and full three-format lifecycle parity remain unverified until the `shared-texture-native` command runs with `--mcp` for all formats. This is protocol testing, not independent internal Copilot game completion.

Source-texture lifecycle scope is now implemented as `--texture-revision` in the same shared/copy harness. It edits material names before replacing source base-color images, requires explicit conflict resolution, verifies unchanged mesh/material identities and retained local names, and reuses real behavior/collider/reference/publication/undo/package assertions. `check:p37:shared-texture-packages` covers all three formats; `check:p37:shared-texture-native` adds actual fixed-tick GPU band comparisons. Typecheck/lint passed; the initial GLB package scope is running in `artifacts/r6-shared-source-texture-glb-packages.log`. No lifecycle or native texture pass is claimed before terminal results. Existing source-placement checks remain separate and unchanged in meaning.

Finish glTF/OBJ native GPU evidence and integrate source-texture revisions into the shared scene/native/package lifecycle. Real copied texture alias/revision transaction coverage passed above. Complete the required external-format lifecycle/MCP evidence and a new frozen regression before accepting P37-08/09/10. The internal Copilot game and independent human observation are still separate requirements.

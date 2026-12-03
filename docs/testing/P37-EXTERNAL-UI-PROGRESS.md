# P37 — External model editor verification

Status: incremental verification, not P37 acceptance. Round 06 remains 17/40.

## Scope

`npm run check:p37:external-ui` builds Electron and runs GLB, glTF and OBJ as separate real-window journeys. Each uses hash-pinned third-party Lantern source files, not ForgePilot-exported substitutes. The existing import dialog selects files/dependencies, explicit material conversion and OBJ axes/units. It checks 5394 actual triangles, preview/proposal non-mutation, opening the imported document, a semantic part rename, unchanged source bytes and exact UI undo.

Computed checks retain 10px controls, normalized appearance, no dialog overflow and a usable preview area. The window is 960×640 at the established 150% scale. No product theme, CSS, interaction timeout or old gate was changed.

## Evidence

- Initial GLB run: session 81807 exit 0, `artifacts/r6-external-ui-glb.log`. Functional assertions passed, but screenshot inspection caught a loading/old-preview state. It is not final-screen visual evidence.
- Initial glTF/OBJ runner: session 21005 exit 0, `artifacts/r6-external-ui-gltf.log` and `artifacts/r6-external-ui-obj.log`. These require the strengthened final-render assertions as well.
- Strengthened helper waits for ready status and the Inspector's exact saved descriptor hash, plus the edited name, before capturing. Undo also waits for the original descriptor hash.
- Typecheck, lint and Electron build passed as session 58527. Earlier UI contract passed as session 13194; full regression remains pending after these changes.
- Strengthened GLB passed: `artifacts/r6-external-ui-ready-glb.log`, evidence `artifacts/p36-model-document-ui-SRAyHy`. Its serial runner proceeded to glTF. The edited screenshot was inspected: current part name agrees in tree and Inspector, no stale/loading warning, actual textured model visible, no obvious light-style or boundary leakage. Scoped Midnight Workshop score: hierarchy 1, surfaces 2, typography 2, states 2, finish 1 = 8/10. Broader error/resize/reimport journeys are not claimed by this score.
- Strengthened three-format runner completed as session 60620 exit 0. glTF evidence: `artifacts/p36-model-document-ui-ohbVHy`, log `artifacts/r6-external-ui-ready-gltf.log`; OBJ evidence: `artifacts/p36-model-document-ui-PFyCRh`, log `artifacts/r6-external-ui-ready-obj.log`. Both final edited screenshots were inspected: current names in tree/Inspector, actual textured geometry, no stale-preview/loading banner. The same scoped 8/10 review applies; it does not certify the later reimport extension or independent acceptance.

## Reimport extension — running

The same journey now continues through the existing reimport dialog after undoing the rename. A fixture-only helper changes real source placement without ForgePilot re-export. The UI selects the new file/dependency set, retains settings, inspects and previews without writes, applies while retaining import/model/resource identity, then exactly rolls back the descriptor and complete query state. This adds ordinary external reimport controls; edited-identity ambiguity is separately covered by the conflict dialog and MCP/lifecycle tests, not fabricated here.

Typecheck, lint, Studio UI contract and Electron build passed (session 61686). Session 93585 is running GLB → glTF → OBJ serially in `artifacts/r6-external-ui-reimport-{glb,gltf,obj}.log`. No result is claimed yet. Global Studio styling and existing timeouts remain unchanged.

GLB sub-run passed and the runner proceeded to glTF: `artifacts/r6-external-ui-reimport-glb.log`, evidence `artifacts/p36-model-document-ui-T7ItcN`. The source revision is `4222ef606a4d409cb4a9e11f5f44a7433429ced4f67ba901077b417a59fb6a55`. Actual confirmation retained import/model/resource identities; dialog undo restored descriptor bytes and complete query state. The reimport-preview screenshot was inspected: textured Lantern occupies the primary work area, controls/actions remain visible with a bounded settings scrollbar, preview is explicitly unpublished. Scoped dialog score 9/10 (2/2/2/2/1); full recovery/independent observation still pending. glTF/OBJ extension results are not yet claimed.

glTF sub-run subsequently passed and the runner proceeded to OBJ: `artifacts/r6-external-ui-reimport-gltf.log`, evidence `artifacts/p36-model-document-ui-0RmHAm`, revised source `a3b52d541c5ab3f5e3d78df616e395be68cd1a537a770fb495b25df48cd2ab18`. Its reimport-preview screenshot was inspected: the 17-file dependency set scrolls inside the form, the real textured mesh is visible, and action buttons remain accessible. Same scoped 9/10 dialog review; identity retention and exact query/descriptor undo passed. OBJ remains running in session 93585.

Terminal result: session 93585 completed exit 0 for all three formats. OBJ log `artifacts/r6-external-ui-reimport-obj.log`, evidence `artifacts/p36-model-document-ui-ivbXQG`, revised source `ff027862cc6d027aac6af6a8d0a062eb43dbd769b647666559a70e1dfbd73cd7`. The OBJ preview was also visually inspected; real textured geometry, retained settings and bounded dependency controls remain visible. Same scoped 9/10 review. This supersedes the running statuses above, but does not waive the frozen regression or independent acceptance.

After the UI runner terminated, the three-format native source-texture/MCP matrix started in session 78646 (`artifacts/r6-shared-source-texture-native-mcp.log`), serially using `npm run check:p37:shared-texture-native`. No pass is claimed for that separate matrix yet.

## Remaining

Inspect all final captures; complete the external reimport/reopen UI lifecycle and matching semantic-tool evidence. Run the relevant full Editor/P15 gates and a frozen `npm run check` before product acceptance. This is automated UI interaction, not independent human observation, independent Copilot game creation or owner acceptance.

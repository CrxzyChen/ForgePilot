# P37 — Model resource and import acceptance

Date: 2026-09-08. Status: P37-01–10 accepted. R6 product delivery is 20/40;
P38–P40 remain open. This phase record aggregates versioned evidence rather
than claiming every historical gate ran against one identical commit.

## Requirement evidence

| Items          | Evidence and scope                                                                                                                                                                                                                         |
| -------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| P37-01         | [Resource authority](P37-01-ACCEPTANCE.md): manifest, source/artifact hashes, settings and provenance.                                                                                                                                     |
| P37-02         | [GLB subset](P37-02-ACCEPTANCE.md): named static parts, UV and base-color texture export/reimport.                                                                                                                                         |
| P37-03         | [Shared resources](P37-03-ACCEPTANCE.md): stable Scene/Prefab bindings, shared updates and private variants.                                                                                                                               |
| P37-04         | [Cross-runtime rendering](P37-04-ACCEPTANCE.md): real static meshes in editor, runtime and native Player.                                                                                                                                  |
| P37-05         | [Recovery](P37-05-ACCEPTANCE.md): missing resources, collision boundaries, cache invalidation and compatibility.                                                                                                                           |
| P37-06–07      | [Import foundation](P37-06-07-ACCEPTANCE.md): external GLB/glTF/OBJ subsets, dependencies, textures, budgets and explicit compatibility reports.                                                                                           |
| P37-08, P37-10 | [Full external matrix](P37-IMPORT-FROZEN-GATE.md): independent-source minimal/complex fixtures, editable overlays, conflict-based reimport, real Electron, native Development/Release packages and failure recovery.                       |
| P37-09         | [MCP inverse acceptance](P37-09-MCP-ROLLBACK-PROGRESS.md): real stdio import/edit/copy/reimport, reviewed exact inverse transactions across all three formats, existing human rollback isolation and actual Electron approval/application. |

The final P37-09 product changes passed `npm run check` with process 66160,
exit 0; log `artifacts/r6-p37-inverse-full-check-v2.log`. That run includes
the added real Electron inverse review, existing regression, native GPU checks,
and actual Studio archive extraction/launch/uninstall preserving user data.
Source capture, failed-environment attempt, artifact hash and limitations are
retained in the item-level evidence. The preceding original complete P37 import
matrix is recorded separately, not falsely attributed to this final run.

## Boundaries

- Static, opaque base-color subsets only; no FBX/.blend, skeleton, animation,
  sculpting or arbitrary imported-mesh topology editing acceptance.
- Developer-controlled protocol/UI fixtures are not independent Copilot work.
  Internal Copilot game creation and A–F human observations are still NOT_RUN.
- The dirty-worktree regression Studio archive is not the P40 clean-source
  release. No user installation was replaced as part of these checks.
- No claim that model-directory refresh, reasoning selection or live Astra /
  medium turn binding is complete; those belong to P38.

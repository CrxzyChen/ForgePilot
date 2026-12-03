# C07 — 独立素材库管理器

Status: IMPLEMENTING. Frozen before implementation, 2026-11-01. Supersedes C06's project-only management and manual per-file approval boundary, not its immutable release, dependency closure, conflict, budget or offline guarantees. Explicit owner request; architectureRevision.currentTask remains N08-09.

## Ownership and boundaries

- Studio owns a user-level registry of multiple library connections. Connecting or disconnecting changes only that registry. No game project is necessary, no library file enters a project's version history merely by connecting.
- Each library owns its identity, metadata, asset catalog, immutable content revisions and independent mutation history. Published payloads are immutable. Metadata edits and archive/restore are separate guarded catalog revisions. File replacement publishes a new content revision. An archived asset stays addressable for explicit version recovery.
- Library deletion is a separate, explicit operation showing the library identity, path and inventory. Recheck identity/inventory at confirmation and move the owned library directory to the OS recycle bin. Refuse unsafe paths, symlinks or foreign contents. A failed removal must not pretend the connection or files were removed. Disconnect never deletes files; delete never touches installed project copies.
- A library accepts static model, material and texture sources without manufacturing a game project. Reuse model import, native inspection and publication. A selected project resource can still be captured through an explicit project-to-library bridge; source project identity is provenance, not ownership of future library revisions.
- Keep C06 release/lock data readable with an explicit versioned reader. New releases allow a non-project source. Never rewrite old immutable manifests or silently accept unsupported resource contracts.
- Only developer-selected releases and their validated dependency closure are materialized in a project. Stable installed primary resource identity survives a library revision whose authoring source identity changed. Other removed/changed dependencies retain reference and local-edit protection.
- Manual Studio imports show one resource-level preview: library/asset/revision, dependencies, size, affected files and conflicts. Confirmation binds that exact prepared plan, project lifetime and before-state hashes. Commit through the existing project transaction/history and support undo/redo; do not run a second importer.
- AI-proposed project changes continue using ChangeSet preview, validation, approval, audit and rollback. Keep the AI command admission guard. Library CRUD is not a project ChangeSet. Manual resource transactions do not loosen AI write authorization or widen the generic ChangeSet file budget.
- Library jobs belong to application/library lifetime. Project capture/install belongs to the current project lifetime. A project switch invalidates pending project work without cancelling unrelated library browsing or edits. Budgets, bounded processing, safe paths, immutable hashes and failure reporting remain mandatory.

## Delivery and acceptance

1. C07-A1: independent registry and library catalog CRUD; multilib identity, relocation/duplicate detection, stale guards, archive/restore, disconnect versus confirmed deletion, failure safety.
2. C07-A2: standalone file authoring and immutable revisions; existing importer/publication/native validation; project export as a bridge; old release compatibility; no synthetic game project.
3. C07-A3: project handoff with exact resource-level preview/confirmation and existing transactional undo/redo; AI ChangeSet remains gated. Verify selected closure, source changes, local conflicts, upgrade/downgrade and cancellation/project switching.
4. C07-A4: Studio manager available on start page and Workbench, optional project actions, multilib browsing/search/preview/history/edit/archive/delete. Verify actual Electron interactions and minimum-size layout. Remove the previous project-only manager and single-root API.
5. C07-A5: real rock/sawmill handoff plus an unrelated unselected asset. Disconnect/remove the library and staging, then build and run the project through ordinary Studio/Player. Record actual case coverage, failures and resource retirement. No stable-60Hz claim or unrelated performance gate.

## Baseline limitations (before change)

C06 requires projectRoot for every worker operation, has one persisted shared-asset-location.json, binds publish revisions to source resource identity, and routes manual import through per-file ChangeSet approval. No project-independent source import, catalog modification/archive or explicit delete-versus-disconnect UI. C06 evidence remains valid only for its original scope. Current user game is not authorized for replacement by this request; functional isolated validation need not terminate it or claim comparable performance.

Cloud Hub, remote authentication/sync, animation/prefab libraries, permanent destructive purge and multiwriter collaboration are outside this delivery. Recycle-bin deletion and immutable history are intentional recovery boundaries.

## Implemented entry points and acceptance

2026-11-01: C07-A1–A5 passed within the scope above. Open **素材库管理器** from the Studio start page, or from the Workbench **资源** panel. No game project is required to create/connect a library, import a static model/texture/material, edit catalog information, publish content revisions or archive/restore an asset. Existing C06 libraries and immutable `/1` releases remain readable; independent imports use explicit `/2` releases with nullable project provenance.

Use **管理库 → 移除连接** to forget a location without changing its files. **删除库** requires an inventory review and the exact library name, rechecks identity and inventory, and moves the whole directory into the operating system recycle bin. Intent, result and failures are recorded under Studio user data. Per-asset deletion uses the library's recoverable archive. No permanent purge is provided.

Open a project only when handing off a selected release. **预览加入项目 / 预览版本切换** shows the selected resource, dependency closure and all project file changes. Confirmation uses the existing project transaction and history, with project-lifetime, workspace-fingerprint and installed-version guards. Cancel, stale previews, local modifications or switching projects cannot silently apply it. AI `asset.library.install` still requires its approved ChangeSet context; no generic approval or file budget was widened. Connections and library edits never enter project history.

Evidence: [acceptance and source bindings](../../../artifacts/independent-asset-manager-20261101/acceptance.json), [report](../../../artifacts/independent-asset-manager-20261101/REPORT.md). New ownership/failure cases 18/18, retained resource/AI ChangeSet regressions 20/20, real rock/sawmill delivery cases 7/7, actual Electron interactions 15/15, plus 960×640 layout at DPR 1 and 1.5. Ordinary Player and Studio ran with the library and import staging removed; Player also ran with the project source hidden. Both rendered the selected models and released audio, renderer, window and worker on exit. The normal development build is byte-identical to the verified candidate across 151 JS/CSS/HTML artifacts. No game-performance or stable-60Hz qualification is inferred.

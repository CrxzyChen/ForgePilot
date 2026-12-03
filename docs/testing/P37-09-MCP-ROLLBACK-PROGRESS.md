# P37-09 — Reviewed MCP inverse transactions

Date: 2026-09-08. Status: P37-09 accepted after targeted and full regression.
P35–P37 are complete: 20/40 product items. P38–P40 and independent human
acceptance remain open. Earlier pending notes below are chronological evidence.

## Final verification

- Three-format matrix process 41369 exited 0. GLB, glTF and OBJ all report
  `rollbackTransport: mcp-approved-inverse-changeset`, `exactUndo: true`, unchanged
  shared/copy behavior, manual colliders and Prefab references. The glTF fixture
  is `artifacts/r6-mcp-test-temp/forgepilot-shared-reimport-gltf-KipP3b/projects/game`;
  OBJ is `artifacts/r6-mcp-test-temp/forgepilot-shared-reimport-obj-00wgEl/projects/game`.
- P32 rollback isolation passed in `artifacts/r6-p37-inverse-p32-isolation.log`,
  including restart/stored bytes, duplicate rejection and protection of later
  human edits. Format and Codex protocol gates passed; bundled Codex 0.152.1
  matched all 701 generated bindings. These do not prove live model availability.
- `npm run check` process 77808 failed before the new UI check: sandboxed
  Electron GPU startup exited `-1073741515`, followed by `ERR_ABORTED` page load.
  Retained `artifacts/r6-p37-inverse-full-check.log` is failed evidence, not a pass.
  Same-source shell retry in the reviewed Windows execution environment passed
  (`artifacts/r6-p37-inverse-shell-retry.log`).
- Full same-source `npm run check` process **66160 exited 0** in that environment.
  Log: `artifacts/r6-p37-inverse-full-check-v2.log`. Includes environment/protocol,
  UI contract, format/lint/types, P14–P19, Tank enablers and P20 release checks.
- Real Electron inverse review passed at 960x640/150%. Evidence:
  `artifacts/p32-review-feedback-ui-2cBXAY/summary.json` and
  `inverse-review-960-150.png` (visually reviewed). File-link/button fonts are
  9.5/9px, no native/light button or horizontal overflow. Actual renderer IPC
  approval and application restored only the owned file, preserving human bytes.
  The recovery banner is from the deliberate existing renderer-crash test.
- Studio archive SHA-256:
  `534cb880e2c7c35ec75e6e8879fbe05fd85f258f4aec0881a965c70830d348c1`.
  Real extraction/clean-install, portable uninstall and user-data preservation
  passed. This dirty-worktree regression package is **not** P40 clean-source
  release acceptance and has not replaced the user's installed Studio.

Immediately after the passing run, before these acceptance/board edits, source
capture reported commit `36427446f7a737f517ee94343c5bbc423fbce5b1`, tree
`af8ca765a9d08168c72ad6026dc34e8c59c591de`, dirty=true, 1633 files,
content SHA-256 `a80eff5638afd90ca0c996d2bacfde531b4dfffee6dac105121d07fe8d063a23`,
status SHA-256 `8c826f24e9947c4e9ae666f7b255e9be641ca101632350f62312a4a72f2b5864`.
This is an after-run source capture, not an invented pre/post identical snapshot.
No product source changed between the failed run, environment retry and pass.

## Implemented boundary

`change.propose_rollback` accepts an exact ChangeSet ID, its proposal hash, and
a summary. It emits a new awaiting-approval ChangeSet with inverse file diffs.
It does not apply files, approve itself, or use global history undo. Existing
Studio review/approval and `change.apply` apply the new ID. Original records
remain historical, with the inverse target recorded in the semantic operation.
Redo is the reviewed inverse of an applied inverse.

Human rollback and MCP inverse materialization share the same original-byte,
hash, status and intervening-write checks. Atomic application continues through
the shared registry file transaction. The internal inverse operation cannot be
submitted through ordinary `change.propose`, mixed with arbitrary operations,
or used to bypass the approval path. Unrelated source changes made before the
proposal are preserved; changes after proposal invalidate its base fingerprint.

## Targeted evidence

`node scripts/check-p37-mcp-rollback.ts` passed (process 92110): real stdio MCP
proposal/apply; rejected missing approval, stale target hash, ordinary-proposal
bypass, conflicting later file write, and duplicate apply; exact delete/redo
preserved unrelated human bytes and recorded both inverse transactions in audit.
Fixture: `artifacts/r6-mcp-test-temp/p37-mcp-rollback-undJ7f/project`.

The GLB/glTF/OBJ source-texture lifecycle test now invokes actual MCP inverse
proposals and approved application for publication and reimport rollback,
instead of calling the service directly from its controller. The controller
still represents Studio approval; these tests do not represent an independent
Copilot authoring session or production-account model verification.

GLB completed with `result: passed` in `artifacts/r6-p37-mcp-inverse-glb.log`:
actual MCP import/create/edit/duplicate/reimport and approved inverse rollback
preserved two shared instances, one independent copy, Prefab references, manual
colliders and five-tick behavior. Fixture:
`artifacts/r6-mcp-test-temp/forgepilot-shared-reimport-glb-Q6TMP9/projects/game`.
This run is protocol/lifecycle-only (`nativeGpu: false`, no game packages); the
earlier native/package matrix is separate evidence, not re-labelled as this run.

`check:studio-ui-contract` and lint passed (process 37199); logs:
`artifacts/r6-p37-inverse-ui-contract.log` and
`artifacts/r6-p37-inverse-lint.log`.
The real Electron review gate now additionally checks the inverse proposal card
at 960x640/150%, approves and applies through the renderer/preload/IPC, and
asserts exact owned-file restoration with unrelated human work preserved.
It has not yet run; it will execute as part of `npm run check`'s P15 quality gate.

Pending results: `artifacts/r6-p37-mcp-inverse-{gltf,obj}.log`, P32 isolation
regression and full `npm run check` including the real Electron review gate.
Reproducible gate: `npm run check:p37:mcp-rollback`.

## Copilot test configuration

The owner specified Astra / medium for subsequent Studio internal Copilot
verification. This preference is recorded in the R6 Copilot-model contract;
availability and actual turn binding remain unverified, not inferred from this
stdio protocol fixture.

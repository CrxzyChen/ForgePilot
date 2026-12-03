## Undo an exact change

Read the applied transaction with `change.read({id})`. Call
`change.propose_rollback({id, expectedProposalHash, summary})` using that record's
`proposalHash`. This previews a new inverse ChangeSet, without changing model
files. Review its diff, use the configured Studio approval path, and call
`change.apply` with the **new** ChangeSet ID. Approval of the original edit does
not authorize its inverse. The inverse restores only that transaction's owned
files and rejects later edits to them; do not resolve a conflict by overwriting
files or calling global Undo. Unrelated human changes remain intact.

The original transaction remains historical; the inverse records its target in
its operation. To redo, propose an inverse of the applied inverse. Re-query the
model and published resource after undo. If reimport and publication were
separate transactions, undo publication before reimport, inspecting each diff.

## Reimport and publish separately

Use `model.import.preview_reimport` for a new staged source revision. Review the compatibility report and identity conflicts. Resolve ambiguous mappings only using evidence from the old/new structure; do not pair by display-name similarity or array position. When ready, propose `model.import.reimport` with the preview's `report.snapshotHash` as `expectedSnapshotHash`. Local additions and unambiguous edits should survive; verify them and the resource ID after applying. Unsupported inputs must remain explicit failures.

An overlay edit does not update the published game artifact. Call `model.resource.query` with the import descriptor path and resource ID, then `model.resource.references`. Require a complete reference scan and review affected instances. Propose `model.resource.publish` with the current source/manifest/artifact hashes and reference revision. Use null only where the query reports no existing artifact. Do not invent hashes.

Bind a ready resource through `model.resource.bind` to an existing `render:mesh3d` component using the queried resource hashes and current scene hash. Preserve object/component IDs, scripts, colliders and Prefab overrides. Verify the running scene and requested game packages; never label a preview-only result as a finished game.

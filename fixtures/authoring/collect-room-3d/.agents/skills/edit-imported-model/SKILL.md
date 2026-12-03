---
name: edit-imported-model
description: Edit an existing imported static model in ForgePilot, including local parametric additions, material textures, reimport and resource publication. Not for sculpting, skeletons or arbitrary mesh topology edits.
---

# Edit an imported model

The authority is the project-owned original/dependency snapshots, import descriptor, stable mapping and declarative overrides. Do not overwrite those files directly or treat the exported GLB as the editable source. Imported meshes do not recover their original modeling parameters.

Read only the reference relevant to the current operation:

- Imported structure, local additions and material edits: [editing](references/editing.md).
- Publishing, binding, reimport or exact undo: [resources](references/resources.md).

Discover the installed tool schema before using an operation. Inspect a complete proposal and apply within existing task authorization and the effective tool approval policy; an actual permission gate still applies. Continue authorized editing and verification without requesting a second approval merely for a proposal status.

For a local edit, verify the changed geometry or appearance at the current source revision. Publishing and standalone validation apply when updating game consumers or delivering a game resource, not automatically to every preview edit. Preserve project art direction and custom instructions when migrating these notes.

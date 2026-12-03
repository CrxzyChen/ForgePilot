---
name: author-static-model
description: Create, observe and revise static parametric and control-mesh model resources in ForgePilot through shared engine tools. Use for props, buildings and static character surfaces, not sculpting or skeletal animation.
---

# Author a static model

Model Recipe files under `models/*.model.json` are authoritative. GLB is a derived game asset, not the editable recipe. Keep existing stable model, part, material and resource IDs when revising a model.

Read only the reference relevant to the current operation:

- Creating recipes or changing geometry: [geometry](references/geometry.md).
- Materials, textures and channel-specific behavior: [materials](references/materials.md).
- Layered ground surfaces and deterministic vegetation placement: [landscape](references/landscape.md).
- Camera, lighting or diagnostic observations: [observation](references/observation.md).
- Publishing, binding, reimport or exact undo: [resources](references/resources.md).

Discover the installed tool schema before using an operation. Inspect a complete proposal and apply within existing task authorization and the effective tool approval policy; an actual permission gate still applies. Continue authorized editing and verification without requesting a second approval merely for a proposal status.

For a local edit, verify the changed geometry or appearance at the current source revision. Publishing and standalone validation apply when updating game consumers or delivering a game resource, not automatically to every preview edit. Preserve project art direction and custom instructions when migrating these notes.

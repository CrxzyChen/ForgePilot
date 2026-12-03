---
name: model-art-direction
description: Establish or apply project-specific visual direction when creating or revising static 3D game models and their materials in ForgePilot. Not for the Studio interface or an unrelated asset style.
---

# Model art direction

Read [the project model style guide](references/STYLE_GUIDE.md) and the relevant existing assets before choosing silhouettes, proportions, colors or material detail. Preserve the user's explicit brief and any existing project art-direction instructions. An unspecified field is not permission to impose a genre or reuse Studio's blue-black UI palette.

For unspecified choices, state a task-appropriate working assumption and proceed when it does not materially change the brief; clarify only choices that would change the intended result. Record agreed reusable decisions in the guide through the normal project ChangeSet workflow, without replacing unrelated rules. Asset-specific exceptions belong with that asset's brief rather than becoming global style requirements.

Use `model.describe` to learn supported geometry and material fields. Follow `author-static-model` for recipes or `edit-imported-model` for imported meshes. Keep world dimensions in meters and stable part/material IDs; a visual change does not implicitly authorize changing gameplay collision or behavior.

Inspect current-source `model.observe` images from all returned views and the structured geometry diagnostics. Check silhouette readability at the intended game camera distance, material contrast and consistency with the brief. Report unsupported materials or operations rather than silently degrading them. Publication and game-runtime verification remain separate from visual approval; use the resource workflow described in the relevant modeling skill and `author-prefab-resource` for shared instances and provenance.

External images, textures or generation requests must use the configured asset tools and approval policy. Style references are not authorization to download arbitrary resources, spend money or change provider credentials. Preserve provenance and rights information.

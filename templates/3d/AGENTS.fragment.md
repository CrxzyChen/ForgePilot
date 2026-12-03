## 3D authoring rules

- Use Transform3D, Camera3D, Mesh, Material, Light, and Collider registrations from the 3D capability.
- Keep simulation independent from frame rate, viewport size, renderer handles, and physical key codes.
- Treat meshes, materials, and textures as referenced resources with stable semantic IDs.
- For parametric game props and buildings, use `.agents/skills/author-static-model/SKILL.md`; for imported models, use `.agents/skills/edit-imported-model/SKILL.md`.
- For reference-driven props, buildings and environment assets, use `.agents/skills/refine-static-assets/SKILL.md`: inspect supplementary views, compare camera-matched overlays and revise editable controls. This experience does not include character modeling recipes.
- Use `model.observe` with the current source revision for actual model images. Observation is read-only and does not publish a game resource.
- Read `.agents/skills/model-art-direction/SKILL.md` and its editable style guide for model appearance. No fixed game art style is imposed by Studio.
- Use `.agents/skills/author-prefab-resource/SKILL.md` for shared instances, generated assets and provenance; model publication and game validation are distinct steps.

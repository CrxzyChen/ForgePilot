# R7 explicit sphere shading

Authoring observations exposed flat triangle normals in
the sphere generator. Recipe 1.1 sphere geometry now accepts optional
`shading: "flat" | "smooth"`; omission keeps legacy flat shading unchanged.
Recipe 1.0 rejects the new property until explicit migration. Existing
`part.update` and live `model.describe` provide the shared command/schema path.

Smooth mode uses local radial normals transformed with the cofactor matrix
(inverse transpose up to a positive scalar for the permitted positive scales).
This handles nonuniform scale and composed transforms without changing positions,
UV seams, indices, triangle budgets or silhouette. Zero/nonfinite normal results
fail rather than silently generating invalid normals. No renderer-specific
normal override or binary authoring source is introduced.

`scripts/check-p42-sphere-shading.ts --gpu` passes in
`artifacts/p42-sphere-shading-LwD0WZ`: schema/parser migration and invalid values,
shared part.update, omitted-versus-explicit-flat equivalence, analytic ellipsoid
normals, coincident seam/pole normals, exact geometry/UV identity, GLB strict
reimport normal retention, and real native flat/smooth images. Both images were
inspected: surface faceting is removed, while the low-resolution silhouette is
unchanged. Typecheck, affected lint and Electron build pass.

The project-template `author-static-model` Skill now explains live schema
discovery, explicit 1.1 migration, complete sphere geometry updates and the
distinction between smooth normals, tessellated silhouette and eye/socket fit.
Skill validation passes. Production template composition checks pass for source
and relocated templates across all three presets in
`artifacts/p38-project-knowledge-hyD0Mt`; these verify exact shipped Skill content,
not a real Copilot turn. Focused non-GPU sphere checks also pass in
`artifacts/p42-sphere-shading-trgPmC`; existing GPU evidence above is reused.
Existing project-customized Skills were not overwritten.

An external authoring study exercised the shared ChangeSet path. Its character-specific visual review is maintained with that project.

Not yet claimed: dedicated native Inspector toggle, all-consumer screenshot
parity, broad parent-shear regression, or completed character eye geometry.

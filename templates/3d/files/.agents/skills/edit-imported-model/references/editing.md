## Edit through shared commands

Read `model.import.query` for the current `importId`, `descriptorHash`, semantic node/material IDs and `localParametric` metadata. Discover operation shapes from `model.import.preview_edit`; its input is also the input of the `model.import.edit` command inside `change.propose`. Use the returned descriptor hash as `expectedDescriptorHash`. Apply through the configured ChangeSet approval path; cancel or roll back through that same path. A changed revision requires a fresh query and a reviewed new proposal, not a blind retry.

- Existing nodes support naming, transforms, subtree copy/delete/group. Transform rotations are normalized quaternions, positions are meters, and scale is nonzero. Copy needs fresh semantic IDs for the complete subtree; do not use renderer or array-index handles.
- Add a local part with `node.add-parametric`, a fresh `part:` ID, and `value` containing `name`, `parentId` (an existing node ID or null), `materialId` (existing material), `geometry`, and `parameters`.
- The geometry uses the Model Recipe grammar returned by `model.describe`. For example, a box can use `{"kind":"box","size":[{"parameter":"parameter:width"},1,1]}` with `parameters: [{"id":"parameter:width","value":2}]`. Parameters are scoped to this added part. Plane, sphere, cylinder and extrusion use their documented geometry fields.
- Change a local part with `node.geometry` and `value: {geometry, parameters}`. Copy the current geometry when changing only parameter values. This operation is valid only for nodes with `localParametric`; explain the limitation for an external mesh instead of pretending to edit hidden parameters. Existing `node.transform` operations place the part under its parent.
- For `material.texture`, use a ready PNG/JPEG asset ID and its exact current manifest SHA-256, or null to remove the texture. Optional `channel` is `baseColorTexture` (the default), `emissiveTexture`, `normalTexture`, `metallicRoughnessTexture` or `occlusionTexture`; only that channel changes. UV0 is required. The command owns an immutable image snapshot: changing the original project image later does not silently retarget this model, including after a compatible reimport. Preserve image and model license/provenance separately.
- Normal textures use tangent-space linear RGB, ignoring alpha. Replacement preserves sampler and strength. `material.normal-scale {id,value}` adjusts finite strength 0–4 on an assigned normal texture (1 original, 0 off). Strict GLB/glTF import preserves authored tangents; missing tangents are prepared from valid normals/UV0 with MikkTSpace. Missing or degenerate UVs fail, not silently flatten. Inspect surface direction at the same camera/light; normal maps do not repair topology or change silhouette. Do not select base-color-only conversion when retaining these channels matters.
- Use `material.emissive` with the queried material ID and `value: [r,g,b]` (finite linear RGB, each 0–1) to set emission. The emissive texture is decoded from sRGB and multiplied by this factor; a zero factor remains dark. Its alpha does not control cutout, which still uses base-color alpha. Emission does not imply bloom or lighting other objects. This is separate from `material.color`; do not change base color just to adjust emission.

After applying, query again and inspect the reconstructed preview. A passing command alone does not prove appearance, gameplay or a portable package.

For transparency, discover `material.alpha` in the installed tools, then use
`{id,value:{alphaMode:"OPAQUE"|"MASK"|"BLEND",alphaCutoff?}}` with a queried
material ID. Cutoff is MASK-only, finite [0,1], default 0.5; switching away from
MASK removes it. Mode changes preserve stored factor alpha, which OPAQUE ignores.
After enabling MASK or BLEND, `material.color {id,value:[r,g,b,a]}` accepts alpha
in [0,1], including zero. Base-color texture alpha multiplies it; emission and AO
alpha do not. These are descriptor overrides, not edits to original model bytes.

Use MASK for cutout hair/cloth silhouettes and BLEND for translucent layers.
BLEND uses linear compositing and primitive-center depth sorting, not refraction
or order-independent transparency. Intersections and self-overlap can sort
incorrectly; double-sided closed surfaces may accumulate opacity. BLEND does not
cast opaque shadows and rejects positive-width outline. Preserve the requested
appearance when reporting these limits rather than silently dropping channels.
Compare multiple views and overlapping layers before publishing. Strict import
and compatible reimport retain the mode and alpha; re-query and observe after
reimport or rollback, then republish separately for scene/game consumers.

For scalar PBR, use `material.pbr` with the queried material ID and
`value:{metallic:1,roughness:0.3}` (finite [0,1]); enabling removes Toon.
`value:null` removes PBR and its metallic/roughness texture and restores legacy factors.
Edits are descriptor overrides, retained across compatible reimports; original
model bytes remain unchanged. Inspect the same light/camera before and after.
For a metallic/roughness map, use `material.texture` with
`channel:"metallicRoughnessTexture"` and the same verified `{resourceId,sha256}`
image snapshot contract. Enable PBR first; UV0 is required. Linear G multiplies
roughness, B multiplies metallic, R/A are ignored. Replacement retains sampler;
null removes only the texture. Current PBR has no environment reflection.
Do not treat a dark metal surface as proof of broken geometry or fix
it by adding emission. Query installed tools before using this operation.

For AO, use `material.texture` with `channel:"occlusionTexture"` and the same
verified image snapshot contract. Replacement preserves sampler and strength,
including zero; a newly assigned channel defaults to strength one. On an assigned
map, `material.occlusion-strength {id,value}` accepts finite [0,1]. Null texture
removes the map, after which a strength-only edit is invalid. Strict import and
compatible reimport retain AO; base-color-only conversion explicitly discards it.
AO reads linear red on UV0 (white neutral, black occluded), ignores G/B/alpha,
and multiplies only ambient fill by `1-strength+strength*red`. Direct light and
emission stay unchanged. Compare strength zero and one under identical nonzero
ambient lighting; do not use AO to conceal geometry or missing reflections.

For actual images, call `model.observe({path, expectedSourceHash})` with the canonical import descriptor path and current `descriptorHash`. The returned front/side/oblique PNGs are perspective views, bound to the descriptor, build, camera and image hashes. Inspect proportions, materials and the edited parts, not just the geometry report. Observation reconstructs the current overrides without publishing resources. A stale dependency requires a fresh query; a cancelled or failed observation supplies no valid image. Do not use old frames to approve a newer edit.

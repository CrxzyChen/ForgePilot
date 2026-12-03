## Reusable materials and textures

For native dynamic water, read [water material /1](water.md) after checking the
installed schema. Native observation/game rendering and the WebGL editor viewport
have distinct support; do not present static editor shading as water acceptance.

Check `model.describe` for material contracts. A material source lives at `assets/materials/*.material.json` and has a stable `materialId`; it is registered in the asset manifest. Use `material.query({path})` for current source/manifest hashes. Preview `material.create` or `material.edit` with `{path,material,expectedSourceHash,expectedManifestHash}` through `model.preview`, then the ordinary ChangeSet workflow. Creation uses a null source hash. Do not register files by hand or rewrite credentials.

Material sources currently use schema `1.0.0`; recipe `1.1.0` is a different
document version. Discover each contract separately instead of copying versions.

For generated textures, first read `asset.provider_health` and
`asset.estimate({kind:"image"})`. Use the configured capability route rather than
inventing credentials or hard-coding a provider/model. Within the user's spending
and upload authorization, call `asset.generate` with a channel-specific prompt
and safe lowercase PNG output name. Describe the target material, surface/UV
layout and required channel semantics; an illustration is not a reliable normal,
AO or packed metallic/roughness map. Missing geometry information requires a
reference or a documented limitation, not a claim of accurate baking.

Track the returned job with `asset.job_list`; use `asset.inspect_candidate` for
candidate media, and `asset.recommend` for an evidence-backed recommendation.
Recommendation does not select or import. Let Studio's configured candidate
review and ChangeSet approval path complete; only then use `asset.inspect` on
the imported asset ID. Never use job/candidate IDs as texture resource IDs or
fabricate provenance to skip review. Existing queued jobs use `asset.resume`;
inspect failures before a paid retry instead of submitting duplicates. A local
test-only SVG candidate is not a supported PNG/JPEG model texture.

Preview a material edit with the imported resource ID and fresh source/manifest
hashes, apply through the shared policy, then observe the saved model and rebuild
affected published resources. Material editor primitive/project previews are
disposable views, not formal slot bindings. To undo several dependent changes,
review inverses from newest to oldest; an older image import cannot overwrite a
manifest changed by later material publication. Report conflicts instead of
removing newer user changes.

Bind a recipe 1.1 material slot to `sourceMaterialId` using `material.set`; keep the slot ID. Shared source channels override embedded channels. Editing a shared material affects all consumers: inspect references and rebuild stale published resources. Missing or changed dependencies must fail, not fall back silently. To detach while preserving appearance, copy the resolved source channels into the local slot and remove its source binding.

Available channels include RGBA base color, a registered PNG/JPEG `baseColorTexture:{resourceId}`, `doubleSided`, and explicit `alphaMode:"OPAQUE"|"MASK"|"BLEND"`. Check the installed schema before using BLEND; RGBA storage alone does not enable transparency. OPAQUE ignores alpha. MASK uses factor-alpha × texture-alpha and a MASK-only `alphaCutoff` in [0,1] (default 0.5), discarding lower values and writing opaque surviving texels. Prefer MASK for hair-card cutouts and crisp clothing silhouettes; use BLEND for genuinely translucent layers. Remove `alphaCutoff` when leaving MASK. Image generation produces an image resource, not automatic UV alignment; map, bind, observe and iterate it explicitly.

BLEND composites in linear color, tests opaque depth without writing depth, and sorts primitive centers back-to-front. It is not refraction or order-independent transparency: intersections, coplanar layers and self-overlap can sort incorrectly, and double-sided closed surfaces can accumulate opacity. BLEND surfaces do not cast opaque shadows; positive-width outline with BLEND is rejected. Do not silently remove an intended outline or switch the requested appearance to MASK to pass validation. Inspect front, side and oblique views, including overlapping garment layers, using identical lighting across revisions. Check zero and partial alpha when diagnosing coverage; do not declare a vanished alpha-zero surface missing geometry. After publishing, inspect the scene and packaged Player as well as the model preview.

When advertised by the installed schema, recipe 1.1 and shared material sources also accept:

- `pbr:{metallic:1,roughness:0.3}`, both finite [0,1], mutually exclusive with `toon`. Remove the other mode when switching; omit `pbr` for legacy diffuse. This is direct-light metallic/roughness shading, not full environment lighting. Metal can be dark away from highlights because environment reflection is not implemented. Do not fake reflection by increasing emission. Factors export to standard glTF fields with a versioned ForgePilot shading marker; strict reimport retains them. Optional `metallicRoughnessTexture:{resourceId}` requires PBR and UV0: linear G multiplies roughness, B multiplies metallic, R/A are ignored. Use a material data map, not the color illustration; omit the texture when disabling PBR. Preserve these fields when copying or detaching a shared material.

- `toon:{threshold:0.5,softness:0.05,shadowColor:[0.35,0.3,0.45],bands:4}`. Threshold/softness and linear shadow RGB are [0,1], bands is integer 2–8 (default 2). High softness blends bands; shifted thresholds can hide bands. Toon shading does not create cast shadows.
- `outline:{width:0.01,color:[0.01,0.01,0.01]}`. Width [0,1] is in model units before transforms, not pixels. A derived inverted hull uses separate seam-smoothed expansion normals without replacing surface lighting normals. Width zero/omission disables it. Inspect thin hair/clothing for self-overlap; open boundaries and texture-internal alpha islands are not guaranteed contours. GLB stores a ForgePilot extra that generic viewers may ignore.
- `emissiveFactor:[0.2,0.4,0.1]`, linear RGB [0,1], defaults to zero. Optional `emissiveTexture:{resourceId:"image:emission"}` references a ready PNG/JPEG and multiplies this factor by its sRGB-decoded RGB on UV0. Its alpha is ignored; only base-color alpha drives MASK. Factor zero remains dark even with a texture. These use standard GLB emissive fields, not bloom or illumination of nearby objects. Do not compensate for broken face topology by raising emission.
- `normalTexture:{resourceId:"image:surface-normal",scale:1}` references a ready PNG/JPEG tangent-space normal map. RGB is linear data, not color; alpha is ignored. Scale is 0–4, default 1; zero disables the effect. UV0 must be complete and nondegenerate. Build and preview workers generate MikkTSpace tangents without replacing the editable cage; do not hand-author runtime buffers. Published GLB contains standard normalTexture and TANGENT fields.
- `occlusionTexture:{resourceId:"image:surface-ao",strength:1}` uses a ready PNG/JPEG on UV0. Linear red controls ambient occlusion; G/B/alpha are ignored. Strength is [0,1], default 1, and zero disables it. White is neutral, black removes ambient contribution at full strength. It affects only ambient fill, not direct light, emission or alpha coverage, and works with diffuse, Toon and PBR. Preserve zero when replacing textures or copying shared materials. Remove the channel to detach it. An illustration is not an AO map; compare zero/full strength with identical camera and nonzero ambient fill. AO cannot repair silhouette, replace cast shadows or supply environment reflections.

Normal maps affect lighting, not silhouette, topology or cast shadows. Use them for surface detail after proportions and continuous geometry are satisfactory, not to conceal disconnected shoulders or unfinished clothing. A colored illustration is not automatically a valid normal map. If its direction is uncertain, observe a neutral map and strength zero with the same camera/light, then compare directional detail. Flat tangent-space normal RGB is approximately [128,128,255]. Diagnose UV/cage errors rather than retrying identical failed builds; failed preparation preserves the last valid resource. Strict GLB/glTF import now retains normal maps; use the edit-imported-model skill for its snapshot-based image and strength overrides, rather than fabricating recipe slots. Do not choose a lossy import conversion when the task requires retaining these channels.

Preserve these fields when copying/detaching shared materials. Compare the same camera/light before and after material changes, then republish and verify the scene and packaged Player; a slot update alone does not refresh a published artifact.

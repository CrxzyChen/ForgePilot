## Observe the actual result

When advertised, add `diagnostic:"uv-checker"` to `model.observe` to inspect
texel-density distortion using a 16-cell repeating UV0 checker. This changes only
the private observation GLB: emission replaces shading, and surfaces become opaque
and double-sided. Model/UV/material sources and the asset manifest stay unchanged.
All primitives need UV0. Compare the same views before/after UV edits, then omit
the diagnostic to check normal appearance. A checker cannot alone establish that
islands do not overlap, or validate alpha, lighting or generated texture quality.
Changing diagnostic mode requires a new observation, not retrying an old job.

After applying, query again and call `model.observe({path, expectedSourceHash: sourceHash})`. It returns real front, side and oblique PNG views plus model/part IDs, source and image hashes, camera and build-version bindings. All three currently use perspective projection. Compare silhouettes, proportions, placement and materials with the requested result; geometry JSON and a successful tool call alone do not establish visual quality.

When the installed tool schema supports it, request `views` with 1–5 distinct names from `front`, `side`, `perspective`, `back`, `left-perspective`. Use optional `focus:{center:[x,y,z],radius:r}` to frame a model-space region in meters, for example a face or shoulder. Derive its center/radius from the actual model, not a fixed character height. Whole-body images can hide facial grooves and small intersections; inspect relevant closeups before accepting those surfaces. Focus changes the camera, not the source geometry, and does not isolate or hide other parts.

Optional `lighting:{direction:[x,y,z],color:[r,g,b],intensity}` configures the existing single directional light. Direction components are [-1,1] and nonzero as a vector; RGB is [0,1], intensity [0,8]. Use suitable back lighting when checking back surfaces, and retain identical camera/focus/light settings when comparing revisions. Omitted settings retain the default views/light. Changed observation settings require a new job, not a retry of an existing Goal observation.

When advertised, `lighting.ambientIntensity` controls constant fill in [0,1], default 0.22. Set both it and `intensity` to zero to isolate emission; ordinary diffuse/Toon/PBR surfaces should become black, while emission remains. This fill is tinted by the existing light color for linear materials, not an HDR environment or reflection source. Keep white light when isolating material response. The setting belongs to observation bindings and does not save scene lighting; do not compensate for missing environment reflections by arbitrarily brightening fill.

When the installed observation schema includes it, add `lighting.shadow:{version:1,center:[x,y,z],radius:r,resolution:1024,bias:0.002}` for experimental cast shadows. Center, radius and bias use world meters; radius is 0.001–100000, bias 0–0.05, resolution is 256/512/1024/2048. Fit the volume to actual casters and receivers; changing camera focus does not change it. Omit `shadow` to disable it. Settings are included in image bindings and retry identity. Compare enabled/disabled images to distinguish cast shadows from Toon bands or normal-map lighting. Avoid hiding acne with arbitrarily large bias, which detaches contact shadows. This is bounded single-light direct illumination, not AO or environment lighting; actual character/hair quality still needs observation. Saving an observation setting does not configure a game scene; use `scene.light.shadow` for that.

The observer refuses stale sources and dependencies. Re-query before retrying a stale observation; an unavailable GPU, timeout or cancellation is not a valid blank preview. `MODEL_OBSERVATION_BUSY` means two observations are active in that server process; finish or cancel current work before retrying. Do not repeatedly start identical observations. A cancelled request returns no images.

For an imported model, use the `edit-imported-model` skill instead of inventing recipe parameters for its mesh. Its canonical import descriptor path and `descriptorHash` can be passed to the same `model.observe` fields.

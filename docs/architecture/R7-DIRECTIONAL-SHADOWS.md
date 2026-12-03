# R7 directional shadow implementation

Status: experimental single-directional-light shadow chain is wired through
scene authoring/Inspector, observation/MCP, WebGL/native rendering and local ZIP.
Targeted GLB, MASK and oblique-camera parity passes. Curved-character quality,
independent-machine verification and broader lighting remain unproven.
This does not close P44-03 or replace character visual acceptance.

## Intended vertical slice

### Smooth editable receiver evidence

`artifacts/p44-shadow-native-MbIXmi` passes eight native/editor cases using an
editable closed control cage with production level-3 subdivision (768 triangles)
and smooth normals. The check locates the receiver by semantic part ID, asserts
subdivision density and varying vertex normals, rather than mistaking a flat-normal
sphere or the sorted caster mesh for a smooth receiver. The earlier sphere fixture
is not evidence of smooth shading.

Opaque shadows affect 14,114 / 14,110 pixels (native/editor); MASK reduces this to
7,270 / 7,266. With the caster removed, only 17 / 18 pixels darken by more than ten
red levels, below the explicit 50-pixel acne bound, not zero artefacts. Across eight
cases the worst mean RGB error is 0.08675/255, bad-channel ratio 0.004307 and coverage
mismatch 0.006135. The prior identical smooth native capture was visually inspected.
This establishes a synthetic smooth-surface regression, not facial art direction,
hair self-shadowing, environment lighting or final character acceptance.

### Packaged-runtime evidence

`check-p44-shadow-package.ts` creates an isolated copy of the synthetic observation
project, publishes its editable model as a resource, binds it to a scene, configures
camera/light/shadow through reviewed commands and builds a release ZIP. Evidence
`artifacts/p44-shadow-package-2IWMCY` passes archive hash/path checks and runs the
actual bundled executable after fresh extraction. Extracted and output-directory
frames are byte-identical. Removing shadow settings through the same command and
rebuilding changes 22,627 pixels by over 20 red levels in the expected direction.
The extracted frame was inspected. This is local packaged GPU evidence, not an
independent-machine test or a completed character project. TypeScript and affected
lint pass; no private project or external model provider was used.

### Native receiver integration evidence

### Scene projection and editor consumption

Extended real-GLB native/editor evidence: `p44-shadow-native-dxixDi` now covers
10 cases, including MASK cutouts and official perspective/oblique observations.
The decoded PNG is embedded in the exported GLB and loaded by both consumers.
Front-view MASK shadow area must remain substantial but below 85% of the opaque
case, proving transparent texels do not cast the full opaque shape. The masked
oblique native capture was inspected. Worst covered-fragment mean RGB error is
0.03346, bad ratio 0.002367, and silhouette coverage mismatch 0.002857.

Test corrections are explicit: editor orbit pitch is elevation rather than the
observation quaternion's Euler pitch, so test camera parameters are now derived
from the authoritative camera position. Oblique views also exposed intentionally
different clear backgrounds (transparent editor versus opaque Player); comparisons
now cover fully occupied fragments and separately assert silhouette coverage below
1%. The existing material thresholds remain 1.5 mean / 2% bad. This is not a claim
of matching composited background pixels. Curved hair and packaged shadows remain
unverified; no character delivery count is incremented.

Observation ownership/retry now validates and deep-copies the request before
creating a job, preventing invalid settings from leaving an unreadable record.
`check-p38-observation-goal.ts` proves shadow settings survive persistence and retry,
changed bias/removed shadows cannot reuse the old observation, invalid radius
creates no job, and the normal failure/ownership/cancellation behavior remains.
Evidence: `<user-home>/AppData/Local/Temp/p38-observation-goal-qAdwya`.

Actual shared observation preparation/capture plus source and bundled MCP passes
in `artifacts/p44-shadow-observation-hGxE7u` via
`check-p44-shadow-observation-mcp.ts`: same PNG hash, observation identity and
lighting/shadow metadata from all three paths, real progress callbacks and
unchanged source file. No external model/provider calls. The fixture is a pair
of boxes; it does not establish hair/character visual completion.

Integrated Workbench evidence is now `p36-model-document-ui-2Myknv`, run by
`check-p44-shadow-workbench.ts` on an isolated project with real IPC, not fake
ChangeSets. It caught and fixed missing scene-document reload after apply/rollback;
refreshing only the workspace summary had left Inspector/viewport state stale.
The form is keyed by scene/object/component identity. The test verifies preview
without writes, approval/save, selecting another object and returning to the saved
state, disable and exact settings restoration by rollback. This light-only scene
does not prove rendered shadow pixel changes; separate GLB GPU evidence covers that.

960×640 and 150% captures were inspected. Bounds checks allow one CSS pixel for
integer `innerHeight` versus fractional zoomed DOMRect (observed 0.33 px); horizontal
overflow and font-size assertions remain. Existing overall shell crowding at 150%
is not claimed repaired. Visual review: hierarchy 1, surfaces 2, typography 2,
states 2, finish 1 = 8/10; this is not character visual acceptance or full shell QA.
Studio was rebuilt; the user's running project/client was not restarted.

Inspector now includes `DirectionalShadowEditor` for a selected directional-light
component. Draft fields use existing compact component rows, with explicit dark
select/checkbox, focus, disabled, validation and status typography. It proposes
the same `scene.light.shadow` command, confirms via ChangeSets and supports reject
and rollback. Draft changes do not write; revision-changed drafts require reset.

`p44-shadow-editor-Gtn4l3` is real hidden/offscreen Electron component evidence at
960×640 and zoom 1/1.5, using fake IPC; actual command/MCP transactions are covered
separately by `p44-shadow-authoring-WEigqh`. It asserts proposal/apply/rollback/
cancel sequences, disabled proposal fields, bounded controls and typography,
and no native select fallback. Initial screenshots exposed oversized feedback and
gray select styling; these were fixed and assertions added. This component test
does not replace integrated Workbench/real IPC visual acceptance. Studio build,
affected lint and UI contract pass. No user Studio restart was performed.

Observation lighting now accepts the same optional versioned shadow settings.
The existing MCP lighting schema/parser, observation-job request validation and
view generation preserve them; snapshots attach them to the semantic observation
light. Binding tests prove that changing bias changes observation identity, exact
settings reproduce it, and malformed settings are rejected. Actual persisted-job
retry/worker acceptance with shadows remains to be run.

`check-p44-shadow-native-parity.ts` exports a real two-box GLB and captures it
through the native observation path using only official lighting/focus inputs.
`artifacts/p44-shadow-native-zZKLJr` passes four native/editor comparisons: worst
mean RGB error 0.01832, bad-pixel-channel ratio 0.002291, and emission-only frames
are exact. Both consumers have over 1,000 darkened pixels with shadows enabled;
the native on-frame was inspected. This verifies actual imported geometry and
the same material/transform data, but not yet MASK GLB/native parity, curved hair,
multiple views or packaged execution. No acceptance threshold was relaxed.
TypeScript, affected lint and observation binding checks pass.

The dedicated `scene.light.shadow` command now accepts scene/object/component
semantic IDs and a complete settings object, or null to remove it. It rejects
missing/invalid settings, wrong components and non-primary enabled lights. It
uses the existing authoring mutation/history machinery rather than direct writes.
The MCP tool is explicitly described as experimental with current limitations.
`check-p44-shadow-authoring.ts` passes in `p44-shadow-authoring-WEigqh`: proposal
does not modify the scene, unapproved apply fails, approval/apply persists, disable
and undo restore settings, invalid writes are atomic, audit exists, and actual MCP
tools/list plus tools/call produce an awaiting-approval proposal without writing.
Dedicated Inspector and observation-job/Skills integration remain pending.

`RuntimeLightProjection` and the runtime snapshot schema now carry the optional
versioned `shadow` object. Studio projection and the real QuickJS script host
preserve the owning light's semantic ID, clone validated settings and reject a
shadow on a second light. `node scripts/check-p44-shadow-projection.ts` verifies
both actual paths, including absent settings, malformed data and source immutability.

The Scene WebGL renderer reads this snapshot field, not only its private test
option. The receiver fixture now exercises that field. Real hidden Electron
evidence `artifacts/p44-shadow-depth-f86RXJ` passes five editor/Scene comparisons
with zero interior error, including opaque, MASK and emission-only cases; the
MASK Scene capture was inspected. Initial sandbox GPU startup failed with
`-1073741515`; the explicitly permitted local GPU rerun passed. TypeScript,
affected lint and Studio UI contract pass. No chrome/geometry/style change.

The source-authoring service still needs a registered editing/validation route
for nested shadow settings, and model observation jobs/MCP need configuration
propagation. Do not advertise this as a completed authoring capability. Native
final-color parity on the identical GLB fixture and packaging remain open.

File-safe configuration groundwork now lives in `model-shadow-settings.ts` and
native `shadow_settings.rs`: `{version:1, center:[x,y,z], radius, resolution, bias}`.
Bias is world meters; resolution is one of 256/512/1024/2048. Both reject malformed
settings instead of silently turning shadows off. Absence means off. The owning
directional-light component supplies its semantic identity and direction; matrices
are derived, not serialized. JS/Rust texel snapping explicitly agree on negative
half-texel ties. `check-p44-shadow-settings.ts`, TypeScript and the native
`shadow_settings_json_validation_and_projection` test pass.

Native live Player and offscreen snapshot paths now read `lights[0].shadow`, validate
it, and allocate/rebind the requested resolution. Additional shadow lights are
rejected because the current lighting path shades its first light only. Updated
GPU receiver evidence `forgepilot-shadow-receiver-3004-1788955077324971900` uses
the derived projection and a 512→1024 allocation change: 3,536 darkened pixels,
ambient/emission unchanged, off-state restored. This does not yet establish a
complete saved-scene feature: TS snapshot projection/schema, editor consumers,
authoring commands and public UI integration remain pending.

The Player now binds its private depth map in the existing scene bind group and
renders casters before the MSAA color pass. `shadow-receiver.wgsl` performs 3×3
PCF with receiver-plane correction and native texture-Y conversion. Visibility
multiplies direct diffuse/Toon/PBR lighting only. The internal setting remains
disabled by default; it is not a saved scene setting or a user-facing switch.

`cargo test -p ai-game-player native_shadow_receiver_direct_light_only -- --ignored --nocapture`
passes on the local GPU. Evidence is in
`<user-home>/AppData/Local/Temp/forgepilot-shadow-receiver-33932-1788954933882998200`:
3,698 pixels darken with the caster enabled; zero-direct-light ambient/emission
frames remain byte-identical; switching shadows off restores the original frame
exactly. The on-frame was visually inspected using the equivalent preceding run.
This is a synthetic two-box test, not character quality or imported-hair parity.
The native MASK/culling depth test also passes after receiver-layout integration
(`forgepilot-shadow-15752-1788954861774448700`).

Still required: shared persistent semantic configuration and commands, resolution
selection, matching imported-model final-color captures in all consumers, real
hair/face tests, packaging and owner visual acceptance. Product counts stay unchanged.

Use one directional light with a bounded orthographic shadow map for the static
character. The source settings must address the light by semantic ID and persist
with the scene/observation configuration; GPU textures and indices stay internal.
Editor observation, Scene and packaged Player must consume the same settings.
Do not expose a working-looking shadow switch before all required consumers can
actually apply it.

The first acceptance scene contains overlapping hair strips, a face receiver and
a ground receiver. Test lit/occluded points, light direction changes and a masked
hair texture whose transparent region must not cast an opaque rectangle. A shadow
map is not AO, environment reflection or a replacement for Toon material controls.

## Projection foundation

`studio/model/model-shadow-frame.ts` is a private pure helper. Inputs are an
explicit world-space center/radius, light ray direction and bounded map resolution
(256/512/1024/2048). The matrix is column-major with depth [0,1]. A WebGL depth pass
must convert Z to [-1,1] when writing clip position; sampling must use the matching
projection convention. Do not reuse camera clip depth by assumption.

The light basis handles vertical directions. Its orthographic XY center snaps to
shadow texels; a margin keeps the entire enclosing sphere inside after snapping.
Depth grows along emitted light rays. Validate all coordinates/radius before GPU
allocation. Radius is explicit here; fitting it to scene receivers/casters remains
integration work and must not depend on generated vertex-array handles.

`node scripts/check-p44-shadow-frame.ts` passes 50688 sphere-boundary samples
across six directions and four resolutions, vertical lights, front/back depth order,
subtexel stability and invalid inputs. TypeScript passes. This is CPU evidence,
not proof of a depth attachment, shadow lookup or artistic quality.

## Remaining implementation and acceptance

Native depth implementation now exists in `crates/player/src/shadow_depth.rs` and
`shadow-depth.wgsl`, still private and inactive in ordinary Player rendering.
It reuses native mesh-instance layout and existing material texture bind groups,
has single-sample depth independent of color MSAA, alpha factor/cutoff and separate
mirrored/double-sided pipeline selection. Resolution is bounded before allocation.

Explicit GPU test `cargo test -p ai-game-player
native_shadow_depth_mask_culling_and_mirror -- --ignored --nocapture` passes opaque,
MASK, factor-hidden, back-face and mirrored-back cases with actual depth readback.
RGBA depth captures reside in
`<user-home>/AppData/Local/Temp/forgepilot-shadow-17668-1788954552967929800`.
An earlier grayscale capture could not be consumed by the RGB/RGBA test decoder;
capture output was corrected, not the depth assertions. Native receiver lighting,
projection/config binding and default runtime integration remain open. Cargo build
passes; no delivery or owner visual acceptance claim.

`check-p44-shadow-depth-parity.ts` compares those captures with
`artifacts/p44-shadow-depth-th3egf`: occupied/empty coverage is exact in four cases,
maximum byte-depth difference is one (Depth24 GPU encoding versus Depth32 CPU
rounding). This is not exact byte equality. An exploratory full typed-array
assertion exhausted memory while formatting differences; the bounded comparison
records numeric errors without dumping entire frames.

Scene integration: `drawWebGl3D` now has an internal static-GLB shadow input. It
reuses verified resource buffers/material alpha, instance transforms and optional
base-texture overrides. Missing casters or unsupported non-GLB draws fail explicitly
in this experimental path rather than silently omitting their shadows. Public
configuration remains absent; shadow textures are resized/released independently.

`artifacts/p44-shadow-depth-tl04ka` compares ModelPreviewRenderer with the actual
Scene adapter across off/opaque/MASK/emission-off/emission-on. All five interior
comparisons are exact; opaque dark area 7212 pixels versus masked 3866 pixels.
Scene MASK screenshot inspected. This fixture supplies reconstructed resource data
directly, not the complete publication/worker/package chain. A failed intermediate
fixture mixed raw ImageData and PNG-encoded transparent RGB; corrected inputs decode
the same PNG on both sides and retain real SHA-256 validation. No shader threshold
was loosened. TypeScript and affected lint pass. Transformed-instance and native
shadow tests, persistent configuration, UI/MCP and full character quality remain open.

Model-preview receiver integration: private `ModelPreviewMaterialOptions.shadow`
supplies an explicit volume, resolution and world-meter bias (0–0.05). The real
preview renderer reuses its mesh buffers and alpha textures in the depth pass,
including current per-part transform deltas. Three-by-three PCF reduces only direct
illumination; ambient and emission remain independent. No saved/public setting yet.

First capture `p44-shadow-depth-Xeb4gK` revealed self-shadow stripes on a sloped
receiver. Added receiver-plane correction to compare depth at each sampled texel
center rather than the center fragment depth. Corrected capture
`artifacts/p44-shadow-depth-ZZw7fW` was inspected: opaque/masked cast-shadow areas
are visible, the unobstructed test patch has zero acne pixels, and zero-direct-light
ambient/emission frames are exactly unchanged. These planar synthetic cases do not
prove curved-face quality, bias robustness or distant scene coverage.

`p44-lighting-oTr5jm` preserves nine default-off material comparisons. TypeScript
and affected lint pass. GPU allocation failure disposes the candidate shadow pass
without replacing the previous model; disposal remains idempotent. Native depth/
receiver implementation, Scene integration, persistence/commands/UI and actual
character review remain open. Do not mark P44 or R7 complete from this fixture.

Depth-pass evidence: `artifacts/p44-shadow-depth-th3egf` executes
`ModelShadowPass` on the real local GPU, not a CPU/mock rasterizer. Opaque depth,
MASK texture holes, factor-alpha clipping, back-face rejection and restored caller
GPU state pass. The saved `mask.png` was inspected. The corrected projection basis
preserves expected face winding when depth increases along the light rays; signed
zero is canonicalized for deterministic projection comparisons. There is no new
visible shadow switch. Native pass, transformed-instance cases and visible receiver
shading remain unverified.

- Depth pass over transformed mesh instances, independent of MSAA color targets.
- Alpha MASK using base-factor/texture alpha and the material cutoff; opaque and
  double-sided behavior explicit. Reuse verified resource images and samplers.
- Bounded depth texture, comparison sampler/PCF, bias in documented units and
  out-of-volume behavior; shadow reduces direct illumination, not emission.
- Equivalent native and WebGL passes, resource lifetime/cancellation, resize,
  repeated observation and no stale image after source/light changes.
- Versioned file configuration, validators, common commands, UI, MCP and Skills.
- Multi-view receiver/caster evidence in editor/Scene/Player, packaged example,
  followed by actual Copilot character iteration and owner visual acceptance.

Keep this work separate from already accepted R6. Existing PBR/normal/Toon evidence
is reused unless the shadow integration actually changes that path.

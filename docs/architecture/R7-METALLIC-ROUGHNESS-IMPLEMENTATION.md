# R7 metallic/roughness integration plan

Status: scalar source authoring, shared/imported controls, export/import, three
rendering adapters, built resource-worker parity and same-host packaging are
connected. PBR textures now survive source export, strict import, derived geometry,
re-export and built Scene loading. Shared/imported texture controls, transactional
replacement/reimport/undo and same-host textured packaging now have fixture evidence.
Camera-motion acceptance, environment and final
character material quality remain incomplete. Not accepted. No delivery count changes.

## Public texture data path (latest)

### Camera-angle diagnostic (not default-product acceptance)

**Subsequent fix:** native color/depth targets and mesh/sprite/primitive pipelines
now use four samples. A persistent multisample color attachment resolves into the
original surface/offscreen texture; resize recreates both color and depth targets,
zero-size minimization keeps valid attachments. Presentation/readback remain
single-sampled. No WebGL antialias or acceptance threshold was disabled.

Default three-angle comparison now passes in `artifacts/p44-pbr-orbit-QCOYjW`
(diagnostic flag false): worst mean 0.221/255, worst bad fraction 0.00843.
`artifacts/p44-lighting-Usw1Ra` covers nine affected diffuse/Toon/outline/emission
cases. Explicit GPU test `cargo test -p ai-game-player
multisample_resize_capture_and_mixed_pipelines -- --ignored --nocapture` passes
128x128, 257x129 and 64x256 targets, zero-size handling, mixed mesh/sprite/primitive/UI
draw submission and PNG dimensions/red primitive/green sprite assertions. It does
not prove native OS surface resize behavior or readable UI text. Captures retained
at `<user-home>/AppData/Local/Temp/forgepilot-msaa-8244-1788953578394614600`.

`artifacts/p43-normal-package-gjKx3A` verifies the updated Player in the same-host
ZIP extraction workflow: exact frame equality and 190092 changed pixels after map
removal/republication. Cargo build and latest Studio build pass. This supersedes
the default-sampling failure below without erasing it; no character acceptance,
cross-device sample-count guarantee or final delivery-count increase is implied.

`scripts/check-p44-pbr-orbit.ts` adds front/right/left camera positions and
quaternion rotations under unchanged directional light and model bytes. Real
native, model-editor and Scene frames are compared; a highlight-centroid assertion
rejects a view-independent specular result. This is discrete-view coverage, not
interactive drag or performance acceptance.

Default sampling failed in `artifacts/p44-pbr-orbit-SJCP46`: right editor/Scene
mean error 0.468/255, fraction above 3/255 = 0.02084 exceeds the unchanged 0.02
threshold. Do not call this a pass. Inspection found WebGL antialias enabled but
native render targets/pipelines single-sampled. Both WebGL consumers agree.

With **test-only** `FORGEPILOT_TEST_SINGLE_SAMPLE=1`,
`artifacts/p44-pbr-orbit-uVJt5P` passes all six comparisons (maximum mean 0.131/255,
no channel above 3/255). Highlight centers move from x=302 to 255/342. The hook is
only in the fixture Electron runner; product rendering was not weakened to obtain
a pass. Remaining: explicit consistent product sampling policy, native color/depth
MSAA attachments and resolve if MSAA is retained, resizing/capture and mixed 2D/3D
validation. No need to reopen R6. This result does not implement shadows or IBL.

Additional integrated acceptance:

- `p36-model-document-ui-AiQx3i`: shared material image selection/save, PBR-to-Toon
  cleanup and exact diffuse restore; existing compact controls reused, no token changes.
- `p44-pbr-import-ZAUocg`: bundled MCP preview does not write, ChangeSet texture
  replacement survives reimport and worker/export, exact rollback preserves originals.
- `p36-model-document-ui-00E7p1`: real imported texture preview/confirm/undo, plus
  PBR controls. 960/150% screenshots inspected. Existing cramped center/toolbar
  remains; style rubric 8/10 (hierarchy 1, surfaces 2, typography 2, states 2,
  finish 1). Screenshots preceded the final explanatory-text correction.
- `p43-normal-package-8ofeNT`: source shared texture -> resource publish/bind ->
  release ZIP -> fresh extraction on this host. Frames exact; removing the map
  invalidates publication, rebuild changes 188356 pixels. Not independent-machine
  evidence; fixture reuses a normal image as synthetic data, not production art.

MCP descriptions and both new-project modeling Skills now document the verified
channel and no-environment limit. Skill validators pass; existing private project
instructions were not overwritten. No owner character visual acceptance or count
increase. UI contract, affected oxlint, typecheck and Studio build passed before
the final documentation/copy changes; source-only copy updates need next build.

`metallicRoughnessTexture` is an optional semantic image binding requiring PBR mode.
Recipe 1.1 and material-source validation/schema agree. GLB export uses the standard
metallicRoughnessTexture binding; strict import retains the existing explicit PBR
marker requirement, UV0, image hash and sampler identity. Import geometry includes
the data image. Explicit base-color conversion removes it and reports the loss.
Disabling imported PBR removes the map on the disposable override result; original
source remains unchanged. Texture overrides support the channel with verified owned
image hash, PBR-mode and complete UV0 requirements.

`node scripts/check-p44-pbr-texture-roundtrip.ts` passed in
`artifacts/p44-pbr-roundtrip-hFmDKF`: source/export/import/re-export, derived texture
binding, conversion loss, nonmutating overrides and missing UV/hash/mode rejection.
This is not transactional resource-assignment or UI proof.

`node scripts/check-p43-normal-resource.ts artifacts/p44-pbr-texture-lLAP75 --bundled --pbr-texture`
passed in `artifacts/p43-normal-resource-ZFvti3`: six native frames compared with
the rebuilt import worker and real Scene resource loader; worst interior mean
error 0.123/255, patterned texture 0.080/255. Stale hashes were rejected. The first
sandbox execution failed to load Electron GPU DLLs; the permitted hidden local
execution passed. No private reference images were sent externally.

TypeScript, affected-file oxlint and Electron build passed. No delivery counts
changed. Remaining: authoring UI, resource transactions/undo, packaged textured
game and final character material review. Older sections below are historical.

## Texture-channel integration constraint

ModelPreviewRenderer now has an internal PBR map input. It uses the linear upload
cache, a separate texture unit/sampler, white fallback, PBR-mode requirement and
UV presence validation. This input is not public source authoring yet. The render
pass multiplies G/B into scalar roughness/metallic exactly as native does.
`p44-pbr-texture-lLAP75` compares six real editor/native frames, including a
non-symmetric 64x64 material-region texture and alternating unused alpha. Maximum
interior mean error is 0.123/255; patterned-map error is 0.080/255. R/A invariance
and zero-factor whole-frame equality also pass in Editor. The patterned screenshot
was inspected: distinct material regions are visible; dark metal still lacks
environment reflection. This nearest-filter fixture does not establish all sampler
combinations or combined normal/PBR maps. Scene, source/import channels, controls
and resource publication remain required. Typecheck, affected lint and UI contract
pass; no shell layout/theme changes.

Native implementation now uses a four-entry data group: normal texture/sampler
at 0/1, metallic/roughness texture/sampler at 2/3. Views and samplers are retained
on cached textures; the combined group is created during mesh upload, not per
frame. Sprite/color layouts and 16 attribute locations remain unchanged. Each
data texture is uploaded as linear Rgba8Unorm, with its own sampler. Missing PBR
data uses the white fallback. Native marked PBR GLBs can now include the standard
metallicRoughnessTexture; UV1 or missing UV0 is rejected. Studio source/import
texture support remains deliberately unexposed until other consumers are ready.

`p44-pbr-texture-YcgZLd` proves native G roughness/B metallic linear sampling
equals equivalent scalar factors (interior error 0), R/A changes are ignored
(whole frame exact), and zero factors override the map (whole frame exact).
The mapped screenshot was inspected; it is a simple sphere, not character art.
This fixture is uniform; spatially asymmetric maps and independent normal/PBR
sampler combinations remain to test. GLB reader tests and native build pass.
Existing scalar three-consumer parity (`p44-pbr-native-zJmlbX`), nine lighting
cases (`p44-lighting-fmiLMO`) and patterned normal cases
(`p43-normal-native-E2ZxzH`) pass. Typecheck and fixture lint pass.

Current native `player-mesh3d.wgsl` uses group 0 for Scene3D, group 1 for
base texture/sampler, group 2 for emission and group 3 for normal. The matching
pipeline declares four group layouts. TextureBinding currently retains only its
single-texture bind group, dimensions and texture, not reusable views/samplers.
Therefore metallic/roughness must not simply add a fifth group or reinterpret
the normal map. Keep four groups by extending the data group to contain separate
normal and metallic/roughness texture/sampler pairs. Retain views/samplers so a
per-material data bind group can pair cached uploads without copying image bytes.
Cache the pair outside the render loop; do not allocate bind groups every frame.

Use a white linear fallback for absent metallic/roughness data; factors multiply
G roughness and B metallic, and unused R/A do not affect either result. A normal
texture has a separate sampler and fallback. Existing 2D/sprite and color-texture
layouts must stay unchanged. Keep the 16-location packed instance factors.
Resource cache identity includes sampler and color/data interpretation; sharing
one image between a color and data channel must still create correctly typed views.

Implementation order: native data binding and shader integration, asymmetric
channel-isolation GPU fixture, both WebGL adapters, then source/schema/import,
image snapshots, controls, MCP and Skills. Do not enable public texture authoring
while one consumer drops the channel. Test absent-image defaults, sampler
differences, zero scalar factors, ignored R/A, stale dependencies and ZIP replay.
This section records inspected constraints only; no texture support is claimed.

`p43-normal-resource-rPh5rv` loads all five scalar PBR GLBs through the built
import-preview worker and the real Scene resource adapter. Parameters survive;
stale requested artifact hashes fail. Interior frame comparisons against native
Player remain below 0.37/255 mean error and 1.3% channels differing by more than 3.
These are isolated registered export fixtures, not full authoring projects. Actual
publication/staleness/ZIP coverage remains the separate `p43-normal-package-zkWF9B`
evidence. Together they cover different links; neither replaces final character
observation. Affected test lint passes; no production files changed for this check.

## Shared editing and publication

SharedMaterialBinding still enumerated channels and omitted PBR/normal maps.
It now copies surface data through materialChannels while excluding document,
slot and source-binding identities. Detach replaces the whole local surface,
so stale local channels do not leak through an absent shared-source channel.
`p44-material-slot-SQDF0d` checks source/bundled MCP slot updates, explicit version
upgrade, rollback, PBR/normal channel copying and nested-data independence.
`p36-model-document-ui-8Zwupl` exercises real PBR shared-copy, detach and undo.
This UI fixture has no normal image; normal-map cloning is covered by the pure
assertion, not claimed as a new rendered normal-map copy test. No layout changes.
Build, typecheck, affected lint and UI contract pass.

Imported PBR controls now reuse ImportedModelEditForm: explicit draft, preview,
confirm, reset and exact undo. `p36-model-document-ui-siVH9k` verifies invalid
roughness rejection, preview without disk writes, applied value, removal disabling
factor fields and exact undo. It uses a private artifact fixture, not the user's
character project. Its screenshots retain the historical `import-normal-*` names
because the bounded UI harness is shared. Normal size and 150% were inspected;
score 8/10 (1/2/2/2/1), with existing narrow-center layout still a limitation.
Studio build, typecheck, affected lint and UI contract passed.

The author-static-model and edit-imported-model project template Skills now explain
scalar PBR, Toon exclusion, source/override workflows and missing reflection/maps.
Both pass skill validation in UTF-8 mode. Existing private project Skills were not
overwritten; installation into the real character project remains a separate step.

Imported-model commands now support `material.pbr` with a semantic material ID
and `{metallic,roughness}` value, or null to remove PBR. Enabling removes mutually
exclusive Toon; source factors and derived factor metadata remain synchronized.
Original model bytes are immutable. `p44-pbr-import-rWoVz6` verifies built MCP
preview without writes, apply, out-of-range rejection, reimport retention, built
preview-worker geometry, exported GLB factors, removal and exact rollback. This is
not yet imported-control UI or a rendered built-worker Scene comparison. The latest
Studio build includes both scalar-PBR model describe and imported-edit MCP guidance.

`p36-model-document-ui-sHBrUj` exercises the built Electron MaterialEditor:
switch to PBR, reject metallic 1.1, save metallic 1 / roughness .2, switch to Toon
without retaining conflicting PBR, then restore the original diffuse material.
Preview does not write the source. Controls retain existing model-property styling;
960-wide and 150% computed style/visibility checks pass. Both screenshots reviewed:
quality score 8/10 (1/2/2/2/1); the pre-existing cramped center at high zoom and
toolbar horizontal scroll remain limitations, not fixed by this material change.

`p43-material-authoring-lFw8Mq` checks source and bundled MCP material-edit
preview, actual apply/query, stale-input rejection and exact rollback. This is
an API test, not a Studio Copilot authored character.
`p43-normal-package-zkWF9B` adds PBR to the isolated normal-map project, publishes
and binds it, builds a game ZIP and runs the freshly extracted game. The extracted
frame is byte-identical to the build-directory frame on this machine. Changing
roughness .2 to .8 marks the resource stale; republish and rebuild changes 188,356
pixels. This also exercises PBR together with a normal map. It is not independent
machine testing, an installer release, or final character visual acceptance.

The Studio build, typecheck, affected lint and UI contract pass. Model describe
now documents scalar PBR, mutual exclusion with Toon and missing environment;
that last description-only edit still needs inclusion in the next Studio build.

## Source and Scene integration

Recipe 1.1 and shared material sources now accept `pbr:{metallic,roughness}`,
both finite [0,1], mutually exclusive with Toon. Shared source resolution replaces
the prior shading mode. Schemas mirror these constraints. GLB exports standard
factors with the explicit versioned ForgePilot shading marker; strict import
retains that mode and incorporates it into material identity. Unmarked external
PBR remains a reported limitation rather than silently changing legacy assets.
Explicit base-color-only conversion drops PBR and records metallic/roughness loss.

`p44-pbr-native-4YGcKq` uses authored source and native GLB export, verifies strict
reimport factor retention, and compares ModelPreviewRenderer and Scene against
Player across five cases (ten comparisons, mean error <0.37/255). Source range,
mode-conflict and shared-material resolution assertions pass. Its older result
metadata still labels public authoring false; the test has since been corrected
to distinguish source support from unfinished material controls. No acceptance
claim relies on that stale metadata flag. The rough Scene screenshot was inspected:
broad response is present, faceting and missing environment remain visible.
Typecheck, affected lint and Studio UI contract pass. This is not yet a test of
built worker resource loading, project packaging, or actual Copilot authoring.

## Editor/native parity evidence

`p44-pbr-native-0POeWi` compares five real Electron model-preview frames with
native Player frames: legacy, dielectric, polished metal, rough metal and zero
roughness. Interior mean RGB errors are respectively 0.112, 0.122, 0.361, 0.097,
0.098 out of 255; channels differing by more than 3 remain below 1.3% in each case.
The editor uses the camera's world position and the same GGX/Smith/Schlick formula,
including the zero-roughness floor. Its experimental options reject out-of-range
factors and simultaneous Toon. No source-format feature is advertised yet.

The polished editor screenshot was inspected; the narrow highlight is present,
but dark areas still lack environment reflection and fixture facets remain visible.
`p44-lighting-ZJBEkP` preserves all nine prior diffuse/Toon/outline/emission cases.
Typecheck and the Studio UI contract pass. No layout or theme changes were made.
Scene, public material authoring, textures, environment, camera-motion validation
and final character visual acceptance remain unfinished.

## Native implementation evidence

Location 15 is now a packed vec3 (normal strength / metallic / roughness), keeping
16 vertex locations. Rust ABI checks verify instance size 148 bytes and factor
offset 136; the expanded scene uniform is 128 bytes and contains the actual
active camera position at offset 112. Legacy instances use metallic=-1 internally.
These are disposable GPU fields, not new authoring identities.

The experimental native GLB reader recognizes `extras.forgepilotPbr:{version:1}`
and reads standard scalar metallic/roughness factors. It rejects ambiguous Toon
mode, bad version/fields and factors outside [0,1]. Existing GLBs remain on the
legacy path. This marker is not yet accepted by Studio's public source/import
authoring path; do not hand-edit user assets to circumvent that missing integration.
Normal, base and emission sampling remain shared. Direct light uses GGX with
height-correlated Smith visibility and Schlick Fresnel; alpha roughness clamps to
0.002 to avoid the singular zero endpoint. No environment specular is implemented.

`p44-pbr-native-iaXXK8` renders legacy, dielectric, polished metal, rough metal and
zero-roughness fixtures. Polished metal has 1,068 high-intensity samples versus
zero on rough metal; the broader rough response is visibly distinct. Screenshots
reviewed: dark metal regions show the missing environment reflection, and fixture
faceting is visible in narrow highlights. Neither is a finished character material.
The reader's 11 tests, layout/camera test and native build pass. Existing patterned
normal parity (`p43-normal-native-lIwMXa`) and nine-case diffuse/Toon/outline/emission
parity (`p44-lighting-p5LJhI`) pass after this change. Typecheck and test-script lint
pass. Camera-motion highlight validation, WebGL/Scene PBR, source/controls/MCP,
texture channels and final material acceptance remain required.

## Why this is next

Normal maps now have source, shared/imported editing, MCP, UI, runtime and pattern
evidence. They cannot make jewelry metallic or separate polished and rough cloth
responses. Before this work all three fragment shaders used diffuse/Toon illumination
without a view-dependent specular response. Merely retaining glTF factors would
misrepresent the resource's appearance.

## Reference convention

Follow [glTF 2.0 materials and Appendix B](https://registry.khronos.org/glTF/specs/2.0/glTF-2.0.html):
metallic/roughness texture data is linear, roughness in G and metallic in B.
Occlusion uses R and affects indirect light, not direct light or emission.
The core metallic model mixes dielectric and conductor responses; dielectric
normal-incidence reflectance is 0.04, conductor reflectance uses base color.
Perceptual roughness is squared for the microfacet distribution. Use GGX with
documented finite guards at grazing angles and zero roughness. This is the basic
model, not claims of sheen, transmission, clearcoat or multiple scattering.

## Native layout constraint found in current code

`crates/player/src/main.rs` has 16 attribute locations, 0 through 15, in its 3D
pipeline. Location 15 currently carries one normal-strength float. The first
factor integration should expand this location to a packed vector containing
normal strength, metalness and roughness instead of adding a seventeenth
attribute or raising adapter requirements. Match Rust offsets/stride and WGSL
types with an executable layout check. Keep semantic authoring IDs unchanged.

View-dependent shading also needs world position and the active camera position.
Extend the scene uniform consistently in Rust/WGSL and provide the same eye
position to both WebGL consumers. Do not approximate the camera with the light
direction. Materials must reset state between PBR, Toon and legacy draws.

## Source and compatibility decision to implement

- Add an explicit versioned PBR material mode, keeping legacy diffuse/Toon output
  unchanged unless a material is deliberately changed. Reject ambiguous mode
  combinations; do not silently choose one when both are authored.
- Route the same validated material data through shared sources, slot copy and
  detach, immutable imported overlays, previews, GLB publication and native
  resource loading. Do not enable strict import support until actual shading
  matches the factors it accepts.
- Keep material channels and image interpretation distinct. Preserve exact image
  snapshots, source/dependency hashes, image samplers, scale factors and replay.
- Publicly expose the mode only with working controls, model.describe/MCP
  guidance, preview/apply/undo and consumer evidence. A parser-only field is not
  a delivered capability.
- Environment lighting and cast shadows remain required R7 work. A direct-light
  implementation cannot be described as the completed lighting/IBL requirement.

## Contiguous vertical acceptance

1. Use one editable curved-surface project with dielectric, rough metal and
   polished metal materials. Lock light/camera, then move the camera to prove a
   view-dependent highlight; vary roughness to prove highlight shape changes.
2. Exercise a shared material edit through both human controls and MCP preview,
   apply and exact undo. Confirm unmodified legacy/Toon draw pixels remain stable.
3. Import, edit, republish and run the same material in Model Editor, Scene and
   native Player. Compare interior samples and highlight regions, not only file
   fields. Use a real ZIP extraction for the changed delivery path.
4. Add asymmetric channel-isolation textures for metallic/roughness and AO;
   verify data-space sampling, neutral defaults, ignore unused channels, and
   enforce that AO does not darken direct lighting or emission.
5. Test missing/changed textures, factor bounds, stale previews, mirrored/signed
   transforms, roughness endpoints and material switching. Preserve last-valid
   display on failure; do not restart the user's Studio for fixture tests.

Do not mark any of these steps passed from this plan. Reuse existing unaffected
normal/emission evidence. Final character material judgment still needs the
Studio Copilot authoring trajectory and owner visual acceptance.

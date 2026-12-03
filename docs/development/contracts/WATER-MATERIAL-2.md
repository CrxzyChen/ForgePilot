# Water surface /2 — 2026-10-26

Owner scope: natural ripples/shore foam, refraction and boat reflections, reusable
material, actual ordinary game-camera imagery and measured rendering cost.

Frozen baseline: water /1 Player SHA256
`1e3d4be3a0efb9c827566792a146037f9ede3a51e754e62162eb4130d4342f82`;
coast source `cff8878e63e4ddca109d2b291b48928021dc9f67fd38b08f419e86b6e347f631`.
Saved under `artifacts/water-surface-20261026/`. Existing /1 evidence is unchanged.
Baseline lacks refraction and scene reflections; its shore foam is conspicuously
regular. The normal camera shows a narrow sea band, not the prior close-up demo.

## Contract before implementation

Resource-owned `water.version=2` retains /1 parameters and requires `surfaceY`
(asset-root meters, finite ±100000), `refractionStrength` (0..1),
`absorptionDistance` (0.1..100 meters), `sceneReflectionStrength` (0..1).
Version 1 stays admitted without these new fields; mixed/unknown versions reject.
The native path supports horizontal planar water viewed from above. One shared
world-space plane per frame; incompatible simultaneous planes or tilted planes
fail explicitly. This is a native material capability, not a new guest SDK.

Renderer owns half-resolution, single-sample scene color/depth and planar mirror
color/depth targets, cached by device/viewport and retired when no /2 water is
used. Captures reuse already prepared mesh vertices/instances/material bindings;
no second animation evaluation, resource decode/upload or world read. Opaque and
alpha-masked 3D objects participate; water, blended meshes and 2D/HUD do not.
Reflection clips geometry below the authored plane and uses a mirrored camera;
refraction uses scene depth to reject above-surface/foreground leakage, with
bounded depth absorption and the existing body tint as the missing-depth fallback.
No recursive reflection, fluid solver, displacement, SSR or transparent-object
reflection is promised. Explicit sky reflection remains the fallback.

Bounded window GPU profiles use `player-gpu-frame-profile/3` when their timestamp
span includes water captures and the main pass. No-water profiles retain /2 and
its main-pass meaning. The existing on-demand `mainRenderPassMs` observation still
measures only the main pass and explicitly excludes captures. Neither is scanout
latency. Capture texture payload is included in renderer target diagnostics.

Wave/foam shader uses committed Tick time, spatial variation, multiple traveling
wave groups, broken crest coverage and receding foam, with footprint filtering.
No simulation wall clock or extra worker. Source/project writes retain the
preview/validation/approval/audit/rollback workflow.

## Acceptance to run

- Authoring/schema/export/native admission, preserved /1; invalid optical inputs.
- Native neutral scene: actual reflected above-water object and refracted submerged
  object, feature-off image contrasts, depth rejection and pause/time stability.
- Viewport resize and target retirement; unchanged resource versions do not reupload.
- Same geometry/camera warmed GPU/CPU comparison including capture passes, actual
  ordinary Studio/Player input and stop/reopen, real gameplay-camera image.
- Record artifacts/build identity, failures and unmeasured limits. No stable-60Hz
  claim from average FPS or a close-up screenshot.

## Scoped result

Status: IMPLEMENTED_AND_VERIFIED_SCOPED. Evidence:
`artifacts/water-surface-20261026/`. This does not close N08 or qualify stable 60Hz.

- Formal source transaction `f45ee397-a649-41b9-8605-ed0a2d624119` and atomic
  resource/catalog transaction `59f1c7fc-4063-4c15-a1de-ca75a9f6a404` applied.
  Source `0392aac64dd0b0e8f1593e5afa7d859d67cddf26c9d63b4d3f09228b02ccbc56`;
  Electron-host GLB `a2fd6d26df8697fb1f673688828e0069312e0d6c443c7559d1467c29dbf9b2a3`.
  Only sea material changed; model geometry, camera and gameplay are unchanged.
  Project validation: 71 objects, no diagnostics. Native-only warning retained.
- Authoring/schema/shared/export: 21 checks; native admission: 18 checks;
  water Rust contracts: 2 passed; existing GLB: 13 passed, 2 GPU cases ignored.
  Opt-in water GPU test actually ran six scenes, with time repeatability/motion,
  stable resource work counters, viewport resize and zero resource bytes after
  release. Additional actual frame-target resize/accounting test passed. Tilted
  and different-height planes reject with addressed errors, without panic.
- Neutral refraction/reflection-off contrasts changed 592659/6341 pixels while
  the above-water object's selected interior remained unchanged. Native close-up
  motion frames are explicitly a diagnostic camera. `ordinary-studio-game.png`
  and `ordinary-player-game.png` are the unchanged gameplay camera, with a narrow
  sea band. Ships reflect actual scene geometry; no duplicate boat geometry.
- Ordinary Studio Run accepted start, weapon selection and fire. Host pause at
  Tick 1457 froze two whole-window screenshots exactly; resume/stop/reopen passed.
  Player closed normally, with simulation/audio/renderer/window all released.
  Actual listening and physical input/display latency were not measured.
- Same geometry, new waves without/with scene optics, 300 warmed offscreen frames
  each: GPU median 1.221/1.761ms, P95 1.842/6.814ms; CPU submit P95 4.183/6.552ms.
  Earlier experiment P95 was 3.502/4.586ms, retained under `preliminary/`. This
  variation prevents treating added cost as a fixed 1ms. Capture targets at 720p
  are four 640x360 single-sample textures, 3686400 logical texel bytes; separate
  1x1 fallback textures add 16 bytes. This is not physical VRAM accounting.
- Final ordinary Player first 1800 retained frames, excluding 120 warm-up frames:
  GPU scene span P95 2.476ms, CPU complete presentation P95 7.051ms, presentation
  interval P95 17.832ms/max 68.694ms, mean rate 59.569Hz. Four intervals exceeded
  33.334ms. Window input decisions: 0.088/0.057ms; accepted-to-applied:
  11.883/10.136ms. Matching applied Tick to later present submission gave
  17.918/65.056ms, an upper bound rather than measured pixel visibility.
  The raw profile is **INCOMPLETE** because capacity was exceeded: the game kept
  rendering to 5357 presentations, and 3557 later submissions were not profiled.
  All 1800 retained GPU rows have timestamps and present receipts. Report only
  that bounded slice; do not label the complete session performance-qualified.

Template `water.md` covers both versions, its existing model-knowledge-plan entry
hashes the updated content, and a newly composed 3D project includes the reference.
WebGL editing views, transparent-object reflection, geometric wave displacement
and buoyancy remain outside this capability. Build hashes, raw observations,
admission failures and measurement limits are retained with the artifacts.

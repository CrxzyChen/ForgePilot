# Water material /1 — 2026-10-26

Explicit owner request: reusable dynamic ripples, sky reflection and shoreline foam,
integrated into the current beach scene and checked visually and for performance.
This scoped feature does not close N08 performance qualification.

## Authority and ownership

Recipe 1.1 material `water.version = 1` is optional, with bounded parameters and a
semantic sky image resource ID. Shared material sources retain the same field.
The derived GLB carries `extras.forgepilotWater` with version 1 and an embedded
sky texture index. Unknown versions, invalid numbers/combinations and missing
images reject; no silent water-to-diffuse fallback in the native consumer.
Game SDK2 and project10 are unchanged: this is a material resource capability,
not new guest world access or a fluid solver.

GPU fragment work owns analytic moving normals, equirectangular sky reflection
and advancing/breaking foam. Local XZ meters define the water surface and straight
shoreline (`dot(localXZ, shoreNormal) - shoreOffset`, positive toward open water).
This first version is opaque and for horizontal planar surfaces, with PBR
metallic zero and no Toon, outline, emission or normal/metallic-roughness maps.
Base-color texture/tint, ambient occlusion and bounded point-light response retain
their existing material semantics; they must not disappear in the water branch.
It does not implement refraction, scene-object reflection, depth-derived foam,
displacement silhouettes or buoyancy. The chosen sky image is explicit; changing
a background object does not implicitly replace the water's reflection resource.

Presentation time comes from the committed native fixed Tick, converted to seconds
in the existing scene uniform. A host pause freezes it; scene/session reset follows
the authoritative Tick. No wall clock enters simulation. No new thread, dynamic
mesh rebuild, per-Tick material cloning, texture decode/upload or GPU readback.
Existing content hash/device-generation residency and resource retirement apply.

## Frozen baseline and acceptance

Baseline: beach coast source a6538d0bbc0bc48e25eb8b281cf0702e7a130c470f1badbc777bcf018e79ae1c;
published GLB fb2de204bc9ff12bb0cdd669d0121233ef5b1b50c2573b7d35d8c7cd36324132.
It has static color texture and foam geometry, no dynamic water feature.
Keep original assets/source and failures in artifacts/water-material-20261026.

- Validate recipe/shared source, dependency closure, GLB/native rejection and
  neutral GPU images at equal/different times, views and foam settings.
- Use the normal Studio/Player renderer; inspect actual beach imagery and motion.
  Remove replaced static surf strips through the authoring transaction.
- Compare warm same-load CPU/GPU timings with water disabled/enabled, record
  resolution, hardware/build identity, samples and resource work counters. Report
  failures/tails and distinguish renderer cost from physical input/display latency.
- Check input and stop/reopen lifecycle; verify resources do not reupload as time
  advances. Keep necessary validation and failure propagation intact.

## Scoped result — 2026-10-26

Status: IMPLEMENTED_AND_VERIFIED for native water /1 in the current beach scene.
This is not stable-60Hz or physical input-to-display qualification.

Source, publication and runtime catalog were applied through the existing Studio
Copilot ChangeSet workflow. Model source transaction:
`c1cb01cd-f253-4f59-a952-912e9e9484d5`; atomic publication/catalog transaction:
`57fc83ca-ddab-4b30-bfae-d3a7707f1d56`. Final source:
`cff8878e63e4ddca109d2b291b48928021dc9f67fd38b08f419e86b6e347f631`.
Final Electron-host GLB:
`d68722b5200030147bf332ec45aebd7dd7c95b205713559c6431785185aa7221`.
Six static surf bands were removed; remaining model geometry and gameplay were
preserved. The runtime catalog is `assets/runtime-catalog.json`, not a scripts
catalog. Project validation passed for 71 objects without diagnostics.

Evidence directory: `artifacts/water-material-20261026/`.

- Authoring/shared/schema/export checks: 20 passed; native admission: 13 passed;
  Rust water contract: 1 passed; existing GLB checks: 13 passed, 2 explicitly
  ignored GPU cases. Existing AO/native material regression: 27 image cases.
- Final native GPU test executed its explicitly ignored opt-in case: four scenes
  passed, equal-time images identical, advancing-time images changed only where
  expected. Separate foam/reflection and base-color/AO/point-light image contrasts
  passed. No recurring resource read/decode/upload or instance rebuild during
  water animation; resident payload returned to zero on release.
- Actual ordinary Studio Run and standalone Player accepted start/fire inputs.
  Studio also accepted weapon selection and game reset. Host pause froze Tick
  2130 and two whole-window captures exactly; resume advanced the Tick. Stop
  released simulation, audio, renderer and window without a forced kill. Reopen
  started a new owner with the same project revision. An immediate reopen status
  query returned BRIDGE_BUSY; the subsequent status confirmed running/error-null.
- Actual ordinary-window water captures changed 6481 pixels in the selected sea
  ROI. `ordinary-game.png` is the gameplay camera. `water-motion.gif` is 36 native
  frames from an explicitly different near-shore diagnostic camera, not a changed
  game camera or generated artwork.
- Template initialization was actually composed into an isolated fixture and
  includes the new `water.md` reference and its material-reference link.

Final build/source hashes are in `accepted-build-binding.json`; measurements use
debug Vulkan on RTX 3060 Laptop GPU / NVIDIA 592.00 at 1280×720. In a warm
same-geometry comparison (300 samples each), water disabled/enabled GPU main-pass
P95 was 3.6608/4.040704 ms; CPU submission P95 was 3.4854/3.9282 ms. This bounded,
sequential run includes system variance and is not a universal shader budget.
The before/after scene comparison additionally removes geometry; do not attribute
that saving to the water shader. Cold allocations and screenshots are excluded
from these warm cost samples. Offscreen GPU reports intentionally lack swapchain
receipts; they qualify main-pass work only.

The actual Player run recorded 1799 presentations, with the first 120 excluded
from warm statistics. It includes the menu and first-wave gameplay. Mean
submission rate was 59.53 FPS; interval P95/P99/max was 17.991/18.513/84.582 ms.
GPU main-pass P95 was 1.73568 ms. Two synthetic window-input events reached a
matching presentation submission in 11.016 and 75.666 ms. They establish response,
not an input-latency distribution or physical latency. Whole-frame/input tails
remain; their cause is not established by this feature's measurements.

The legacy `--profile-frames` observer parks presentation at its recording limit;
the window was closed normally and that post-limit wait is excluded. The current
`native-host-observation` observer is preferred for future scheduling work. No
observer/affinity change was installed in the ordinary path. Initial missing-GPU-
identity and invalid point-light-fixture failures are retained alongside their
targeted corrections. Tripo and listening acceptance remain deferred.

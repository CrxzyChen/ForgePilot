# P43-03 texture channel audit

2026-09-11. P43-03 engineering acceptance completed by the consolidated audit
below. This is not Copilot production, final art or complete P43/P44 acceptance.

## New reproducible combination check

`npm run check:p43:channels` builds current workers and creates a fresh plane
with base color, emissive, normal, packed metallic/roughness, and occlusion maps.
No provider, private project or historical artifact is required for this command.

`artifacts/p43-texture-channels-CEMM2S/result.json` proves:

- All five channels coexist in source export, strict GLB import, reexport and
  the packaged resource-preview worker. Normal tangents are present.
- Each channel retains its image hash and individual sampler through reimport;
  PBR factors, normal scale, AO strength and emissive factors survive.
- Missing source images and missing/tampered imported snapshots are rejected
  for every channel. Missing UV0 is rejected. Derived operations do not mutate
  the input document.
- Invalid wraps, min/mag filters, strings, undefined filters and NaN are rejected
  per channel. All supported minification filter values remain accepted.

The check initially failed because `buildImportedGeometry` accepted an invalid
sampler. glTF ingestion checked it, but the derived entry did not. That shared
preview/export boundary now rejects invalid values instead of passing them into
GPU binding keys. This does not add new sampler modes or change valid rendering.

The existing import geometry check also had an obsolete BLEND rejection
expectation. It now rejects a MASK-only cutoff on BLEND and accepts the valid
BLEND case with preserved alpha. Geometry/mirror/normal regression passes.

## Focused runtime evidence

- `p43-texture-space-H2WaP3`: real Electron GPU samples distinguish sRGB from
  linear data, including alpha retention. Not an artistic material acceptance.
- Expanded `p43-texture-space-i5wUll` adds actual U/V samples outside 0–1:
  repeat, clamp and mirrored repeat, plus nearest versus linear filtering.
  All expected bytes pass within one unit. It reuses the same ImageData for
  sRGB/linear uploads, but does not test a complete multi-channel material's
  simultaneous GPU resource cache or native Player sampler parity.
- `p43-tangent-bundle-x8Ke8o`: Node, bundled renderer and Worker produce exact
  tangent results for flat, mirrored and rotated charts.
- `p43-normal-resource-5BSqv8`: rebuilt resource Worker, real image loader and
  Scene GPU compared with the unchanged patterned native fixture
  `p43-normal-native-uF4nLj`. Five cases pass, mean interior RGB error below
  0.036/255, no sampled channel error over 3. Historical native captures were
  reused, not represented as a fresh Player run.
  The new Scene normal capture was inspected; asymmetric light regions remain.
- Tangent source checks, AO source/schema/dependency enumeration, bitmap
  hash/budget/cancellation checks, imported geometry/material/override checks,
  TypeScript, affected lint and Electron build pass.

## Consolidated acceptance audit

Publication follow-up: `p43-texture-publication-KARVXu` extends the real
registry/ChangeSet/bundled MCP scenario to five simultaneous channels sharing
one image. Strict reimport confirms the same owned image hash in every channel,
and the GLB embeds it once. Missing dependency is invalid; changed bytes block
an already-approved application; registered replacement makes the model stale;
rebuild and exact artifact rollback preserve the shared replacement image and
the model source. This is a fresh empty-3D test project, not Copilot authorship
or GPU cache correctness. The scenario is now part of `check:p43:channels`.

GPU alias follow-up: `p43-normal-preview-pNgjPm` compares a five-channel PBR
material using a shared image identity against identical image bytes under
separate channel identities. Model Editor GPU captures are byte-identical and
visibly differ from the untextured baseline. Patterned normal direction,
mirroring, authored tangents, zero/removal and failed-update recovery regressions
also pass. This establishes Model Editor cache isolation, not native Player
sampler parity or full game delivery. Run `check-p43-normal-preview.ts --pattern`
to reproduce from generated fixture data without prior artifacts.

`p43-normal-native-pri4Oz` and `p43-normal-resource-HQL27n` add fresh native
Player and bundled Worker/Scene captures for both five-channel cases. Each is
compared to the fixed Model Editor view; interior RGB mean error is below
0.1/255, with no sampled channel delta over 3. Native shared/separate texture
bindings are pixel-identical. Native combined screenshot inspected. This is a
synthetic curved surface with fixed lighting, not a game or art acceptance.

| P43-03 requirement    | Evidence and boundary                                                                                                                                                               |
| --------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Five texture channels | CEMM2S strict roundtrip/worker plus pNgjPm → pri4Oz → HQL27n simultaneous GPU material                                                                                              |
| Color/data spaces     | i5wUll analytical sRGB/linear GPU samples; shared identity produces exact separate-binding output                                                                                   |
| Sampling              | i5wUll repeat/clamp/mirror, nearest/linear and explicit mip samples; CEMM2S all channels preserve sampler and reject invalid values                                                 |
| Native sampler/mips   | Current `cargo test -p ai-game-player static_mesh_gpu::tests --offline` passes all 3; filter/wrap mapping, non-mip LOD clamp, linear-light color mips, data mips and odd dimensions |
| Tangents              | Source mirrored/rotated/seam validation; x8Ke8o Node/renderer/Worker exactness; patterned authored-frame sensitivity in fresh native/Scene comparisons                              |
| Dependency closure    | CEMM2S per-channel missing/tampered snapshots; KARVXu shared dependency publication/CAS/stale/rebuild/rollback; HQL27n real Worker image decoding and stale artifact rejection      |
| Native ingestion      | Current `cargo test -p ai-game-player static_glb::tests --offline`: all 12 pass, including embedded UV/image/sampler, bounded channels and malformed input                          |

Native wrap/filter mapping is unit-tested, while all-mode wrap sampling pixels
are tested in WebGL; this does not assert exhaustive cross-backend sampler pixel
equivalence for arbitrary assets. Current native default-sampler multi-channel
captures pass. Broader lighting/material/scene equivalence remains P44-04.
Native material workspace/generated-resource binding remain P43-05;
transparency remains P43-04. The full P43-03 item is closed from these combined
source, protocol, dependency, GPU and runtime results, not one isolated check.

Required `npm run check` passed environment/license/protocol/UI contracts,
format/lint/types and P14, then failed the sandbox desktop entry with GPU exit
`-1073741515`. This is not a passing full suite. Focused normal desktop GPU
checks above passed. No renderer UI changed; previous P15 layout evidence was
not rerun or relabeled as current full-suite success.

# P43-04 alpha, sidedness and emission audit

2026-09-11. P43-04 engineering acceptance closed from the evidence below.
No character art, real Copilot authorship or complete P43/P44 acceptance.

## Required behavior and evidence

| Requirement                                 | Evidence                                                                                                                                                                                                                                                                           |
| ------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| OPAQUE/MASK/BLEND source and invalid states | `check-p43-blend-source.ts`: schema/runtime/shared material agree, zero alpha preserved, legacy version/invalid mode/cutoff/BLEND outline rejected. Current native GLB tests from P43-03 preserve OPAQUE/MASK/BLEND and bounds.                                                    |
| MASK factor × texture alpha and depth       | `p43-alpha-texture-D64vcp`: native transparent texels expose rear geometry, surviving texels occlude it; zero cutoff retains zero-alpha texels; rollback pixels exact.                                                                                                             |
| Linear BLEND and ordering                   | `p43-blend-native-clYBmg`, run with `--webgl`: 12 cases in recipe/export/strict import/roundtrip/native/Model Editor/Scene. Reverse node order leaves output unchanged, swapping depth changes the expected composite, zero alpha disappears, opaque depth occludes blends.        |
| Double-sided / mirrored / back views        | Same 12-case test: front/back, mirrored winding and double-sided combinations pass expected center colors across all three renderers. Closed double-sided layers accumulate alpha; they are not falsely treated as a single surface.                                               |
| Cross-object sorting and camera update      | `p43-blend-instances-L8KN3z`: three separately bound resources, seven native/Scene cases in one WebGL session; order reversal, back camera, mirroring and returning to the front all match analytical linear-color expectations. Resource worker is not exercised by this fixture. |
| Emissive texture                            | `p44-emission-texture-VlyfeM`: native/editor independent base/emissive images, sRGB midtone, emissive alpha ignored, exact transaction rollback. Prior five-channel combined Scene evidence remains `p43-normal-resource-HQL27n`.                                                  |
| Accurate human-facing limits                | `p36-model-document-ui-UCQzuw`: actual Material Editor no longer says BLEND is unimplemented; explicit bounded rendering text is asserted alongside save/shared binding/undo checks at 100% and 150%.                                                                              |

## Product limits retained

BLEND composites linear color, tests opaque depth without writing blend depth,
and sorts primitive centers back-to-front. It is not per-pixel order-independent
transparency or refraction. Intersections, coplanar surfaces and self-overlap can
be incorrect; double-sided closed surfaces accumulate opacity, as exercised by
the fixture. BLEND does not cast opaque shadows and positive outline width is
rejected, not silently discarded. Arbitrary intersecting surfaces are not claimed
visually correct by the passing separated-layer tests.

The Material Editor had a stale generic paragraph claiming half-transparent
blending was unimplemented despite its enabled BLEND controls. This was corrected
using the existing paragraph primitive and Midnight Workshop styling; no theme,
layout token or rendering algorithm changed. Template authoring/import skills
already explain the ordering boundary and were inspected but not edited here.

The complete P15 desktop quality run exited 0 (`p32-plan-status-ui-s85r9d`),
including review/rollback and Goal/Plan geometry. The material 150% capture was
inspected: dark styling is preserved, while the narrow central viewport and
scrolling remain P43-05 workspace concerns, not improvements claimed here.

Full material/UV workspace and generated texture binding remain P43-05. Broader
lighting, shadows, outline and rendering equivalence remain P44. Native UI smoke
is not final visual acceptance. Reproducible focused command:
`npm run check:p43:alpha` (normal desktop GPU permissions needed).

Required `npm run check` passed contracts/format/lint/types/P14, then stopped
at sandbox GPU initialization (`-1073741515`). The normal-desktop P15 quality
run above passed; this is not reported as a monolithic full-suite pass.

# V03 — Particle medium /1

Status: PASS_SCOPED (2026-10-27). [Source-bound acceptance](../../artifacts/particle-medium-20261027/acceptance.json).

## Frozen contract and baseline

`render:particle-medium` is an explicit companion to one `render:burst3d` and
its static mesh, admitted only by `game-project/10` / `native-player/15`.
Its version is `native-particle-medium/1`; fields are `softDistance` (0–10
scene units), `density` (0.01–4), `lighting` (`unlit` or `smoke`) and
`scattering` (-0.5–0.6). Unknown fields and unsupported versions fail.
The companion owns lighting: the burst must select `unlit`; smoke requires
an alpha surface, while unlit also supports additive surfaces. Mesh surfaces
are rejected. Disabled components retain validation but produce no medium.

Soft distance is measured in world coordinates, independently of camera near /
far planes and emitter scale. Density changes optical opacity, not emission
count. Emission timing remains deterministic simulation ticks. A medium change
invalidates retained detached emissions; immutable committed snapshots own the
appearance. No renderer handles enter the authoring protocol.

## Pipeline and ownership

Opaque color/depth precede transparent surfaces. Transparent rendering loads
the color attachment and samples the same multisampled depth as a read-only
attachment. It does not copy depth, draw opaque geometry twice, or read back
GPU data. Logical `opaque.color` and `scene.color` are successive versions of
one physical HDR attachment. Display imaging remains after transparent color.
ScenePipeline owns depth sampling bindings; resize replaces the binding and
session retirement drops its retained texture reference. Singular camera
matrices fail preparation before submission.

Smoke uses environment diffuse irradiance, directional light/shadow and bounded
point lights with a view/light scattering phase. It does not use the billboard
normal as a fake volume normal. This is a lit particle approximation, not
volumetric transport, self shadowing or smoke simulation. Existing burst-only
materials retain their versioned appearance.

## Acceptance required

Neutral GPU cases: depth intersections, perspective/orthographic scale, light
and shadow response, additive/unlit, resize and retirement. Authoring/runtime
admission must agree. Integrate beach smoke, dust and explosions through
reviewed changesets; compare ordinary Studio and bare Player visuals, input,
pause/resume/restart/close, resource reclamation and paired render cost.
Do not infer stable 60 Hz or heard audio from render-pass measurements.

Baseline: V02 acceptance in `artifacts/environment-lighting-20261027/acceptance.json`;
V03 preserves game source and executable under `artifacts/particle-medium-20261027/before*`.
Initial failures: hard depth intersection and camera-facing flat smoke lighting;
no V03 GPU or lifecycle evidence existed at contract freeze.

## Implemented ownership and retirement

`visual/particle_medium.rs` owns detached admission; `SpriteSurface` contains
only the prepared four-float appearance. `particle_depth.rs` owns the camera
uniform and depth binding, invalidated by camera/target identity. The shared
scene planner replaces the former combined main pass with opaque and transparent
stages, preserving transparent sorting and display UI composition. Unused
single-sample sprite capture variants were removed; captures still exclude sprites.
Descriptor, compiler/native admission, TS/Rust projection, retained-emission
invalidation and instance-byte budgets cover the new appearance. No game IDs
enter these modules. Cost is 16 bytes per sprite and one 64-byte camera uniform;
no depth copy or new image target. Existing emitter/instance/tick bounds remain.

## Measured acceptance

Eleven neutral GPU images cover hard/soft depth intersections, 10× world scale,
near/far changes, orthographic projection, dark/sun/point/environment-lit smoke,
directional occlusion and additive output. At the sampled intersection hard alpha
yields gray 177, soft alpha 35, scaled/clip/orthographic 34. Target accounting,
observation parity, resize rebind, binding retirement and invalid-camera rejection
pass. Six existing burst tests plus detached-history invalidation pass. The older
explicitly ignored GPU residency case stays ignored; this turn separately executes
the paired GPU residency/retirement test.

The beach uses 14 explicit companions through reviewed changesets. Nine replays
cover water firing, single/held sand, destruction, burning, submerged, multiple
targets, pause and restart; authoritative gameplay system state matches V02.
Actual Studio and bare `--package` Player windows verify start/fire/pause/resume/
restart/close. Studio accepted and applied all 10 keyboard events, without
rejection; acceptance-to-simulation P95 is 20.212 ms in this small sample under
concurrent replay, not input-to-visible qualification. All four owners retired.
The first bare pause attempt occurred after loss and was a no-op; a restarted
session explicitly verified pause/resume.

Paired 1280×720 runs alternate V02/V03 snapshots under the same new renderer,
with 30 warmup and 180 measured frames per case. GPU scene span P95 is
2.0163 → 2.0224 ms; CPU render-submit P95 2.4787 → 2.5011 ms. The GPU span includes
water scene captures, opaque, transparent and display stages; it excludes shadow,
uploads, compute, queue wait, presentation and compositor. It does not measure
old/new renderer total overhead. Source read/decode/upload and environment bake
happen once, then reuse; mesh/image resources release on removal. Texture payload
is identical (76,386,360 bytes). Three prior previews remained running;
compilation and replay finished before the samples.

`measure-particle-scale.ts` reports hash-checked geometry, committed affine scale,
lifetime and world velocities with explicit meters-per-unit input. Beach calibration
uses 1 unit/meter: residual-smoke peak 1.319, soft distance 0.08; sand dust peak
2.145, soft distance 0.3; vehicle smoke peak 7.2–9.72, soft distance 0.6. These are
reproducible authoring measurements, not a global engine meter assumption.
Template initialization carries the contract; the installed /10 project reference
was updated while preserving local rules.

Only opaque scene depth contributes to soft intersections. Atlas morphology
remains visible close up; no volumetric self shadows, multiple scattering or new
artwork is claimed. Window capture reached its 1,800-row cap and continued
rendering (5,863 frames); qualification remains NOT_RUN. Full stable 60 Hz,
physical input latency, manual listening and device deferrals remain open.
V04 is the next visual task; N08-09 qualification is not advanced.

References: [WebGPU read-only depth attachments](https://gpuweb.github.io/gpuweb/),
[Unity particle depth fading](https://github.com/Unity-Technologies/Graphics/blob/master/Packages/com.unity.render-pipelines.universal/ShaderLibrary/Particles.hlsl).

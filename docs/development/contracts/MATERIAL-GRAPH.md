# Material graph /1 — 2026-10-26

Owner accepted a versioned material graph → validation → WGSL → existing native
scene pipeline. This is a scoped feature; N08-09 and stable 60Hz remain open.
Baseline: `artifacts/material-graph-20261026/baseline.json`.

## Frozen first slice

- Authoritative graph is JSON in recipe /1.1 or shared material source, version 1;
  published GLB carries `extras.forgepilotMaterialGraph` and the required root
  capability extension `FORGEPILOT_material_graph` version 1. Both used/required
  declarations must match; unmarked graph resources reject. Old native readers
  reject the required extension instead of silently ignoring the effect. The
  native adapter validates this marker before removing it from the disposable
  generic geometry-reader input; standard geometry validation remains enabled.
  Generated WGSL and GPU
  pipelines are disposable. No arbitrary shader source, public GPU handles,
  scripting API, extra runtime, worker or per-Tick compilation.
- Typed DAG, semantic node IDs, at most 64 nodes, no loops; exact fields, finite
  bounded constants, missing references, cycles, types, unused nodes and unknown
  versions reject with addressable errors. Node storage order has no semantics.
  Constants are bounded to ±10000; intermediate arithmetic saturates to ±1e10
  (multiplications remain finite f32); mix clamps its scalar factor to [0,1].
  Explicit outputs clamp baseColor/roughness to [0,1], emission to [0,64]; omitted
  outputs preserve the existing surface value. No wall-clock input is exposed.
- Initial surface outputs: baseColor(vec3), emissive(vec3), roughness(float).
  Inputs: existing surface values, UV, world position, committed presentation
  time. Math: add, multiply, sine, mix, saturate and vector component extraction.
  Existing texture channels remain inputs through the existing surface values.
  Opaque PBR only; water, Toon, outline and alpha changes are rejected in /1.
  Geometry, shadows, new image resources, postprocess nodes and visual graph UI
  are separate later slices, not implied by this implementation.
- Pure authoring validation belongs to resource-validation; source DTO/schema
  belongs to contracts/schemas. Model publication preserves the graph. Native
  GLB admission independently validates and compiles it at resource decode.
- Scene pipeline owns device-local variants, keyed by generated program hash,
  bounded to 16 live graph programs; existing factory/encoder is shared. Prune
  absent programs, release on scene retirement and recreate after device loss.
  Shader/pipeline failures propagate before presentation; no silent fallback.
- Runtime time only updates the existing scene uniform; equal committed time
  must render identically. No graph evaluation in simulation or window input.
- Existing materials keep their original shader behavior. External glTF/WebGL
  fidelity is explicitly unsupported; imported editing must reject lossy graph
  conversion. No current user game is silently rewritten.

## Acceptance

1. Shared source/recipe/schema/export agree; meaningful invalid DAG cases reject
   in both TS and native admission, including rejected unsupported combinations.
2. Real native GPU renders spatial and temporal effect, exact repeat at equal
   time, unchanged warm compile/upload counts; removal/re-entry, resource revision,
   scene retirement and reconstruction checked. Existing water remains valid.
3. Ordinary Studio/Player consume the same published fixture and demonstrate
   pause/resume/close with bounded performance evidence. Distinguish offscreen
   pixels, ordinary frame timing and unmeasured physical input latency.
4. Record failures, source binding and remaining scope; no stable60 qualification
   inferred from the new effect. A visual editor is not claimed complete.

## Subsequent construction order

- [ ] Node editor operates on this graph source through existing reviewed material
  mutations; previews identify native capability rather than promising WebGL parity.
- [ ] Extend typed texture/normal/view inputs with explicit resource dependencies
  and invalidation; migrate reusable water math only when the required nodes exist.
- [ ] Add a separately versioned postprocess graph domain, with declared scene
  textures and pass dependencies. Do not expose raw GPU passes to guest scripts.

These are later deliverables, not an additional active roadmap or continuous Goal.

## Scoped result

IMPLEMENTED_AND_VERIFIED_SCOPED. Source, binaries, raw observations and failures:
`artifacts/material-graph-20261026/`. No new runtime, dependency or thread;
Renderer itself is unchanged. The existing mesh pipeline factory now serves both
default material variants and graph programs; the scene pipeline owns the cache.

- 27 authoring/schema/export checks pass, including schema embedding parity,
  source binding/removal, required capability marker and rejected combinations.
  Two native compiler tests pass. The opt-in native GPU test was actually run:
  15 hostile DAG cases reject through compiler and GLB admission; unsupported
  alpha, even zero-width outline metadata and missing capability declarations
  reject. Node order preserves program identity; revision changes invalidate it.
- Actual 720p native frames: 88,373 pixels change with time, equal time repeats
  exactly. 180 warm frames keep one read/decode/upload and one graph compilation.
  Revision, removal/re-entry, resize, release and explicit device destruction /
  reconstruction pass. Ordinary material and water /2 frames remain pixel-identical
  to the frozen original executable. Automatic hardware-loss recovery is untested.
- Studio ordinary top-bar Run displays the same graph. Pause at Tick 2917 gives
  two identical full-window images; resume changes 99,262 pixels. Stop retires all
  four owners; reopening has a fresh owner and closes normally at Tick 5162.
  Standalone Player holds Tick 1200 during an 8-second pause and closes normally
  at Tick 1681, with simulation/audio/render/window retired. This fixture has no
  audible content and does not measure physical input latency.
- Bounded ordinary samples: 900 retained per host, discard 120 warm-up records.
  Player GPU/CPU P95 0.324/1.832ms, present interval P95 17.683ms, max 44.570ms;
  Studio GPU/CPU P95 0.113/1.758ms, interval P95 17.911ms, max 18.786ms.
  CPU means observed complete host presentation work, not total elapsed latency.
  Both raw GPU profiles remain INCOMPLETE at capacity: 756 / 3452 later
  submissions were omitted while presentation continued to 1656 / 4352 frames.
  One box with 15 graph nodes is not the coast-game performance workload; the
  original Studio/game remained running in the background. Stable60 is NOT_QUALIFIED.
- Type checks and current actual dependency guard pass. The first guard run's
  four cases passed but its source changed during capture, so that overall FAIL
  is retained and replaced by a later immutable-source PASS, not relabeled.
  Initial assertion wording, test fixture camera fields, wrong diagnostic snapshot
  path and a second Studio blocked by the project lock are preserved as failures.
- Windows locked the active default Player executable. Candidate binaries used
  an isolated output and an ordinary isolated Studio installation layout, with
  matching hashes. Source is integrated; the user's running original client and
  its default binary were not replaced. The Studio bundle was rebuilt after the
  final publication change; its earlier loaded test process exercised ordinary
  preview of the final generated resource, not a new graph-editor UI.

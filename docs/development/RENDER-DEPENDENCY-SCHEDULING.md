# V06: dependency-driven passes and output acquisition

Frozen 2026-10-28 before implementation. Internal rendering refactor only;
no game, shader arithmetic, public SDK, thread or device-policy change.

## Responsibilities and removal contract

- Effects declare resource reads/writes and export borrowed target views. The
  common frame catalog validates unique exports, capacity and missing targets.
  Opaque and transparent modules resolve semantic HDR/depth targets themselves;
  the central pipeline must not extract imaging views and wire peers together.
- The bounded scheduler compiles one dependency order, including availability of
  the platform output. Raster, compute and copy commands may interleave according
  to dependencies. Only output-dependent work waits for acquisition; persistent
  offscreen captures, HDR and depth do not depend on a window image.
- Platform acquisition/submission/presentation remain with the renderer. A
  skipped/failed acquire drops unsubmitted commands; pending environment work
  remains pending until submission. Resource versions, depth feedback protection,
  invalid compositions, capacities, device loss and retirement remain enforced.
- Static typed construction of built-in modules remains the ownership root.
  Removing it would require runtime type lookup without a current use case.
  Pass ordering and cross-module target wiring must not be encoded there.

Delete `Phase`, `compile_phased`, producer/target partitions, phase-specific
dispatch, and central imaging target indexing. Do not retain fallback executors.
Private shader binding ABI and explicit built-in construction are not dynamic
plugin registration. This change does not add transient texture aliasing.

## Validation and cost

Baseline: `artifacts/render-dependency-scheduling-20261028/baseline.json`.
Preserve original missing-input, duplicate-writer, feedback, cycle and capacity
assertions. Replace the obsolete phase prohibition with assertions for actual
deferred-output dependencies; cover raster→compute→raster order, independent work
before acquisition and transitive output consumers. Use a neutral actual GPU
dependency/readback check and existing effect lifecycle tests. Compare frozen
ordinary-camera snapshots and exercise ordinary Studio/Player input, pause/resume,
restart and close. Same-content interleaved performance samples report CPU and
GPU scopes plus static resource work and residency. No stable60Hz, physical
input-to-photon or subjective listening qualification is implied.

The catalog and schedule are frame-local and bounded (32 passes/32 target exports).
Views are borrowed, no extra images or world copies. Measure transient CPU
allocation/lookup cost through the same render entry; no assumed-free abstraction.

## Implemented ownership map (scoped acceptance)

| Removed coupling | Replacement owner / behavior |
|---|---|
| `Phase`, phase arrays and `compile_phased` | `plan.rs` validates reads/writes and emits one ordered sequence with a deferred-output availability step |
| Producer-only early loop and color-only late loop / `ReadyFrame` | One resumable executor; encoding failure marks the frame failed, and incomplete/failed frames cannot finish |
| Central `imaging.targets.views[0/1]` wiring | Imaging exports `hdr.msaa` / `hdr.resolved`; geometry and transparent consumers resolve their declared target names |
| All raster passes delayed until acquisition | Persistent scene depth is imported separately from the platform output; captures/HDR/transparency encode before acquisition |
| Central selection of opaque/transparent/capture binding reads | Each consuming effect chooses its own usage and declares dependencies from the contributed sources |
| Executor reading `particle_depth.binding` | The transparent pass carries its own read-only depth binding |

At the current built-in scene, dependencies produce shadow/environment,
refraction/reflection (when active), opaque HDR, transparent resolve, output
acquisition, and imaging/UI. Offscreen encoding is earlier on the CPU, but GPU
submission remains one validated command buffer after successful acquisition.
No parallel GPU queue, earlier GPU submission or removed presentation fence is
claimed. Timestamp scopes retain the same color-pass boundaries; an encoder
dropped at acquisition failure does not mark environment baking submitted.

Static construction, preparation and lifecycle calls for the fixed built-in
owners remain explicit. Their registration order is only the tie-breaker for
independent nodes, not a dependency or execution-phase contract. Physical target
names identify borrowed storage; logical read/write names identify frame versions.
This is a private bounded schedule, not automatic physical alias analysis or a
public arbitrary-effect/plugin system.

V07 subsequently replaces the individual lifecycle calls and central resource
inventory policy with effect-owned operations; see [resource ownership](RENDER-RESOURCE-OWNERSHIP.md).
The paragraph above records V06's source-bound boundary, not the later V07 state.

## Acceptance — 2026-10-28

[Source-bound acceptance](../../artifacts/render-dependency-scheduling-20261028/acceptance.json)
records final source/binary/game hashes and retained failures. V06 is complete
within this contract; N08-09 remains the main task and stable60Hz is not qualified.

- Four dependency/binding unit cases and eight actual GPU cases passed (12 total,
  zero failures); three other opt-in cases in the unit filter remain ignored.
  The new neutral GPU case registers consumers before producers, executes raster
  clear → compute inversion → deferred-output raster → copy/readback, and checks
  every pixel. It also checks missing/duplicate/capacity target rejection. The
  same scheduler/execution cursor drives the ordinary frame. Failed execution
  cannot retry or finish; cycles, feedback and multiple writers still fail before
  encoding. Existing water, same-size shadow replacement, environment, particle,
  imaging and cancelled-readback lifecycle assertions remain and passed.
- Five final-binary snapshots at ordinary game camera positions (restart, burning,
  sinking, multi-target and held sand impact) are byte-identical in all RGBA
  channels to V05. [Pixel comparison](../../artifacts/render-dependency-scheduling-20261028/visual-comparison.json).
- Ordinary Studio preview and bare Player both visibly verified ready/start,
  gameplay pause/resume, muzzle flash with ammo 350→349, restart restoring health
  100/ammo 350, and normal close. Studio host pause/resume also succeeded; all ten
  accepted input transitions applied, none were rejected, and audio/render/window/
  simulation owners retired. [UI coverage](../../artifacts/render-dependency-scheduling-20261028/ui-inspection.json)
  and [lifecycle](../../artifacts/render-dependency-scheduling-20261028/window-result.json)
  distinguish this functional journey from performance qualification. These
  checks overlapped bounded captures/build; the ten inputs are not a statistical
  latency sample. Subjective audio listening remains NOT_RUN.

Same-content BAAB sampling, 1280×720, two renderers per block, each 30 warmup and
180 measured frames: 720 measured frames per binary. Builds, captures and test
windows had finished before this sampling.

| P95, milliseconds | V05 baseline | V06 |
|---|---:|---:|
| CPU submission (completion waits excluded) | 3.309 | 3.247 |
| GPU scene span | 2.482 | 1.786 |
| Snapshot preparation | 1.201 | 1.147 |
| Scene configuration | 0.280 | 0.253 |

The per-renderer GPU P95 varied 1.150–2.498 ms for the unchanged baseline and
1.157–1.826 ms for V06. No clear regression was observed; these samples do not
establish a causal speedup. Background load and power were not controlled.
[Full blocks, counters and measurement scope](../../artifacts/render-dependency-scheduling-20261028/performance-summary.json)
and `machine.json` / `gpu-clocks.csv` preserve the comparison conditions.

Static model/image read/decode/upload and environment bake counters are identical
across all eight runs. Observed resource/target payload is unchanged at 310,801,576
bytes, with no extra texture targets. Removal retires meshes and environment
resources. This is logical observed payload, not total driver/allocator memory.
The new catalog borrows views; small frame metadata allocations are included in
CPU timing rather than claimed free.

GPU timing covers the existing scene span, excluding shadow, upload, compute,
queueing and presentation; CPU timing excludes completion waits. Raw offscreen
GPU reports retain INCOMPLETE/CAPACITY_OR_UNPRESENTED_SUBMISSION. No full-frame,
scanout, input-to-photon or sustained 60Hz qualification follows from this test.

Initial compile failures and the neutral fixture's half-value UNORM rounding
failure remain in the acceptance record. The latter expected 127 but observed
128; the fixture now uses exactly representable magenta/green endpoints to test
dependency execution. Production colors/shaders and original assertions were
not relaxed to accommodate that fixture error.

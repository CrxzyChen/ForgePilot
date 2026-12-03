# Native scene pipeline composition — 2026-10-26

Owner request: remove water recognition, capture ownership and pass orchestration
from the main Renderer; use ordinary Studio/Player and retire replaced code.
Active roadmap remains N08-09. This scoped refactor does not qualify stable 60Hz.

Subsequent owner request: the imported-shadow boundary below describes this
water migration baseline. Its replacement is tracked separately in
[SHADOW-PIPELINE-COMPOSITION.md](SHADOW-PIPELINE-COMPOSITION.md); the original
evidence and timing scopes remain unchanged.

## Frozen behavior and ownership

- Material /1 and /2, source/GLB admission, optical shader and authored game remain
  unchanged. Preserve horizontal/coplanar rejection, transparent exclusion,
  committed-time pause, mirrored winding, alpha ordering, shadows and UI ordering.
- Renderer retains device/surface acquisition, resident resource preparation,
  submission and diagnostics. It must not inspect water parameters or choose
  refraction/reflection passes, nor hold their targets or render pipelines.
- The native scene pipeline owns shared mesh pipeline variants and a bounded
  composable pass plan. Passes declare target writes, sampled-resource reads,
  view/bindings and draw selection. Validate dependencies/feedback before encoding;
  main scene and auxiliary views use the same executor and mesh encoder.
- The water feature owns material recognition, plane validation, optical buffers,
  capture targets/bindings and pass declarations. It borrows prepared mesh data,
  never the live world or the whole Renderer. No duplicate skinning, reads/uploads,
  new worker, public SDK, runtime or fallback path.
- Existing shadow preparation remains the producer of an imported shadow input;
  this is a concrete scene-pass composition boundary, not a claim that all render
  features now use a general-purpose render graph or plugin system.
- Target identity is device-local and viewport/format keyed. Remove/recreate on
  feature absence, resize and renderer retirement; device-loss retirement must
  not allocate new GPU objects. Resource observations retain existing meanings.
- Bounded GPU profile /3 includes auxiliary views and main scene; /2 remains main
  only. On-demand mainRenderPassMs excludes auxiliary views. Preserve failure and
  capacity status instead of relabeling incomplete samples.

## Migration and verification

1. Move shared mesh pipeline construction/encoding to the scene pipeline; delete
   Renderer fields/factory/encoder rather than forwarding to them.
2. Move water detection/resources/declarations to the feature. Delete root
   water_scene module and Renderer-specific allocation/selection/encoding blocks.
3. Execute ordinary and auxiliary scene passes from validated dependencies, with
   ordered main draws and prepared auxiliary draws; preserve visibility counters.
4. Verify dependency/feedback failures; real GPU image equivalence with frozen
   baseline, water/no-water/resize/removal/re-entry/shadow binding and retirement;
   ordinary Studio/Player input, pause/resume/close/reopen, bounded performance.

Baseline sources/binary: `artifacts/render-pipeline-20261026/baseline.json`.
Previous failure/performance evidence: `artifacts/water-surface-20261026/`.
## Scoped result

Status: IMPLEMENTED_AND_VERIFIED_SCOPED. Evidence directory:
`artifacts/render-pipeline-20261026/`. No new runtime, dependency, thread,
material/SDK version, game-content write, packaging or release was introduced.

- `platform/renderer.rs` shrank from 1669 to 1259 lines. Deleted its water fields,
  detection loop, capture factory, special two-pass loop, mesh encoder and main
  draw body. Deleted the root `water_scene.rs` module, without forwarding sources.
  `migration.json` and `renderer.diff` bind the exact before/after, rather than
  claiming that every line moved is a net reduction in total source size.
- `platform/render_pipeline/mesh.rs` owns the shared pipeline variants/encoder;
  `water.rs` owns optical resources, material detection and pass declarations;
  `plan.rs` validates bounded read/write dependencies; `mod.rs` executes the same
  pass descriptors for main and auxiliary views. No whole Renderer/world access.
  Already-resolved mesh references are reused; no repeated cache resolution,
  animation evaluation or static upload is added by auxiliary views.
- A frame declares at most 32 passes (currently one or three); the bounded plan
  is compiled per frame. No public plugin API, cross-frame graph compiler, general
  transient texture allocator or automatic GPU parallelism is claimed. The
  existing pre-acquire shadow producer is an imported dependency, not migrated.
- Compilation passed after correcting borrowed bind-group references; the first
  failed compiler log is retained. Ten current Rust test functions passed:
  dependency/plane tests 2, visibility 3, actual target resize/accounting 1,
  ordinary shadow receiver 1, skinned mesh 1, sprite 1 and water GPU harness 1.
  Opt-in GPU cases were explicitly executed, not counted from ignored defaults.
- Six native 720p scenes are pixel-identical to the frozen old binary. Extended
  water GPU cases verify equal-time repeatability, moving time, stable resource
  work, resize, feature removal/re-entry, equal-resolution shadow replacement and
  retirement. Two incompatible-plane CLI cases retain addressed rejection.
- Studio ordinary top-bar Run: start, weapon switch and fire (20 to 19 shells,
  score 100); pause Tick 1400 freezes two full-window images exactly; resume and
  normal stop at Tick 2038 retire simulation/audio/render/window. Reopen uses a
  new owner and unchanged project revision. Standalone Player uses the identical
  prepared game package, accepts Enter/Space and exits normally with all four
  owners released, exit 0, no forced termination.
- Sequential same-load offscreen /2, 60 warm-up then 300 samples: first old/new
  GPU P95 2.168/3.037ms, CPU submit P95 3.994/4.589ms. Reverse-order new/old GPU
  P95 2.173/2.451ms, CPU P95 3.935/3.780ms. GPU medians in the two old runs were
  1.559/1.056ms and new 1.824/1.554ms. Keep all raw runs: run-to-run variability
  prevents a fixed overhead, performance improvement or no-regression claim.
- Ordinary 720p first 1800 retained records, exclude 120 warm-up: GPU scene span
  P95 2.396ms, CPU complete presentation P95 5.684ms, interval P95 17.886ms/max
  116.828ms, mean 59.496Hz; 4 intervals exceed 33.334ms. This does not qualify
  stable 60Hz. Raw profile remains INCOMPLETE: another 1053 submissions outside
  capacity continued to 2853 presentations. All retained records have actual
  paired timestamps/present receipts; no whole-session qualification.
- Enter/Space window decisions 0.210/0.106ms; accepted-to-applied 18.313/18.311ms;
  input to a matching/subsequent Tick present submission 25.035/74.283ms is only
  an upper bound. Physical/pixel latency, listening and hardware device-loss
  recovery were not requalified. Original device-loss no-allocation guard remains.

The persistent authored material and its original limitations remain those of
`WATER-MATERIAL-2.md`; the new owner is the native scene pipeline water feature.

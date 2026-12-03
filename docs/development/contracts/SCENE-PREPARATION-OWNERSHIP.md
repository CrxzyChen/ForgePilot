# Scene preparation ownership — 2026-10-26

Owner request: retire Renderer resource-demand, visibility and ordering orchestration;
verify ordinary Studio/Player images, performance and lifecycle. This is a scoped
implementation, not completion of N08-09 or stable-60Hz qualification.

## Frozen contract before implementation

- A device-local scene preparation owner holds resident asset caches, instance and
  material bindings, animation preparation state and their accounting/observations.
  Asset reads/decodes/admission remain in the resource service; preparation decides
  frame demand, retention, budgets and readiness. It receives borrowed device/queue
  and layouts, never a Renderer, window, surface or simulation world.
- Selection expands imported parts once, reuses instance-local versioned visibility
  caches, and returns borrowed main/auxiliary draw rows. Main-frustum rejection must
  not exclude shadow/water candidates. Opaque, back-to-front blend, then stable 2D/UI
  ordering remains unchanged, including equal-depth and negative-layer overlays.
- Preserve the late validated controller-publication boundary AFTER resource/instance
  preparation and BEFORE bounds/culling/sorting/encoding. No new wait or frame copy.
- Preserve hash/version validation, full-frame eviction protection, resource budget
  limits, async-read cancellation and idle wake after a miss, scene generation
  invalidation, idempotent release and lost-device teardown. Errors continue to the
  existing failed-session owner; no successful empty frame or rollback claim.
- Renderer retains platform target/acquire/submit/readback and GPU interface assembly.
  Remove the migrated state and old loops/methods; no forwarding compatibility owner,
  thread, dependency, runtime/SDK change, or game-specific/content edit.
- Performance instrumentation keeps its spans and meanings. Baseline executables,
  sources and content hashes are frozen in artifacts/scene-preparation-20261026.
  Existing presentation tails, recording caps and unmeasured audio listening remain
  limitations. GPU color timing is not end-to-end latency or proof of stable 60Hz.

## Required evidence

Targeted compilation and tests for ordering/culling, budgets, readiness/replacement,
retirement and animation access; old/new fixed-time GPU images and resource reuse;
ordinary Studio/Player input, visuals, bounded performance and lifecycle. Record
actual executed/ignored/failed cases and bind evidence to source/binaries.

## Scoped result

IMPLEMENTED_AND_VERIFIED_SCOPED. Evidence and binary/source bindings are in
`artifacts/scene-preparation-20261026/result.json`. N08-09 and its performance
qualification remain open; no runtime, SDK, shader, thread or game-content change.

- `render_pipeline/preparation.rs` owns 19 former Renderer fields, frame demand,
  retention/protection, budgets, async readiness, animation preparation and scene
  generation/replacement/retirement. Shared upload context assembly and replacement
  budget arithmetic replace the duplicated implementations. The existing resource
  service still performs asset admission/read/decode/upload; its policy was not
  reimplemented. Animation and UI uploads borrow `Access { state, gpu }`, which
  contains no Renderer/window/surface. Old Renderer resource methods were removed.
- `render_pipeline/selection.rs` owns borrowed per-part selection, main culling,
  stable opaque/blend/overlay order and final rectangle grouping. Instance-local
  visibility caches are reused; auxiliary candidates are retained independently
  of main-frustum rejection. Renderer keeps the late validated pose publication
  before selection and the acquire/submit boundary. No additional draw copy,
  resource upload or instance lookup was introduced. Renderer is 664 lines versus
  1175 before; that is an ownership reduction, not a total-source-size claim.
- Cargo check/build and 19 distinct relevant Rust functions passed: three visibility
  checks, 14 existing GPU resource/instance/UI/animation/target checks, the new
  selection boundary check and the water residency/lifecycle check. Every required
  ignored GPU function was executed explicitly. A repeated water cost run is not
  another unique test. The first new selection fixture incorrectly marked an
  animated-bound scenario static; its failure is retained and the fixture was
  corrected without changing production culling or existing assertions.
- Six fixed-time 1280×720 old/new images are pixel-identical. Resource counters and
  resident payload are unchanged throughout warm frames; scene retirement releases
  them. GPU tests cover stale same-key reads, admission failure, budgets, device
  destruction/recreation, UI cache identity, animation source revisions, target
  resize/removal/re-entry and per-part ordering/bounds invalidation.
- Ordinary Studio toolbar and independent Player both render the actual coast,
  accept Enter and Space (ammunition 350→349), and retire audio/render/window/
  simulation owners without forced exit or session failure. Studio pause holds
  Tick 2769 with identical screenshots; resume changes 18502 pixels. Stop/reopen
  creates a fresh owner and valid initial frame. The original Studio was preserved,
  its game preview restored, and the isolated Studio closed normally.
- Each ordinary profile retains 1800 frames (120 warmup excluded). Studio/Player
  presentation interval P95 is 17.988/17.937ms; CPU complete presentation P95 is
  7.948/7.171ms. Window input decision is 0.052–0.146ms, accepted-to-applied is
  5.198–9.491ms. Matching-Tick present-submission bounds are 12.053/61.246ms in
  Studio and 16.539/98.642ms in Player; these are not physical or pixel latency.
  Raw GPU records remain INCOMPLETE after capacity, with omitted later submissions
  explicitly retained; the bounded records are not whole-session qualification.
- Initial and reverse-order offscreen runs show higher candidate CPU P95 (coast:
  6.155 versus 4.906ms, then 5.987 versus 4.387ms). Preserve both observations.
  To investigate, existing opt-in stage timing was enabled for an additional
  12-second fixed-menu ordinary Player comparison, without inputs: new/old resource
  preparation P95 0.900/0.905ms, collection 0.382/0.378ms, prepare-command
  1.002/1.029ms, render frame 4.883/5.162ms. That limited sample did not reproduce
  a material regression in migrated work; it does not explain away offscreen
  variation or prove a speedup. Both versions still show resource-load long tails.

The extra diagnostic harness first used an invalid `stop` operation (the protocol
requires `close`), then hit the report's create-new protection. Both failed runs
are retained separately; corrected candidate/baseline runs close normally at Tick
720. No production protocol relaxation or overwrite was introduced. Ordinary
commit ledgers are complete, without failures or omissions. Stable 60Hz, physical
latency, actual audio listening and automatic hardware-loss recovery remain
unqualified/unmeasured; explicit device-destroy recovery tests have their own scope.

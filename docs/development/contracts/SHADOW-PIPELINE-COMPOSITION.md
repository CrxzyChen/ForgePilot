# Shadow as an owned scene pipeline producer — 2026-10-26

Owner request: bring shadows into composable scene passes; remove the Renderer
orchestration, verify ordinary Studio/Player visuals, performance and lifecycle.
Baseline: `artifacts/shadow-pipeline-20261026/baseline.json`. Active N08-09 and its
open performance qualification remain unchanged.

## Frozen contract before implementation

- The pipeline owns shadow configuration, projection validation, target identity,
  caster selection/culling, bindings and depth encoding. Renderer prepares resident
  draw inputs and owns acquisition/submission; it must not know shadow pass order.
- Shadow depth plus enable/bias state is an explicit produced dependency, including
  the disabled state. Water views and main scene consume that dependency. Validate
  the complete bounded DAG before encoding and split execution at surface acquire:
  no pre-acquire pass may depend on a target-dependent pass. Dropping an incomplete
  frame never submits its command encoder.
- Preserve shaders, opaque/masked caster rules, winding, controller pose/instance
  reuse, alpha/UI order and semantic configuration validation. No content writes,
  new thread, SDK or game-specific path.
- Preserve target accounting: disabled shadows keep the last allocated depth map
  (initially 512); disable writes zero enable state. Scene retirement clears feature
  configuration and capture bindings; persistent device targets live until device
  owner destruction. Lost-device retirement allocates/writes no GPU objects.
- Resize/replacement refreshes every consumer binding by texture identity. Failure
  is propagated to the existing failed-session owner, not converted into an empty
  successful frame. Resource writes before submit are not claimed transactional.
- GPU profile /2 and /3 retain their color-pass span; on-demand shadow timestamps
  remain separate. Existing performance tails, skips and incomplete records remain
  failures/limitations, not automatically qualified by this migration.

## Required evidence

Dependency/phase failures; actual GPU shadow receiver/mask/mirror/filter behavior;
same-time image parity; disable/re-enable/resolution/replacement/retirement and
invalid configuration; ordinary Studio/Player input, pause/resume/stop/reopen;
bounded same-load timings with source/binary binding. No stable-60Hz claim from a
short sample or headless image test.

## Scoped result

IMPLEMENTED_AND_VERIFIED_SCOPED. Source/binary bindings, raw observations and
exceptions are in `artifacts/shadow-pipeline-20261026/result.json` and its linked
records. No new runtime, thread, dependency, material/SDK version or game edits.

- `platform/render_pipeline/shadow.rs` owns settings, projection, prepared-caster
  selection/culling, resource replacement and depth execution. The GPU backend
  moved into `render_pipeline/shadow_depth.rs`; the old root source was deleted.
  Renderer dropped its shadow fields, factory, selection and encoding blocks and
  shrank from 1259 to 1175 lines. This is not a claim of fewer total source lines.
- At this acceptance revision, a typed depth producer and color nodes share the bounded dependency plan.
  Shadow is no longer an imported input. `PreparedFrame` validates the complete
  graph; only successful pre-acquire encoding produces `ReadyFrame`, which can
  encode target consumers. Drop/error does not submit the caller-owned encoder.
  There are currently two or four nodes, not an extensible public plugin API.
  The `ReadyFrame`/phase restriction was subsequently retired by
  [V06](../RENDER-DEPENDENCY-SCHEDULING.md); original evidence here remains source-bound.
- Consumers borrow the already-resolved mesh/instance rows. No second instance
  lookup, animation pass, full drawable copy or new static upload path was added.
  Scene release resets shadow enable state and retires capture bindings through
  the same owner. Disabled depth-map accounting remains unchanged.
- Cargo check/build and 14 distinct relevant Rust functions passed. Two default
  ignored GPU cases in the unit-filter output were subsequently run explicitly;
  no ignored default was counted as acceptance. Reverse cost sampling repeats
  one already-passed GPU function. The two relocated test names are mapped in
  `migration.json`; existing test runners/source collectors use the new paths.
  Original receiver, mask/mirror, PCF, timing, target, skin and sprite assertions
  remain. Added coverage checks phase violations, invalid settings without a
  successful capture, resolution switching, retirement/re-entry and destroyed
  device teardown without allocations/writes.
- Six 720p scenes plus five shadow/light states are pixel-identical to the frozen
  old binary. Water removal/re-entry, resize and equal-resolution shadow identity
  replacement pass through the ordinary renderer. Original project and isolated
  Studio fixture retain all 153 copied content/instruction files byte-for-byte.
- Studio starts from the ordinary toolbar on a content-matched fixture (the
  original project remains locked by its existing Studio). Enter starts battle,
  Space changes ammunition 350 to 349. Host pause holds Tick 2950 and two full
  screenshots exactly; resume advances and changes pixels. Normal stop at Tick
  3519 and reopening retire all four owners. Standalone Player uses the existing
  ordinary prepared game package, accepts Enter/Space and exits normally at Tick
  3341, exit 0, no force, with all four owners released. Both commit ledgers are
  MEASURED with no failure or omitted events. The original Studio is reopened
  with the new binary and unchanged original project revision.
- First sequential old/new coast-water2 comparison (60 warm-up, 300 samples):
  GPU color P95 6.546/2.946ms; CPU submit P95 6.476/7.129ms. Reverse order new/old:
  GPU P95 2.450/3.147ms; CPU P95 3.068/3.093ms. The first CPU increase does not
  repeat; substantial run variation prevents a fixed overhead or gain claim.
- Ordinary Studio/Player each retain 1800 paired GPU/present records, excluding
  120 warm-up: complete presentation CPU P95 7.341/6.582ms; GPU color span P95
  6.307/6.520ms; present interval P95 18.072/17.973ms, max 69.964/84.714ms; mean
  rates 59.607/59.496Hz. Each has four intervals over 33.334ms. This does not
  qualify stable 60Hz. Raw GPU profiles remain INCOMPLETE at their record limit:
  another 1534/1350 unprofiled submissions continued normally. Sampling includes
  ordinary menu/battle transitions and window automation, not a fixed workload
  or a whole-session qualification.
- Enter/Space window decisions: Studio 0.339/0.109ms, Player 0.222/0.047ms.
  Accepted-to-applied: 8.410/12.302ms and 13.066/10.116ms. Matching-Tick present
  submission upper bounds: 16.700/68.086ms and 19.788/65.903ms. These are not
  physical/pixel response measurements. Color spans still exclude GPU shadow
  execution; the dedicated actual-GPU shadow timestamp assertions pass.
- The isolated Studio close observer timed out after Electron destroyed its CDP
  endpoint; the process was gone without force. Its exit code is unobserved,
  not recorded as success. Both game stop receipts predate that observer failure.
  PROJECT_LOCKED and this observer error remain in `observed-anomalies.json`.

Stable-60Hz, physical input-to-photon, actual listening and automatic hardware
device-loss recovery remain outside this scoped result. N08-09 is not completed
by this refactor. Historical evidence and qualification failures remain intact.

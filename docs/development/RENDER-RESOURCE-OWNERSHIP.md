# V07: effect-owned preparation, retirement and inventory

Frozen 2026-10-28 before implementation. Scope: internal scene pipeline resource
ownership. No game, SDK, shader arithmetic, new runtime/thread or device policy.
Baseline: `artifacts/render-resource-ownership-20261028/baseline.json` (V06).

## Ownership and removal contract

- Each effect resolves its own preparation inputs and owns its resource state,
  configuration, submitted-work acknowledgement and retirement. Water retires
  capture targets and interaction state together; imaging owns HDR retirement;
  environment resolves its source from the admitted resource store. Shadow owns
  light-direction/projection preparation. Do not move these policies to another
  central effects switch or registry implementation.
- The common owner interface broadcasts configuration, submission and retirement
  intentions. Clear shared binding references before retiring effect resources.
  Static owner construction and borrowed frame/pass preparation remain explicit;
  frame-local caster borrows must not become persistent resource-owner state.
- Effects report their owned texture roles and counters. The common inventory
  rejects duplicate roles, duplicate texture identities, duplicate counter names
  and capacity overflow (32 textures, 16 counters). Imported depth is counted by
  its platform owner, never again by the particle consumer. Inventory is cold,
  borrowed and non-mutating; it adds no per-frame resource observation/allocation.
- Preserve diagnostic v3 roles/order/payload/counter semantics. Auxiliary resources
  are tagged by their owner; the central pipeline must not index water/HDR arrays
  or special-case environment counters. Diagnostic serialization and checked
  generic texture-format/byte arithmetic remain shared.
- Device-lifetime fallbacks, disabled shadow allocation and the BRDF LUT remain
  resident across scene retirement as before. Scene-derived targets, bindings,
  jobs and histories are cleared; full device retirement happens with the device
  owner. No zero-VRAM or automatic device recovery claim.

Delete central field resets, nested water retirement/configuration, per-effect
texture role/index composition, environment source lookup/direction extraction,
environment-specific statistics accessor, and old auxiliary inspection helpers.
Retain original validation/failure assertions. Failed acquisition still cannot
acknowledge an unsubmitted environment bake. Dead-device retirement performs no
GPU writes or allocations.

## Validation and cost

Use existing effect GPU lifecycle/replacement/resize/removal assertions plus the
actual target-accounting parity test. Add an actual GPU inventory/retirement/
re-entry case with duplicate/capacity rejection, imported-resource exclusion and
non-mutating observation. Compare five frozen ordinary-camera snapshots; verify
ordinary Studio/Player input, pause/resume/restart and close. Use same-content
interleaved old/new CPU/GPU samples and exact resource-work/payload comparison.
Preserve failures/ignores and source-bind results. Full stable60Hz, physical input
latency, subjective audio listening and total allocator/driver memory remain
outside this scoped acceptance.

## Implemented ownership map

| Removed central policy | Current owner |
|---|---|
| `imaging.targets = None` and HDR role/index mapping | Imaging clears its own targets and reports their stable roles |
| Nested water interaction configure/retire plus separate capture retirement | Water owns the complete operation, including interaction history and target generation |
| Environment source lookup and repeated warm source-key construction | Environment resolves the admitted source only when its version changes and reuses the key |
| Shadow direction extraction and depth texture role mapping | Shadow prepares its own projection inputs and exports its owned depth allocation |
| Central per-effect texture chains / `environment_work()` | Each owner fills the validated cold inventory; generic diagnostics serialize it |
| Water-specific auxiliary inspection methods | Owner-tagged inventory entries support auxiliary resource inspection |
| Per-effect configure/submitted/retire calls and field mutation | Common owner callbacks, with shared bindings released before effect retirement |

HDR targets, water capture/interaction state, particle depth binding and
environment work fields are private to their owning modules. White-box water
assertions use a test-only state probe; no new production forwarding facade is
introduced. Existing effect algorithms and retirement bodies moved into the
owner implementations; the old inherent lifecycle methods/central policies were
deleted rather than retained as a second path.

The owner list is a fixed stack array; configuration/submission/retirement add no
heap registry or resource scan. Inventory allocates only during explicit resource
observation. Static constructors, private shader layout assembly, frame-resource
preparation calls and borrowed pass assembly remain explicit. Shared mesh cache,
common scene bindings, platform targets and asset storage retain their existing
owners; the inventory does not claim ownership of the entire renderer or all
buffer/pipeline/driver allocations.

V08 subsequently consolidates the repeated owner/construction lists and central
frame preparation calls; see [module assembly and preparation](RENDER-MODULE-PREPARATION.md).
The ownership map above remains V07's source-bound description.

## Acceptance — 2026-10-28

[Source-bound acceptance](../../artifacts/render-resource-ownership-20261028/acceptance.json)
records V07 as PASS_SCOPED, including the final production/test binaries, all
changed sources and unchanged game-source hashes. No game branch, new thread,
SDK change or second implementation path was introduced.

- Eleven explicitly selected checks passed: two unit cases and nine actual GPU
  cases; zero failures and zero ignored within those selections. Other filtered
  tests are not claimed as current acceptance. Original effect lifecycle,
  same-size shadow replacement, cancelled readback, resize and target-accounting
  assertions remain intact. The new owner test checks non-mutating observation,
  imported-depth exclusion, retirement/re-entry, repeated retirement,
  duplicate roles/identities/counters, capacities and actual dead-device cleanup.
- The neutral renderer initially reports nine targets / 1,179,720 bytes; a rendered
  frame reports eleven / 1,302,600 bytes. Retirement restores the initial complete
  observation, re-entry restores the live observation, and device destruction
  followed by retirement performs no replacement allocation. Existing device
  fallbacks remain resident; these numbers are logical texel payload, not VRAM.
  [Owner lifecycle evidence](../../artifacts/render-resource-ownership-20261028/gpu-owners/result.json).
- Five ordinary-camera final-binary captures (ready, burning, sinking,
  multi-target and held sand impact) match V06 in every RGBA byte.
  [Pixel comparison](../../artifacts/render-resource-ownership-20261028/visual-comparison.json).
- Ordinary Studio native-preview service and direct `--package` Player both
  visibly passed start, gameplay pause/resume, muzzle flash with ammo 350→349,
  restart to health 100/ammo 350 and normal close. Studio host pause/resume also
  passed. All ten accepted input transitions applied; none were rejected. The
  Studio process retired with no failure/forced exit and all four audio, render,
  window and simulation owners released; direct Player exited 0 with empty
  stderr. [UI record](../../artifacts/render-resource-ownership-20261028/ui-inspection.json)
  and [input/retirement](../../artifacts/render-resource-ownership-20261028/window-result.json).
  This verifies the ordinary preview service, not packaged Electron shell UI.
  Input acceptance-to-application P95 was 16.847 ms over ten transitions during
  functional inspection with concurrent bounded captures; it is not a statistical
  latency measurement. Subjective audio listening remains NOT_RUN.

Same-content BAAB sampling ran after builds, captures and task windows ended.
At 1280×720, each block used two fresh renderers with 30 warmup and 180 measured
frames each: 720 measured frames per binary.

| P95, milliseconds | V06 baseline | V07 |
|---|---:|---:|
| CPU submission, excluding completion waits | 3.787 | 3.319 |
| GPU scene span | 2.566 | 2.099 |
| Snapshot preparation | 1.601 | 1.110 |
| Scene configuration | 0.352 | 0.264 |

Per-renderer GPU P95 varied 1.996–2.656 ms for the unchanged baseline and
1.488–2.383 ms for V07; CPU submission P95 varied 3.259–4.200 and 3.080–3.507 ms
respectively. No clear regression was observed, but background load and power
were not controlled and these batches do not establish a causal speedup.
[Full measurements](../../artifacts/render-resource-ownership-20261028/performance-summary.json),
`machine.json` and `gpu-clocks.csv` preserve conditions and per-block results.

Across all eight runs, model/image read/decode/upload and environment bake work
are identical. Observed resource plus target payload remains 310,801,576 bytes;
persistent targets remain 76,386,360 bytes. No extra texture target is introduced,
and removal releases the measured mesh/environment resources. Resource format v3
roles, order, counters and byte arithmetic are preserved. Inventory allocations
occur only during explicit observation; ordinary frame timing includes the small
fixed owner-dispatch cost rather than assuming it is free.

GPU timestamps retain the existing scene span, excluding shadow, uploads,
compute, queueing and presentation. Raw offscreen reports remain
INCOMPLETE/CAPACITY_OR_UNPRESENTED_SUBMISSION. This does not qualify full-frame
latency, physical input-to-photon or sustained 60Hz; N08-09 remains unchanged.
V07 had no failed build/test cases; V06 failures remain under their original
source-bound acceptance and are not erased by this result.

# V05: public scene bindings and effect-owned frame declarations

Frozen 2026-10-27 before implementation. User-requested internal refactor;
no new public SDK, game content, runtime, thread or shader arithmetic.

## Ownership and removal contract

- Common scene bindings own the scene/light core, validated layout composition,
  bind group identities, view variants, invalidation and retirement. Effects
  contribute only their own layout entries, resources, dependencies and view
  overrides. Water must not own a main scene group or bind shadow/environment.
- Effect modules own resource preparation and their frame pass declarations.
  The frame executor validates dependencies and acquisition phases, then executes
  commands without an environment/shadow/water effect switch. Raster commands
  describe attachments, load/store, geometry and optional full-screen draw.
- Opaque geometry, transparent medium and final imaging declare their own
  inputs, outputs and attachments; water declares only captures and water inputs.
  Static built-in owner construction remains explicit. This is not a public
  arbitrary render-graph plugin API or automatic transient-memory allocator.
- Resource versions (effect generations or actual texture identity) invalidate bindings only on identity changes. Uniform
  value updates do not rebuild groups. Resize, removal, retirement and failed
  preparation preserve existing rejection and no-submit behavior. Capacity stays
  bounded. No changed gameplay rules or special scene IDs.

Retire the old `layout.rs`, water `bind/rebind/main/refraction/reflection` group
ownership, central effect `Pass` enum, effect dispatch branches, central pass
dependency/attachment construction and central shadow texture identity tracking.
Ordinary rendering must use only the replacement path.

## Validation and cost

Baseline: `artifacts/render-pipeline-composition-20261027/baseline.json`.
Compare frozen ordinary snapshots with pre/post binaries, including no-water,
water, shadow, smoke/transparent, damage/sinking and UI. Run actual GPU resize,
resource replacement/removal and retirement checks plus graph/binding invalid
composition checks. Verify ordinary Studio preview and standalone Player input,
pause/resume/restart and normal close. Record bounded same-content CPU/GPU timing,
resource work and allocation changes; no repeated static reads/decodes/uploads
or bind groups after warmup. Preserve failures and sample scope. Full stable60Hz
and subjective audio listening are not inferred from this refactor.

## Implemented ownership map (scoped acceptance)

| Removed ownership | Current owner |
|---|---|
| `layout.rs` and water-owned complete scene groups | `bindings.rs`: core scene/light entries, contributed slot validation, view groups, resource generations and retirement |
| Water binding of shadow/environment/point lights | Each effect contributes only its own entries; common binding cache joins them |
| Central environment/shadow `Pass` variants and dispatch | Effect-declared producer commands; common executor invokes them without effect identity |
| Central opaque attachment/read/write setup | `geometry.rs` declares the opaque pass |
| Central transparent attachment/read/write setup | `particle_depth.rs` declares depth-reading transparent output |
| Central imaging attachment/resolve/fullscreen setup | `imaging.rs` declares display mapping and overlay |
| Water-owned main-scene dependency list | Each binding source declares dependencies by consumer usage; composition joins declarations |
| Central shadow texture identity tracking | Shadow source supplies the actual texture identity, including equal-size replacement |

At the V05 revision, the bounded graph had two execution classes: producer work before window
acquisition and raster work at the target phase. Built-in owners remain explicitly
assembled in `ScenePipeline`; shader binding numbers remain a private compiled
ABI, with effect-owned fallback resources. No public dynamic-effect registration,
automatic texture aliasing, arbitrary compute-after-raster scheduling or shader
feature removal for dry scenes is claimed. New transient CPU lists and two boxed
producer commands replace effect-enum dispatch; their cost is included in the
same-content CPU measurement, not assumed free.

The fixed execution-class restriction is superseded by
[V06's resource-availability schedule](RENDER-DEPENDENCY-SCHEDULING.md).
V05 measurements and acceptance below remain tied to their original source revision.

## Acceptance — 2026-10-27

Source, executable, unchanged game-content hashes and original failure records:
[acceptance.json](../../artifacts/render-pipeline-composition-20261027/acceptance.json).
V05 is complete within this internal composition contract. N08-09 and full
product performance qualification are unchanged.

The common binding owner now installs a complete candidate only after slot,
source, view and capacity validation succeeds. Failed composition retains the
previous groups. Unchanged resources and uniform-only updates reuse groups;
retirement clears the cache. Shadow contributes the actual texture identity:
an equal-size texture replacement must invalidate bindings, even when it does
not pass through a resize counter. The existing replacement assertion remains,
and the new GPU regression checks that replacement rebuilds the groups once.
The earlier serial-only candidate and its evidence remain separately recorded.

- Targeted final executable checks: four dependency/binding unit cases and seven
  actual GPU cases passed (11 total, zero failures). Three other opt-in cases
  encountered by the unit filter remain ignored; they are not claimed as passes.
  GPU coverage includes core-only bindings without water, unchanged-cache reuse,
  invalid composition, equal-size replacement, water resize/expiry/retirement,
  environment versions/consumers, particle depth and imaging/shadow lifecycle.
- Five ordinary-camera snapshots (restart, burning boat, sinking boat,
  multi-target and held sand impact) are byte-for-byte equal in all RGBA channels
  to the frozen V04 images. [Pixel comparison](../../artifacts/render-pipeline-composition-20261027/visual-comparison.json)
  is bound to the final executable; no game or shader arithmetic changed.
- Ordinary Studio preview and bare `--package` Player visibly reached gameplay,
  fired with muzzle flash and ammo 350→349, and closed normally on the final
  binary. Studio host pause/resume succeeded; four accepted inputs were applied,
  none rejected, and audio/render/window/simulation owners retired. Full keyboard
  pause/resume/restart journeys from the earlier candidate are reused only for
  unchanged runtime/input/host code. The final binary rechecked rendering and
  retirement. [Entry coverage](../../artifacts/render-pipeline-composition-20261027/ui-inspection.json)
  records that distinction. Subjective audio listening remains NOT_RUN.

Same frozen multi-target content, 1280×720, BAAB interleaving, two renderers per
block, 30 warmup and 180 measured frames each: 720 measured frames per binary.

| P95, milliseconds | Before | After |
|---|---:|---:|
| CPU submission (completion waits excluded) | 3.224 | 3.052 |
| GPU scene span | 2.676 | 2.458 |
| Snapshot preparation | 1.152 | 1.046 |
| Scene configuration | 0.261 | 0.230 |

[Raw blocks and scope](../../artifacts/render-pipeline-composition-20261027/performance-summary.json)
retain substantial variation: per-renderer GPU P95 ranges from 1.154–2.692 ms
before and 2.409–2.587 ms after. This comparison shows no clear regression; it
does not establish a causal speedup. Background load and power were not
controlled. Initial variable sequential samples, the prior candidate and a
compiler-overlapped sample are preserved, with the latter excluded from the
comparison. The final BAAB run had no concurrent builds, captures or test windows.

Observed resource/target payload remains 310,801,576 bytes; no extra texture
targets were added, static read/decode/upload work is unchanged, and removal
releases resources. These counters do not represent all allocator/driver memory.
GPU timing excludes shadow, upload, compute, queueing and presentation; CPU
timing excludes completion waits. Offscreen GPU reports retain their original
INCOMPLETE/CAPACITY_OR_UNPRESENTED_SUBMISSION status. Neither these measurements
nor the four-input window smoke test qualify stable 60Hz or input-to-photon
latency.

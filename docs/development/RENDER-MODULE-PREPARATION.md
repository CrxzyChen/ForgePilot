# V08: module assembly and owned frame contributions

Frozen 2026-10-28 before implementation. Baseline:
`artifacts/render-module-preparation-20261028/baseline.json` (V07).

## Responsibility and deletion contract

Use one static built-in registration to construct typed effect owners and visit
them. Each effect owns device construction, shared layout contributions and its
frame preparation: update its resources, publish borrowed binding sources/targets
and contribute passes. Geometry contributes the ordinary opaque pass. Keep the
shared mesh encoder/cache separate from effect resources. No dynamic plugin
loading, downcast registry, new runtime/thread or game branch.

The frame draft carries borrowed sources, targets and commands. Resolve named
scene bindings and each pass's usage dependencies only after all contributions
are present. Declaration order does not require producers to precede consumers;
the existing resource scheduler determines encoding order. The draft must not
hold a live world or copy full draw state. Shadow caster references stay in the
current frame command and cannot enter persistent owner state; preserve demand
validation before shadow texture replacement.

Delete central per-effect prepare/declare calls, the separate shadow-frame
handoff, manually enumerated binding sources/layout contributors, repeated owner
lists and old effect declare entry points. Preserve explicit typed construction
as a single internal composition root and the existing private shader ABI.
Shared GPU layouts are exported by their owner with duplicate/missing/capacity
checks, rather than read through peer fields. Resolve once during assembly,
not on each draw.

Preparation failures discard the draft and prevent frame submission; no new
rollback guarantee for prior uniform/resource updates. Existing failed-session
handling remains. Retirement releases shared bindings before effect resources;
failed acquisition cannot acknowledge unsubmitted environment work. Preserve
resource v3 accounting, device fallbacks and validated version identities.

## Cost and verification

Registration is compile-time and owner visits use stack arrays. Module frames
borrow existing resources; no new per-effect box or cloned drawable collection.
Bound source/layout/target/pass metadata; retain the existing command boxes and
per-frame allocations and measure the resulting CPU cost, rather than calling
the abstraction free. Layout collection is device construction only.

Verify meaningful failure/dependency behavior and original GPU effect lifecycle
assertions, including same-size shadow replacement and rejected caster demand.
Compare five frozen normal-camera images to V07; verify ordinary Studio native
preview and direct Player start/pause/resume/fire/restart/close. Interleave old/new
same-content CPU/GPU sampling after all other test activity stops. Bind source,
binary, game hashes, failures and actual ignores. This acceptance does not qualify
stable60Hz, physical input latency, subjective listening or packaged shell UI.

## Implemented mapping

| Previous central decision | Current responsibility |
|---|---|
| Separate constructors, layout contributors and two owner lists | One typed `register!` declaration generates construction and visits; each owner contributes layouts |
| Direct access to the particle-depth layout while constructing mesh pipelines | Particle depth exports `particle.depth`; the shared mesh encoder resolves its own required layout |
| Six effect-specific preparation calls and separate declaration calls | Each owner's frame preparation updates its own resources and contributes borrowed commands/targets/sources |
| A shadow-specific temporary `Frame` passed through `ScenePipeline` | Shadow validates/selects casters and transfers the borrowed frame directly into its producer command |
| Central source array and pre-resolved scene bindings passed to every effect | Draft source publication plus per-pass named view/usage requests; generic resolution after all publications |
| Prepared frame borrowing the entire scene pipeline | Prepared frame borrows only the shared mesh encoder and declared frame resources |
| Graphics capability checks depending on the imaging module constant | Shared internal scene-format contract, still the identical Rgba16Float format |

The coordinator only imports platform depth, collects owner contributions,
resolves common bindings, prepares the shared mesh cache, validates/compiles
resource dependencies and executes the resulting frame. Each effect's old
`declare` entry point is deleted. Existing private resource update algorithms
remain in their owner; they are not copied into a second coordinator.

Preparation is sequential over independent owner state. Shared bindings depend
on completion of all resource publications; pass execution depends on logical
read/write declarations and output availability. This is not a general CPU job
graph or dynamic effect/plugin system. Static shader ABI and built-in modules
remain explicit. Shadow settings and the existing controller admission interface
are not redesigned in this step.

The draft adds one bounded source-vector allocation (three borrowed trait
references for the built-ins, capacity limit eight). Named layout collection is
construction-only, limited to sixteen exports. Shared scene slots, physical
targets and pass limits retain their existing checks. Source metadata and
resolution costs are included in CPU measurement; no resource or per-draw copy is
introduced by this change.

## Acceptance — 2026-10-28

[Source-bound acceptance](../../artifacts/render-module-preparation-20261028/acceptance.json)
records V08 as PASS_SCOPED. It binds final source and executable hashes, the V07
baseline and unchanged game sources. No game branch, thread, SDK or shader
arithmetic was added. Static registration and private shader ABI remain explicit;
this result does not qualify an arbitrary plugin system or CPU task graph.

- Sixteen selected checks actually ran: four unit cases and twelve actual GPU
  cases, all passed, zero failures and zero ignored within these selections.
  Other filtered tests are not claimed as current acceptance. New coverage checks
  named-layout missing/duplicate/capacity rejection, source duplicate/capacity,
  consumers declared before their sources, named binding/usage resolution,
  repeated resolution and missing view/target failure. Existing dependency GPU
  execution, effect lifecycle, observation parity, same-size shadow replacement,
  invalid shadow settings and cancelled readback assertions remain and passed.
- The original caster validation/selection body is byte-identical and remains
  before shadow texture replacement. The GPU shadow case rejects invalid
  resolution/bias without replacing the valid texture; this is not a claim that
  every malformed caster class was exercised.
  [Preservation evidence](../../artifacts/render-module-preparation-20261028/shadow-demand-preservation.json).
- Five normal-camera snapshots (ready, burning, sinking, multi-target and held
  sand impact) match V07 in every RGBA byte.
  [Pixel comparison](../../artifacts/render-module-preparation-20261028/visual-comparison.json).
- Ordinary Studio native-preview service and direct `--package` Player both
  visibly passed start, gameplay pause/resume, muzzle flashes with ammo 350→349,
  restart to health 100/ammo 350 and normal close. Studio host pause/resume also
  passed. All ten accepted input transitions applied, none were rejected; no
  forced exit/failure, and audio/render/window/simulation owners all retired.
  Player exited 0 with empty stderr. [UI record](../../artifacts/render-module-preparation-20261028/ui-inspection.json)
  and [retirement/input](../../artifacts/render-module-preparation-20261028/window-result.json).
  The ten-transition acceptance-to-application P95 of 18.068 ms is from functional
  inspection concurrent with bounded captures, not statistical input latency or
  input-to-photon qualification. Packaged Electron shell UI and subjective audio
  listening were not qualified.

Performance sampling ran after all builds, captures and task windows ended.
Initial BAAB used two fresh renderers per block, 30 warmup and 180 measured frames
per renderer, 720 measured frames per binary at 1280×720.

| Initial BAAB P95, ms | V07 | V08 |
|---|---:|---:|
| CPU submission, excluding completion waits | 3.336 | 3.173 |
| GPU scene span | 2.050 | 2.631 |
| Snapshot preparation | 1.325 | 1.123 |
| Scene configuration | 0.302 | 0.279 |

The initial GPU increase is retained. New-binary per-renderer GPU P95 varied
1.264–2.645 ms, while unchanged V07 varied 1.151–2.335 ms. A single adjacent old/new
follow-up was therefore run, adding 360 measured frames per binary:

| Adjacent follow-up P95, ms | V07 | V08 |
|---|---:|---:|
| CPU submission | 2.776 | 2.715 |
| GPU scene span | 2.464 | 1.769 |

The adjacent GPU renderer P95s were 2.470/2.455 ms for V07 and 1.702/2.234 ms for
V08. It did not reproduce a consistent increase. Frequencies and power states
varied substantially; background load/power were not controlled. Both sequences
are retained, with no causal speedup claim and no assertion that clock changes
alone explain every sample. [Initial measurements](../../artifacts/render-module-preparation-20261028/performance-summary.json)
and [cost review](../../artifacts/render-module-preparation-20261028/cost-review.json)
include all twelve renderers, raw sample references and clock records.

All twelve runs have identical static model/image read/decode/upload and
environment work, plus identical target roles and sizes. Observed resource plus
target payload remains 310,801,576 bytes; persistent targets remain 76,386,360
bytes. No extra GPU texture is introduced. Removal releases measured mesh and
environment resources; scene retirement/re-entry and dead-device cleanup retain
the V07 owner assertions and device-lifetime fallback policy. These are logical
payloads, not total allocator/driver memory.

GPU timing retains the existing scene span, excluding shadow, uploads, compute,
queueing and presentation. Raw offscreen reports remain
INCOMPLETE/CAPACITY_OR_UNPRESENTED_SUBMISSION. No full-frame, scanout, stable60Hz
or physical input latency qualification follows; N08-09 remains unchanged.

The new neutral fixture initially failed compilation because its borrowed depth
view and bindings were declared after the draft that referenced them. Their
declaration order was fixed; assertions were not weakened. The original failure
log remains in acceptance history. Final targeted build and all selected checks
passed; prior V07 evidence retains its original scope.

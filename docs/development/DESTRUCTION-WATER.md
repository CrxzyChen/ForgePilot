# V04: authored damage geometry and committed water interaction

Contract frozen 2026-10-27 before implementation. Scope: game-project/10,
native-player/15, native-scene-render/1; older selections reject these components.

## Ownership and data

- Game IR owns geometry sources, resource versions and component settings. Gameplay
  owns damage, destruction and sinking state; these components never change health,
  collision, buoyancy or solver state.
- `render:mesh-variants`, `native-mesh-variants/1`: one static Mesh3D base plus
  `alteredMesh`, `brokenMesh` semantic resource IDs and `state` base/altered/broken.
  All three must be distinct, hash-verified GLBs. No animation, mesh LOD or burst
  on the same object. Disabled selects base. Presentation selects one asset and
  retains/prepares the complete bounded set through ordinary resource demand.
  Missing/corrupt versions fail the session rather than showing a mismatched hull.
- `render:water-interaction`, `native-water-interaction/1`: `startTick` (-1 cancels),
  `durationTicks` 1..600, `radius` .05..30, `speed` 0..20, `strength` 0..1,
  `foam` 0..1, `surfaceY` -10000..10000 and `maxImpulses` 1..4. One Mesh3D owner;
  source world XZ is captured on a new committed trigger. Distances use scene
  units, speed units/second, time uses the fixed 60 Hz committed tick. No wall time.
  Prepared immutable records remain at their emission origin, independently of
  later movement. Cancellation, replacement and session retirement discard them;
  cold restore does not invent old origins. At most 8 owners / 32 records.
- Water pipeline owns a bounded uniform of analytic ripple/foam inputs, binding
  and retirement. It modifies normals and foam on the existing horizontal v2
  water material; a drawn water surface must match the supplied height. Culled
  or absent water has no water pass and does not fail the session. No extra image, task,
  fluid solver or geometric displacement is implied. Pause freezes age.

## Failure baseline and acceptance

V03 evidence: `artifacts/particle-medium-20261027/acceptance.json`.
Before V04, boats have no damaged geometry variants and water receives no hull
events; destruction only changes whole-hull tint, smoke and transform.

Required checks: source and detached admission; stable IDs/content hashes;
variant prepare/reuse/release; capture once, overlap, expiry, cancel, replacement,
pause and restart; ordinary Studio and Player input/lifecycle; actual default
game camera damage/burning/sinking/submerged/multiple target images; paired GPU
and CPU measurements with raw scope, sample count and concurrent load disclosed.
Full stable-60-Hz qualification and subjective audio listening remain separate
unmeasured gates, never inferred from this visual slice.

The game integrates editable pre-authored torn/buckled hull variants, replacing
whole-boat damage tint orchestration, and emits surface interactions at impacts
and during sinking. The replaced planar water-ring emitter, feedback layer and
script write permissions are deleted; the splash emitter remains. Engine code must contain no game IDs or damage rules.

Reference principles: [Unreal geometry collections](https://dev.epicgames.com/documentation/en-us/unreal-engine/geometry-collections-user-guide)
separate authored broken geometry from simulation; [Unreal water](https://dev.epicgames.com/documentation/unreal-engine/water-system-in-unreal-engine)
combines water appearance and local interaction. This bounded implementation
does not claim their fracture or fluid-simulation feature set.

## Scoped acceptance, 2026-10-27

`artifacts/destruction-water-20261027/acceptance.json`: PASS_SCOPED. Both
components are admitted through ordinary Studio source compilation and native
Player /15. Shared presentation rows are borrowed directly, including when the
header deliberately contains no drawables; no whole-frame serialization was added.

The beach project now owns editable altered/broken GLBs and five interaction
owners (20-record declared capacity). Four material override components and the
whole-hull tint branch/write permissions were removed. The old planar ripple
object, feedback layer and write permissions were also retired through changeset
`7fef4189-6c43-4634-b52b-159d1c0d1636`. Eleven ordinary-camera replays were run and
rendered directly with the final binary after that removal. Entire gameplay state
matches V03 after exactly subtracting the removed ripple emission count and
removing its last-emission record; all other feedback and gameplay state matches. Closeup images under `closeup/` are inspection cameras,
not substituted ordinary gameplay images. Torn sidewalls, buckled ramp, open cabin,
fallen mast and sinking disturbance are visible; distant normal-camera framing
still limits fine detail. Geometry variants do not modify collision or health.

Five native contract tests, source/schema checks and one actual GPU lifecycle
test passed. Captured rings remain stationary when the owner moves, overlap,
freeze, expire and cancel; cold restoration does not invent a past origin.
Real GPU images demonstrate expansion and exact pause/expiry behavior. Height
mismatch rejects; resize/retirement works. Base→altered→broken→base causes no new
reads, decodes or uploads after preparation. Removal releases all mesh/image
resources. The water buffer is fixed at 1,552 bytes; no texture target is added.

On the RTX 3060 Laptop / Vulkan, alternating multi-target V03/V04 snapshots with
11 active impulses, 720p, 30 warmup + 180 measured frames per case:

| P95, ms | V03 content | V04 content |
|---|---:|---:|
| GPU scene span | 2.5201 | 2.5743 |
| CPU submit | 3.1543 | 3.2752 |
| Snapshot preparation | 1.1579 | 1.1415 |
| Repeated scene configuration | 0.2286 | 0.2453 |

Measured resource/target payload rises 293,847,408→310,801,576 bytes (additional
16,954,168 bytes, approximately 16.2 MiB). Texture targets remain 76,386,360 bytes.
This is the cost of keeping authored variants ready, not zero-cost geometry.
GPU span includes water captures and opaque/transparent/display stages, excluding
shadow, upload, compute, queue and present waits. Configuration timing uses a
repeated committed state. This is a content comparison in the same final renderer,
not a total old/new renderer comparison. Three old owner previews remained open;
compilation, other replay and newly opened windows were stopped for sampling.
The earlier sample before planar-emitter retirement is preserved under
`with-legacy-ripple/`; absolute timings changed between runs, so only the same-run
paired result above is used, without attributing the difference between runs to
the cleanup.

Ordinary Studio preview and bare `--package` Player passed start/fire/pause/resume/
restart/normal close before planar-emitter retirement. After that content-only
removal, both ordinary entries passed start/fire/normal close again, plus Studio
host pause/resume. The engine and input bindings are unchanged; earlier full-key
coverage remains source-bound in `ui-inspection.json` and `with-legacy-ripple/`.
Current Studio recorded 4/4 applied input events, no rejects or failure, and all
four owners retired. Acceptance-to-simulation P95 was 18.447 ms for these four
events while diagnostic rendering ran concurrently; this is not input-to-photon
or statistical latency qualification. 2,147 presentations / 2,921 ticks were
observed, with only 1,800 presentation rows retained (overflow=true); full
stable60Hz remains NOT_RUN. Subjective audio listening remains deferred. Failure
logs, source/binary hashes, raw samples and limitations are retained in the scoped
acceptance artifact. The ordinary default Player executable has the final tested
hash; pre-existing owner windows were neither replaced nor closed.

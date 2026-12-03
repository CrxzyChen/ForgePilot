# Native render and controller selection

Read the actual `scripts/runtime.json`, installed `scripts/game-sdk.d.ts` and
`runtime.sdk.describe`. The sole SDK is `game-sdk/2`. These notes describe the
Game Runtime backend; editor registration or a template does not certify delivery.

`game-project/9` requires explicit `rendering: {version: "native-scene-render/1"}`.
Use the installed schema for the exact rendering fields. The selected policy admits
one primary 3D camera, bounded point/directional lights and opaque/masked PBR or
toon materials. Author semantic components, resource IDs and pinned source bytes;
do not substitute renderer/GPU handles. Shared resource caches and invalidation
are engine responsibilities, not per-game polling or full-world rebuilds.

When current runtime discovery admits `render:burst3d`, a selected /9 or /10
project may use the current builtin descriptor on a static mesh with explicit
`native-burst3d/4`, `/5` or `/6` selection; their lifetime bounds differ as described below.
The `/3` descriptor requires explicit migration: add `detachOnTrigger:false`,
`maxBursts:1` and set version `/4`. For older versions also supply the fields below.
The `/2` descriptor requires explicit migration with `delayTicks:0`,
`frameBlend:false`, `direction:{x:0,y:1,z:0}`, `lighting:'unlit'` and version `/3`.
The prior `/1` descriptor requires explicit migration: replace `endScale` and
`fadeStart` with `scaleCurve` and `alphaCurve` (x/y/z at ages 0, 0.5, 1), then
provide all fields from the current builtin descriptor. No silent fallback.
Declare writer permission for that component, then write `/startTick` to
`context.tick + 1` once when firing; `-1` is idle. `context.tick` is the
pre-commit tick; the resulting display starts at the next committed tick.
The visual module samples the
committed clock, seeded velocity spread, gravity, scale and fade without game
particle loops. Normally a new trigger replaces that emitter's burst.
With `detachOnTrigger:true`, ordered visual preparation captures each trigger's
world affine and parameters before display coalescing. Set `maxBursts` (1..16 for
`/4` and `/5`, 1..64 for `/6`) to retain overlapping emissions. Legacy versions
recycle oldest at capacity; `/6` preserves visible emissions and omits new ones.
The product of count and maxBursts must be <=16 (<=64 for `/6`). Use worldSpace:false: velocity/spread follow the
captured local axes, gravity uses world axes, and later emitter motion does not
move existing particles. No co-located light is admitted in detached mode.
Cancel with startTick=-1. Hide/disable/delete, asset/settings change and session
recreation clear retained emissions. Restore does not reconstruct historical
transient positions; only new triggers capture. This is coalescible visual state, not a reliable gameplay
event. Leave ammo, hits and audio on their own authoritative paths.

For varied residual smoke, change `/seed` once together with each new
`/startTick`, using a deterministic hash of the trigger tick and an authored
emitter salt. Do not consume the gameplay RNG for cosmetic variation. A nonzero
`spread` and a small fixed `count` produce different trajectories; no script
particle loop is needed. Seed changes preserve existing detached emissions.
Keep duration, curves and other settings stable during a firing sequence:
changing those settings clears retained emissions. Budget `count * maxBursts`
for the intended cadence. Use an expanding scale curve, declining opacity and
a padded, translucent flipbook that loses density instead of retaining a hard
outline. Check single/held fire, turn-after-fire and complete expiration in the
ordinary game camera; low opacity alone does not establish a natural result.

Use `surface: mesh` for ordinary authored GLB material (BLEND for fading), or
`alpha` / `additive` for a textured sprite surface. Sprite surfaces require
a texture, use local XY geometry, and support `facing: mesh | billboard | axial | directional`
(axial preserves world Y). `atlasColumns` and `atlasRows` are 1..8;
`atlasFrames` is 1..64 within the grid, traversed row-major over lifetime.
`frameBlend:true` crossfades adjacent cells with alpha-correct interpolation
and clamps the last frame. It samples committed Tick time, not wall time.
`delayTicks` delays a layer after the common trigger; delay plus duration is at
most 120 ticks for `/4`. Explicit `native-burst3d/5` permits up to 1800 ticks
including delay (delay itself remains at most 120), for lingering dust, smoke
and other long-lived effects. `/4` retains its original limit. Both use the
same bounded sampler and emission capacity; longer life never increases the
particle budget. Check the installed compiler and Player support, and regenerate
compiled packages against the current descriptor before selecting `/5`.
Explicit `/6` selects impulsive expansion and a smooth, long opacity tail: peak
alpha is `alphaCurve.y` after min(9 ticks, 10% lifetime); both endpoint keys must
be zero. Scale reaches its middle key within min(30 ticks, 25% lifetime), then
expands more slowly toward the final key.
The atlas reaches its middle frame in that initial expansion interval, then
plays the remaining diffusion frames over the tail; frame blending stays enabled
when authored. Do not stretch the initial eruption across a long lifetime.
Lifetime including delay is at most
3600 ticks; delay remains at most120. Up to64 instances per emitter are admitted,
still within the shared16-emitter/256-instance budget. Full detached histories
omit incoming cosmetic triggers instead of deleting visible older emissions;
omitted triggers are not queued or replayed late. `/4` and `/5` keep their16-instance
limit and oldest-replacement policy. Explicit cancellation still clears history.
Trigger impact layers at the impact Tick; a long dust effect should not be delayed
until the initial ejecta vanish. This is analytic sprite rendering, not fluid simulation.
Compose bright core, directional flame and residual smoke as
ordinary scene objects triggered together; do not update each particle in script.
Directional facing aligns local +Y geometry to `direction` transformed by the
emitter (world axes for worldSpace). It faces the camera around this fixed axis;
zero direction and nonzero rotation/angularVelocity reject in directional mode.
Use `lighting:'unlit'` for emissive fire; `scene` for smoke receiving approximate
two-sided diffuse ambient, directional and the existing four point lights.
This does not supply volumetric scattering, PBR, normal maps or shadow receiving.
`rotation` and `angularVelocity` are radians and radians/second. `colorStart`
and `colorEnd` multiply RGB tint; `scaleCurve` and `alphaCurve` are three keys.
Mesh surface requires mesh facing, a 1x1 atlas, frameBlend:false and unlit. Sprite surfaces do not cast
shadows or apply PBR/normal maps. A point light on the same object
shares the envelope within the existing four-point limit. At most 16 emitters,
16 instances each (64 for `/6`) and 256 total are admitted; lifetime follows the selected
version's bound above. No animation,
LOD, camera or selected material override on a burst object in v1. World-space
effects use an explicit captured `origin` and world axes; local-space effects
follow the object's affine transform. Host pause freezes the clock. A gameplay
pause implemented only in script must choose how to cancel/hold its effects;
it does not pause the runtime clock. Checkpoint restore restores ordinary single-burst age;
detached transient history is cleared. Discovery does not establish GPU simulation,
photorealistic asset quality or stable 60 Hz performance qualification.

Animation/1 selects clocks; animation/2 adds static skin presentation. Full
controllers explicitly select `/3` in project /9:

```json
{"version":"native-scene-animation/3","source":"animations/clocks.json","skins":"animations/skins.json","controllers":"animations/controllers.json","controllerHash":"<actual SHA-256 of controller file bytes>"}
```

The controller document `/1` contains `version`, `runtimeSource` (clocks/7) and
`base`; `/2` additionally requires `attachments`. Keep all source/base/model pins,
semantic actor/bone/corner/component links and revisions coherent. Actual compiler
and Runtime admission validate them; a hash-shaped placeholder is invalid.
One or four equal mesh parts require the matching base resource contract.

The engine owns clock, event cursor, controller, action and root-state components.
Author their initial states using installed schemas and resource bindings, then
control clocks through `ctx.controlAnimation` with the bound clock key in system
`writable`. Read committed clocks with `ctx.readAnimation`; pending controls are
invisible until successful callback completion. Use permission-checked writes to
`animation:parameters` aliases (`p_<alias>`) for locomotion and to
`animation:deformation-parameters` for bounded IK targets/weight and morph inputs.
The selected controller defines transitions, retarget mappings and constraints.
Under /3 `play` selects its declared upper-body action; pause/resume/speed and seek
retain ordered fixed-Tick semantics. Seek does not replay prior markers. Marker
callbacks use `core:animation-marker` from `engine:animation` with semantic
instance/event IDs, `clipTick`, `simulationTick`, epoch and cycle.

Root motion queues an engine-owned intent for the actor's admitted kinematic
capsule and existing solver. Do not write its transform or replay root deltas in
scripts. Studio/Player consume detached committed poses, sharing compatible
material partitions and GPU resources. No guest bone-matrix or mesh-upload API
is supplied. Physics checkpoint recovery must use the host's complete solver-save
path; component rollback does not restore a solver or external I/O. Failed sessions
cannot continue where recovery is not guaranteed.

Document /2 followers use `attachments: {version: "native-controller-attachments/1",
bindings: [...]}` with exact `instance`, `object`, `component`, `socketId` and
`localMatrix` fields. At most 32 unique root 3D plain-mesh followers are admitted;
no children, physical/camera/animation components or competing declared writers.
The engine derives full affine `socketWorld * localMatrix` for presentation and
owns follower transform/mesh keys. It does not write these matrices back to source
Scene or fabricate success for unsupported follower compositions.

Use semantic scene commands for components and existing `project.file.write`
with current `baseHash` for source JSON. Submit source/pin changes as a coherent
ChangeSet, inspect it, and apply under existing authorization and effective
approval policy. Recompile after resource changes; stale saves/trace/resource
receipts are rejected. Reopening a project preserves local rules. This is cold
resource admission, not live controller hot reload.

Ordinary Studio preview and exported independent Player admit current controller
packages /13 or /14. Validate the affected host's actual window and device lifecycle;
headless execution does not establish pixels or input latency. Functionality
acceptance is scoped; whole CPU/GPU/RSS/input/reference budgets remain separate.

### Static visual partitions (Project10)

The current native host supports `render:stream-cell` for one static mesh per
object. Discover its exact installed descriptor; data fields are `version`
(`native-static-stream-cell/1`), semantic `cell`, world-space `min`/`max` XYZ
AABB and `loadDistance`/`unloadDistance` with 1 <= load < unload <= 100000.
At most 256 cells / 4096 members; all members of one cell share its definition.
The committed main camera selects cells with hysteresis. Absent members do not
enter draw parsing/read/decode/upload; entering uses the ordinary bounded resource
lane. Leaving releases unshared static resources and cancels obsolete requests.
Global/shared content stays owned. Version and failure checks remain mandatory.
Animations (including catalog-injected skins), particles, lights, cameras and
mutable terrain are not static members. Keep roads or objects spanning multiple
cells global unless their geometry has actually been partitioned.
IR, simulation, collision and source metadata remain resident: this is static
visual/resource streaming, not entity/physics/navigation paging or distant-world
sleep. Validate startup, crossing, return, restore and teardown in ordinary
Studio/Player; capability availability does not certify memory or stable 60Hz.

## Committed-Tick day/night (selected native Project10)

Discover the installed descriptors first. `render:day-night` and
`render:night-light` require game-project/10, Game SDK2, native-scene-render/1
and a matching Player15 implementation; registration alone does not establish
host support. Add selected builtins to runtime.json, not custom descriptors.
Attach one `native-day-night/1` configuration to the sole directional light:
periodTicks, anchorTick, startHour, azimuthDegrees, maxElevationDegrees,
sunIntensity, nightAmbient and environmentIntensity. Use all required fields
and the installed bounds. Active image-based `render:environment` and this
procedural environment are mutually exclusive on that owner.

The engine derives phase from committed Tick, not a game timer or wall clock.
Pause stops phase; a restored checkpoint restores Tick and configuration.
An intentional phase reset can write startHour and anchorTick together, with
anchorTick=context.tick+1 for the next commit. This is visual time; it does
not automatically implement calendars, weather, economic schedules or AI.

Attach `native-night-light/1` to an existing point light, with dayFactor in
[0,1]. Its authored intensity is multiplied by the common twilight factor.
The existing four-point-light cap and unshadowed point-light limitation remain.
Static lamp geometry may be streamed; light owners are not static stream members.
Do not bypass the light cap to illuminate every distant settlement.

Sky background, diffuse hemisphere lighting and roughness-dependent reflection
share the same analytic sky parameters. nightAmbient sets the night sky floor;
no per-Tick cubemap bake or script-managed lighting loop is needed. This is not
physical atmospheric scattering or full scene GI. Validate the normal game
camera, dusk/night visibility, pause/load, streaming and resource retirement.

## Committed-Tick visual weather (selected native Project10)

Select the installed `render:weather` builtin with rendering1 and a matching
Player15. Attach one `native-weather/1` configuration to the same enabled
directional owner as `render:day-night`. Use the exact installed descriptor:
mode (clear/overcast/rain/cycle), periodTicks, anchorTick, startPhase, intensity,
windX, windZ, seed and dropCount, plus version. Disabled malformed settings reject.
Do not register a project-local replacement for this engine type.

Weather is sampled from committed Tick and configuration. Cycle mode gradually
builds cloud, rain and surface wetness, then dries after precipitation ends.
Pause/recovery inherit the Tick; mode or phase overrides deliberately select a
new state. No per-Tick script loop, rain entity spawning or wall clock is needed.
This is visual weather, not an automatic gameplay climate or calendar API.

Sky, directional attenuation and reflections share cloud state. Opaque PBR
upward-facing surfaces darken and become less rough when wet. GPU rain stays in
a bounded 64m camera-local region with at most4096 six-vertex drops; scene depth
rejects occluded fragments and supports visible contact details. Cloud advection
and precipitation phase are independently bounded. No per-Tick image loading or
cubemap rebake. Static world partitions remain independent of the local rain.

This version has no roof-height occlusion volume, puddle geometry, snow, gameplay
damage or automatic audio. It does not certify complete indoor shelter or stable
60Hz. Check actual ordinary Studio/Player pixels, input, pause/load, resource
retirement and current budgets; registration and headless assertions are separate.

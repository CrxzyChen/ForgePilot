# Selected native motion contracts

These notes apply to an installed Game SDK 2 backend admitting the selections
below. Read `runtime.sdk.describe`, `component.types.runtimeSupport` and the
project manifest first. Selection is separate from actual execution, delivery
and performance evidence. Do not migrate an existing project just to match an
example, or assume another backend implements the same operations.

## Physics and characters

`physics.version: "native-scene-physics/2"` selects one dimension (`2d` or `3d`),
gravity, capacity and named collision layers. Each layer requires finite
`restitution` in [0,1] and explicit `collidesWith` names. Scene rigid bodies and
colliders must satisfy the installed shape, transform, motion and layer schemas.
Do not infer parented/sheared bodies or simultaneous 2D/3D solvers.

`queryPhysicsSnapshot` reads the last committed solver Tick. Return limits are
bounded; hits contain semantic body/Component IDs, never Rapier handles. Queue
velocity/impulse batches with `commandPhysics` and appropriate transform write
authority. One movement/body/Tick shares the 256-command budget. Generic physical
transform writes are rejected. Selected physical Prefab birth and namespace-
authorized `destroyPhysicsObject` are separate operations; a pending removal
does not credit birth capacity within the same callback.

`moveCharacter` admits selected 3D upright, centered, non-sensor kinematic
capsules with zero velocity. Supply displacement and consume the next committed
`readCharacterMovement` result (grounded, correction and collision IDs). The
engine owns resident sweeps, sequential character solving and physics stepping.
No simultaneous crowd solve, automatic steps or 2D controller is established.

`core:physics-contact` preserves start/end payloads; content/2 also admits the
distinct `core:physics-contact-stay` topic. Stay is not another start. Contacts
arrive through ordinary ordered `onEvent`; do not synthesize collision success.
Solver contact collection and the runtime's shared Event count/byte budget both
apply. Overflow fails explicitly, without silent truncation.

## Navigation

Explicit `navigation.version: "native-scene-navigation/1"` on manifest /7 or /8
requires selected 3D physics and an authoritative project-relative source. The
source declares finite geometry/config, semantic agents bound to admitted bodies,
anchor offsets, speed/arrival distance and explicit `obstacle_writers` system IDs.
Editor registration, a mesh asset or arbitrary live collider is not that source.

Set a destination with `navigate` when player intent changes; read scalar
`readNavigation` and use `cancelNavigation` to stop. Do not compute/copy paths or
steer the same body again in the script. One intent/agent/Tick and shared bounds
are enforced. `ready` means a route is available; only `following: "Arrived"`
means the actual physical body reached the destination. Outside, unreachable,
cancelled and failed tasks are distinct terminal states. Results describe the
prior committed Tick, not intents just queued in the current callback.

The engine follows from actual solver anchors. After 180 consecutive ordered
Moving steps without at least 0.001 units of progress, the task returns
`failed/Stopped/NAV_FOLLOW_BLOCKED`. Respond to the attributed failure or make a
deliberate new request; blindly resubmitting every Tick resets progress and
wastes search work. Failure does not fabricate arrival or fail the whole session.
Crowd avoidance and automatic registration of arbitrary physical bodies are
unavailable. A fallen body can therefore block a route whose navigation path is
ready; the physical solver still prevents passage.

`updateNavigationObstacles` requires writer authority, the committed revision,
unique semantic obstacle IDs and finite source-bounded boxes. At most 16 changes
and 16 catalog entries are admitted. A changed catalog rebuilds derived navigation
from retained raster state and replans from actual anchors; an identical catalog
does not rebuild. These edits do not create/move/remove physical colliders. Keep
physical and navigation obstacle meanings consistent when authoring.

## Failure, saves and delivery

Guest failure discards staged motion/navigation intents and rolls back supported
Component changes before solver work. A solver/post-publication failure can
quarantine the session; do not assume it can continue or that external I/O rolls
back. World exit and source changes invalidate old tasks/results.

The native host's complete AIGEXEC2 save includes solver, world, script state and
selected navigation state (`native-navigation-save/2`), including bounded follow
progress. Old navigation save versions, obsolete source/config and invalid or
future progress Ticks are rejected. A Component observation/checkpoint is not
this save. Cross-host save-format interchange, VM heap and external-I/O/GPU
rollback are not provided. Verify continuation within the declared host.

The R14 reference workload retains 256 bodies per dimension, 32 manual 3D
characters, 64 navigation agents and 16 obstacles. Ordinary adjacent arrival and
attributable blocking have evidence; the original crossing's all64-arrival target
remains unaccepted. CPU/work counts, actual Studio/Player rendering, physical
keyboard/photon latency and whole-frame qualification are reported separately.

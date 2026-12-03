# Game physics authoring

For physics, distinguish the engine's compiled program contract from this
project's authoring manifest. Installed `/6` (2D) and `/7` (3D) compilers can
select `physics.version: native-scene-physics/1` with dimension, gravity, capacity
and explicit layers. Mixed /8 can select one solver of either dimension; this
is not simultaneous dual physics. Select matching physics builtins; inspect their runtimeSupport
limits for enabled root bodies, shape/scale and composition. The compiler derives
internal physics and write policy from Scene components. Do not put internal
`native-physics` or engine write policy fields into the project manifest.
Selected physics exposes optional `queryPhysicsSnapshot` for bounded ray and
axis-aligned shape overlap queries against the last committed solver Tick. Check
the installed declaration for dimension, filters, expiry and hit-limit errors;
results use semantic body/transform IDs. When the installed declaration includes
`commandPhysics`, use its velocity/impulse batches with the bound transform in the
system's writable keys. Commands apply after all guest callbacks succeed; queries
still see committed state. Respect both the per-Tick queue and per-request value
budgets. Selected 3D physics can expose `moveCharacter` and
`readCharacterMovement`: use an upright centered non-sensor kinematic capsule
with zero velocity and bound-transform write permission. Submit at most one
move per body/Tick, without velocity/impulse commands on that body; all share the
256-command budget. The engine applies ordinary motion, queued characters in
order, then the solver step. Read corrected translation, grounded/sliding state
and collisions next Tick; a Tick without movement clears that body's result.
Check installed declarations for limits; no autostep or simultaneous character
solve is implied. Installed `destroyPhysicsObject(objectId)` removes an entire
physical object's subtree using `object_namespace` authority for every descendant.
Components disappear at callback exit; physics queries still read the committed
solver snapshot until the engine phase. Each removed body consumes one shared
physics command; do not mix removal with motion/character intents for that body.
The root must own a bound body and the subtree is limited to 256 objects.
For runtime physical creation, explicitly select `physics_prefabs:
"native-physics-prefabs/1"` alongside scene physics and list source files in
`prefabs`. Use installed `instantiatePhysicsPrefab({prefab, instance, translation})`;
its returned mapping identifies source and instance objects. Physical roots must
meet the same scene composition rules. Namespace authority is required; source
transforms supply poses and translation offsets each physical root. Components
appear at callback exit, solver bodies after guest success. Control or destroy
new bodies from the next Tick; catalog-born bodies accept matching namespace
control or explicit writable transform keys, while initial bodies keep their
existing permissions. Births share the 256-intent budget and reserve capacity;
pending deletion does not grant capacity credit. Generic `instantiatePrefab`
does not create physical bodies;
generic component writes cannot replace these APIs. For physical persistence, read
[persistence-and-scenes.md](persistence-and-scenes.md) and verify the installed
compiler and host save contracts. Component observation is not a restorable
solver snapshot; accepting a physical prefab does not establish its save/load
lifecycle coverage.


Versioned terrain is an explicit native Studio Run/Player selection, not implied
by editor registration. On a runtime that admits `terrain:surface` /
`native-terrain/1` with game-project/10, select that builtin and 3D scene physics.
Use one fixed, enabled, unrotated unit-scale root with one heightfield collider,
one mesh3d GLB material source and the terrain component. The source owns tile
size, grid resolution, bilinear corner heights and UV scale. Only `depressions`
(JSON rows `[x,z,radiusX,radiusZ,depth,rimHeight]`) and an exactly incremented
`revision` may change together through ordinary writable component fields.
Up to 16 tiles, 16 cuts per tile, 16384 cells per tile and 65536 total cells;
geometry preparation and GPU residency retain their existing budgets. Template
materials must be one opaque static part; no water/graph/animation composition.
Render, collision and navigation derive from the same sampled surface. Changed
terrain updates collision before navigation; grounded kinematic navigation
agents settle onto an excavated floor through ordinary collision casts. Active
destinations replan, cancelled requests remain cancelled. Match nav resolution
and capsule anchor to the terrain scale; a ray hit is not proof of reachability.
Invalid versions/compositions or backend failures fail the owning session.
There is no generic voxel destruction, streaming terrain, terrain-prefab or
physical save/restore support in this contract. `TERRAIN_SAVE_UNAVAILABLE` is an
explicit failure; scene restart instead creates fresh source-derived terrain.

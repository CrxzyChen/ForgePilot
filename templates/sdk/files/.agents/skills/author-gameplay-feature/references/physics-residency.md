# Physical regions — Project10 / native-physics-residency/1

Select `physics_residency` in `scripts/runtime.json` only with installed 3D physics support.
Fields: `version`, physical body semantic `focus`, `radius` (1–10000),
`max_resident_bodies` (1–source capacity), `cells`, `pinned`.
A cell has semantic `id`, unique `bodies` (1–256 initial fixed primitive non-sensor
body IDs), and `requires` (0–32 cell IDs). At most256 cells. `pinned` names regions
needed globally. Cyclic dependencies are resolved as a bounded closure.

Components, object identity, global production and reliable events remain available
outside physical residency. Region bounds derive from actual collider geometry.
Moving bodies, terrain, sensors and runtime-created bodies stay resident; dynamics
conservatively keep all regions to protect contact islands. Do not put a moving body
in a cell. The focus cannot be destroyed while the selection is active.

`queryPhysicsSnapshot` throws `SDK_PHYSICS_QUERY_UNAVAILABLE` when the query overlaps an
unresident region. Its detail is JSON `physics-query-availability/1` with
`unavailableCells` semantic IDs. Do not turn this error into “no collision”. Catch it
only when gameplay has an explicit unavailable branch, or declare the queried region
in `pinned` / `requires`. Queries do not synchronously load regions. Filters do not
promise availability inside an unresident region. Ordinary component reads remain valid.

Required collision regions load before character/solver work. Budget overflow fails
the session; collision shapes are never dropped to meet a budget. Save/load requires
the installed complete solver-save host path: parked IDs and source definitions are
validated as well as solver state and components. Changes to this selection change
execution revision; old saves require explicit migration. Visual streaming remains
independent, and this is not authority-storage or navigation paging.

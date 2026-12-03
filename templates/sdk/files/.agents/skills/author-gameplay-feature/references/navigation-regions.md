# Static regional navigation

Check the installed compiler, Runtime and Player. Project7–10 with Game SDK2 and
3D physics can retain `native-scene-navigation/1` while selecting a source with
`version: "native-navigation/2"`. This source owns `regions` instead of `geometry`:

```json
{
  "version": "native-navigation/2",
  "id": "navigation:world",
  "config": {"radius":0.3,"height":1.8,"cell_size":0.15,"cell_height":0.1,"climb":0.2,"slope_degrees":45},
  "agents": [],
  "regions": {
    "version": "native-navigation-regions/1",
    "max_resident": 2,
    "regions": [],
    "portals": []
  }
}
```

This is a shape example, not a runnable empty source. Supply 1–64 regions shaped
as `{id, geometry}`, using the same validated triangle geometry as single-mesh
navigation, and at most 256 portals shaped as
`{id, regions:["region:a","region:b"], position:[x,y,z]}`. A portal is the **same
world-space point** inside both overlapping walkable regions. It is not a jump,
teleport, or unvalidated straight connection. Both local path segments must pass
the real navigation backend. AABB overlap alone does not prove walkability.

The aggregate source limit is 65536 vertices/131072 triangles, within the existing
1 MiB source-file limit; each region retains the original per-mesh geometry and
raster/grid budgets. `max_resident` is 1–8 derived meshes. The source remains
resident. Static regions reject obstacle writers and deformable terrain; use the
single-mesh source for those currently supported dynamic capabilities.

Use the ordinary `navigate`, `cancelNavigation` and `readNavigation`. The engine
owns deterministic routing, FIFO sliced requests, character following and mesh
reclamation. A region not ready remains queued/searching; it is not an empty
mesh. A missing connection or failed selected local route reports `failed` with
`NAV_ROUTE_UNAVAILABLE`. This means the selected semantic route was unavailable;
it does not assert that every possible alternative has been searched. `outside`
means the endpoint lies outside all declared region bounds. Backend/path/node/
iteration budget failures retain their own codes. Do not retry every Tick.

At most one cold region mesh is prepared per advance, with the shared 64 query
units and original 4096-iteration/128-point request limits. Ready paths no longer
retain meshes. The bound is work-based, not a millisecond performance guarantee.
The physics residency service independently ensures nearby collision availability;
navigation does not make an unresident physical query valid or create colliders.

Complete solver saves preserve source identity, semantic requests, actual search
progress, following, FIFO and resident LRU order. Restore rebuilds and checks the
paths; it does not trust arbitrary saved points or restore backend pointers.
Selection is not evidence that ordinary host delivery or stable 60Hz has passed
for a specific project/load. Exercise cross-region arrival, cancellation, save/load,
missing routes and stop/reclaim using the installed host.

# Game navigation authoring

Check installed discovery and declarations first. `/7` and mixed `/8` require
selected 3D scene physics before selecting navigation in `scripts/runtime.json`:

```json
"navigation": {"version":"native-scene-navigation/1","source":"navigation/main.json"}
```

The source path is a portable project-relative JSON file, not a cooked binary mesh.
An example flat source (adapt IDs, geometry and physical dimensions to the game):

```json
{
  "version": "native-navigation/1",
  "id": "navigation:room",
  "geometry": {
    "vertices": [[-4,0,-4],[4,0,-4],[-4,0,4],[4,0,4]],
    "triangles": [[0,2,1],[1,2,3]]
  },
  "config": {
    "radius": 0.3, "height": 1.8,
    "cell_size": 0.15, "cell_height": 0.1,
    "climb": 0.2, "slope_degrees": 45
  },
  "agents": [{
    "id": "agent:player", "body": "game:player",
    "anchor_offset": [0,-0.66,0], "speed": 2, "arrival_distance": 0.15
  }],
  "obstacle_writers": ["game:navigation-system"]
}
```

Use the actual physical body's semantic ID. Agents require distinct centered,
non-sensor kinematic capsules; navigation radius and height must fit their physical
dimensions. The example offset maps a .25-radius/.5-half-height capsule center
at .76 to a navigation anchor at .1; it is not a universal offset for other actors.
Triangle winding and actual static walkable geometry matter. Do not author a
walkable surface through a physical wall and expect the solver to reroute it.

Use `navigate` with a semantic agent and target, `cancelNavigation` to stop, and
`readNavigation` for the last committed status. The engine owns search, following
and actual position feedback; do not copy paths or integrate a second character
position in the script. Bound-transform write permission is required. Avoid
explicit character/velocity commands on the same body while navigation moves it.

For changing boxes, explicitly list existing authorized system IDs in
`obstacle_writers`; omit the field when no system needs this authority. Read the
committed revision with `readNavigationMesh`, then queue a bounded
`updateNavigationObstacles` batch. All systems share 16 changes per Tick and a
16-obstacle catalog; duplicate IDs within that Tick reject. Changes become visible
after guest success, and active destinations replan from actual physical anchors.
Cancelled requests stay cancelled. Navigation obstacles do not create colliders;
coordinate physical creation/removal through the installed physics contract.

Validate affected reachability, actual arrival, cancellation and target changes.
When changing obstacle behavior, exercise the corresponding physical geometry,
mesh revision and destination status; ready is a computed path, not arrival.
Source or unsupported capability errors must remain explicit. For saving a world
with navigation, read [persistence-and-scenes.md](persistence-and-scenes.md) and
check the installed host's complete navigation-and-solver restore path. Navigation
observations alone do not establish save support. Real window journeys and
performance qualification require their own relevant evidence.

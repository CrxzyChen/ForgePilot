# Authoritative regional activity in Project10

Select `native-activity/1` for ordinary regional systems. Set `activity`
in the scene's runtime manifest, normally `scripts/runtime.json`.

```json
{"version":"native-activity/1","focus":"game:actor","cells":[{"id":"game:town","min":[-20,-10,-20],"max":[20,10,20]}],"systems":{"game:local-market":["game:town"]}}
```

For a prefab companion that stays active across regions, select
`native-activity/2` with the same focus, cells and systems fields, and explicitly
select `native-object-behavior/3` in `behaviors`. Add the companion's system to
the prefab behavior templates. Keep it outside `activity.systems`, and list
the ordinary local market or encounter systems there. The companion retains
its object ID, generation and component state when the focus leaves a cell.
Whole-World saves capture it together with the current focus. The combination
requires an offline World and omits `game_pause`, `physics_residency` and
`persistence_regions`. It uses the installed Behavior/3 guest API.

The enabled focus object's committed 3D world position selects cells at the start
of each Tick. Parent transforms count; visibility and cameras do not. Bounds are
inclusive. Up to 256 cells, 256 scoped systems, and 32 unique references per system
are admitted; coordinates are finite and within ±100000. Cells need positive size.
Unknown IDs, versions, disabled/deleted focus and unavailable spatial state fail.

Only `onFixedUpdate` of explicitly scoped systems is skipped outside their cells.
Unlisted systems still run every Tick. Ordered events still reach inactive systems;
their persistent state remains. No catch-up ticks or lower-rate approximation occurs.
Keep economy, reliable global commands and persistence in global systems; do not
scope a handler that must process input while outside its region. A write during
this Tick affects activity next Tick. Allow a boundary margin when a UI can become
visible after movement in the same Tick.

Activity source changes invalidate execution/save revisions. Both component and
complete physics restore rebuild selection from restored world state. This capability
does not unload objects, bodies, navigation or cross-region references. Visual
`render:stream-cell` residency has its own selection.

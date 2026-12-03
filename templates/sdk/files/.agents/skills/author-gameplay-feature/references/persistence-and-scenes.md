# Game persistence and scene transitions

For disk saves, first check installed SDK discovery and explicitly select
`persistence: "native-persistence-mailbox/1"` (or supported `/2` when scene
requests are needed) in the native manifest. Components
and system state alone do not save to disk. When available, `requestSave(slot)`
and `requestLoad(slot)` enqueue requests published only after a successful Tick;
the Player and default Studio controller dispatch them. Consume completed results
with `takePersistenceResult(id)` in a later Tick. Successful load replaces the
requesting world; do not wait for its result in that old world. Follow the installed
slot, ownership and mailbox limits. Host save formats are not interchangeable;
this capability does not imply crash-safe exactly-once I/O or source migration.
For a Player with a compiled `/4` scene catalog, installed save `/3` support
can restore the saved scene directly from the package, including in a new
process. Its scene selector and source revision belong to the host format;
do not edit them or replay scene travel to simulate restoration. Changed package
sources or catalogs are rejected by the current contract. Do not force a load;
close/recreate the affected session and use a new slot for the changed source.

For physical worlds, require the host's complete solver-save path, not the
component-only checkpoint API. Implemented host contracts include Studio
`native-physics-persistent-save/1` (project-session dataVersion 3) and Player
`native-player-save/4` (dataVersion 4). Confirm that the installed compiler admits
physics with the selected mailbox and that the running host implements that
format; a newer template does not upgrade an installed Player. These formats
remain distinct and source/scene-bound. Navigation requires the complete
`AIGEXEC2` path, which restores requests, obstacle revisions and follow progress
with the physical solver. Check that the installed host supports it; older
`AIGEXEC1` physical saves do not contain navigation state. For dynamic physical prefabs, verify the affected
birth/removal/ID-reuse continuation on the target host rather than inferring it
from ordinary static-scene saves. Do not hand-edit solver payloads or bypass a
failed restore's source checks.

For script-driven scene changes, check the installed host contract separately.
Studio/Worker supports `requestScene(sceneId)` with explicit
`native-persistence-mailbox/2`. Declare stable scene IDs and project-relative
target manifest paths in `scripts/scenes.json` using
`native-scene-catalog/1`; select by ID, not a script-supplied path. Requests dispatch
after a successful Tick. A successful switch replaces the requesting world;
consume pre-commit failures through the mailbox in a later Tick of the old world.
Independent Player window workers dispatch from the exported `native-player/4`
catalog without project source files. Bundles /2 and /3 without a catalog return
`NATIVE_SCENE_DISPATCH_UNSUPPORTED`; verify the built package for standalone work.

Use slot IDs of 1..64 lowercase ASCII letters/digits/underscore/hyphen, starting
with a letter or digit. A slot is not a filesystem path. The host bounds an
encoded slot to 4 MiB and each world to 16 pending or unconsumed persistence
records. Consume results once through the originating system; never manufacture
success or retry external writes by replaying an unfinished restored request.
Unfinished restored requests terminate as `NATIVE_SAVE_RESTORE_CANCELLED`.
Successful scene/load replacement cancels old-world input and task publication;
it does not undo a file that was already committed before that boundary.

Saving and restoration are explicit cold operations proportional to selected
world/solver state. Storage runs in the Studio session Worker or Player world
Worker, outside the guest callback and window input dispatch. Unchanged
TypeScript compilation is cached across scene replacements; each fresh isolated
VM may still compile its module factories once. Do not add a checkpoint, disk
write, scene reload or whole-world query to every Tick as a persistence strategy.
Use committed components, system state, seeded randomness and ordered events for
continuity. VM heaps, module locals, OS key state, GPU residency and audio-device
playback are recreated, not rewound.

Studio restores its selected same-scene manifest; a cross-scene slot is rejected.
Player can restore a saved semantic scene from its admitted compiled catalog.
There are no implicit onEnter/onExit callbacks or cross-host save interchange.
A failed Tick must not continue on an uncertain solver. Stop/reopen, or use an
admitted complete checkpoint restore where the installed host offers it; confirm
the replacement receipt before continuing. Components-only rollback and disk
integrity checks do not establish solver recovery.


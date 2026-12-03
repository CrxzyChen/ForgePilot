type Operation = {
  name: string;
  minManifest: number;
  requiredPhysicsDimension?: '2d' | '3d';
  cost: string;
  visibility: string;
  requiredCapability?:
    | 'native-scene-audio/1'
    | 'native-scene-animation/1'
    | 'native-scene-navigation/1'
    | 'native-scene-navigation/2'
    | 'native-scene-navigation/3'
    | 'native-scene-physics/1'
    | 'native-scene-physics/3'
    | 'native-scene-physics/4'
    | 'native-physics-prefabs/1'
    | 'native-persistence-mailbox/1'
    | 'native-persistence-mailbox/2'
    | 'native-scene-composition/1'
    | 'native-game-flow/1'
    | 'native-game-flow/2'
    | 'native-game-pause/1'
    | 'native-object-behavior/1'
    | 'native-object-behavior/2'
    | 'network-session/1';
};
const componentWrite =
  'Input conversion, component/index lookup, value charging and whole candidate Schema validation. Empty pointer replaces the whole value without copying the old component; a non-empty pointer copies the affected component and traverses the pointer. First successful mutation retains the original record for Tick undo; repeated replacements do not copy that undo record. Cost scales with input/candidate size and index operations, not just field size.';
const structure =
  'Input validation and queued structure work; callback commit updates affected object/component/type indices. Cost scales with affected data and index operations.';
export const gameSdkOperations: Operation[] = [
  {"name": "ctx.network", "minManifest": 10, "requiredCapability": "network-session/1", "cost": "Optional namespace: status is bounded scalar output; read/publish validate one of at most 16 declared scalar fields; messages/send handle at most 16 intents per Tick, strings at most 128 UTF-8 bytes. Only changed authoritative values or reconnect produce a bounded full snapshot after successful commit. No socket wait or full-World copy in a callback.", "visibility": "status/read/publish/send/messages are callback-scoped. Fixed authority and one client on trusted local/LAN; only the declared role/system may publish or send. Incoming facts enter at Tick boundaries; pending writes are visible locally and sent only after successful Tick commit; failure discards output and ends execution. Reconnect replaces the client copy and never replays old intents. Requires an ordinary Player/Studio Host and selected Platform TCP capability; no dedicated headless networking, online save/load/scene replacement, TLS/public deployment or prediction/rollback."},
{"name": "ctx.navigate2d", "minManifest": 7, "requiredCapability": "native-scene-navigation/2", "requiredPhysicsDimension": "2d", "cost": "At most 128 declared agents, 16 nearest neighbors and 34 velocity candidates per active agent; fixed surface-query buffer. Movement shares Physics 256-command budget.", "visibility": "Explicit source/3. XY coordinates for 2D; 3D avoidance uses XZ and height isolation. Commands require bound body write authority; obstacles require declared writer. Reads observe prior commit. Navigation suggests motion, Physics resolves it. Saturation stops conservatively. Runtime pause does not advance; restore invalidates temporary batches. No optimal-avoidance, crowd throughput or device qualification."},
{"name": "ctx.cancelNavigation2d", "minManifest": 7, "requiredCapability": "native-scene-navigation/2", "requiredPhysicsDimension": "2d", "cost": "At most 128 declared agents, 16 nearest neighbors and 34 velocity candidates per active agent; fixed surface-query buffer. Movement shares Physics 256-command budget.", "visibility": "Explicit source/3. XY coordinates for 2D; 3D avoidance uses XZ and height isolation. Commands require bound body write authority; obstacles require declared writer. Reads observe prior commit. Navigation suggests motion, Physics resolves it. Saturation stops conservatively. Runtime pause does not advance; restore invalidates temporary batches. No optimal-avoidance, crowd throughput or device qualification."},
{"name": "ctx.readNavigation2d", "minManifest": 7, "requiredCapability": "native-scene-navigation/2", "requiredPhysicsDimension": "2d", "cost": "At most 128 declared agents, 16 nearest neighbors and 34 velocity candidates per active agent; fixed surface-query buffer. Movement shares Physics 256-command budget.", "visibility": "Explicit source/3. XY coordinates for 2D; 3D avoidance uses XZ and height isolation. Commands require bound body write authority; obstacles require declared writer. Reads observe prior commit. Navigation suggests motion, Physics resolves it. Saturation stops conservatively. Runtime pause does not advance; restore invalidates temporary batches. No optimal-avoidance, crowd throughput or device qualification."},
{"name": "ctx.updateNavigationObstacles2d", "minManifest": 7, "requiredCapability": "native-scene-navigation/2", "requiredPhysicsDimension": "2d", "cost": "At most 128 declared agents, 16 nearest neighbors and 34 velocity candidates per active agent; fixed surface-query buffer. Movement shares Physics 256-command budget.", "visibility": "Explicit source/3. XY coordinates for 2D; 3D avoidance uses XZ and height isolation. Commands require bound body write authority; obstacles require declared writer. Reads observe prior commit. Navigation suggests motion, Physics resolves it. Saturation stops conservatively. Runtime pause does not advance; restore invalidates temporary batches. No optimal-avoidance, crowd throughput or device qualification."},
{"name": "ctx.readNavigationMap2d", "minManifest": 7, "requiredCapability": "native-scene-navigation/2", "requiredPhysicsDimension": "2d", "cost": "At most 128 declared agents, 16 nearest neighbors and 34 velocity candidates per active agent; fixed surface-query buffer. Movement shares Physics 256-command budget.", "visibility": "Explicit source/3. XY coordinates for 2D; 3D avoidance uses XZ and height isolation. Commands require bound body write authority; obstacles require declared writer. Reads observe prior commit. Navigation suggests motion, Physics resolves it. Saturation stops conservatively. Runtime pause does not advance; restore invalidates temporary batches. No optimal-avoidance, crowd throughput or device qualification."},
{"name": "ctx.readNavigationAvoidance", "minManifest": 7, "requiredCapability": "native-scene-navigation/2", "cost": "At most 128 declared agents, 16 nearest neighbors and 34 velocity candidates per active agent; fixed surface-query buffer. Movement shares Physics 256-command budget.", "visibility": "Explicit source/3. XY coordinates for 2D; 3D avoidance uses XZ and height isolation. Commands require bound body write authority; obstacles require declared writer. Reads observe prior commit. Navigation suggests motion, Physics resolves it. Saturation stops conservatively. Runtime pause does not advance; restore invalidates temporary batches. No optimal-avoidance, crowd throughput or device qualification."},
{"name": "ctx.updateNavigationRegions", "minManifest": 7, "requiredCapability": "native-scene-navigation/3", "requiredPhysicsDimension": "3d", "cost": "At most 64 topology changes per Tick, 256 declared regions/1024 portals/8 resident meshes. No per-Tick whole-World traversal.", "visibility": "Explicit 3D regional navigation/4. One System must control all declared agents. Changes commit after guest success; queries observe prior commit. Current version required; old tokens stale after updates. Navigation owns mesh residency, not authoritative World paging. No arbitrary off-mesh traversal, crowd performance or device qualification."},
{"name": "ctx.readNavigationRegions", "minManifest": 7, "requiredCapability": "native-scene-navigation/3", "requiredPhysicsDimension": "3d", "cost": "At most 64 topology changes per Tick, 256 declared regions/1024 portals/8 resident meshes. No per-Tick whole-World traversal.", "visibility": "Explicit 3D regional navigation/4. One System must control all declared agents. Changes commit after guest success; queries observe prior commit. Current version required; old tokens stale after updates. Navigation owns mesh residency, not authoritative World paging. No arbitrary off-mesh traversal, crowd performance or device qualification."},
{"name": "ctx.commandPhysicsAssemblies", "minManifest": 7, "requiredCapability": "native-scene-physics/4", "requiredPhysicsDimension": "3d", "cost": "Bounded group/member lookups. Writes share the 256-command Tick budget; no per-Tick whole-World traversal.", "visibility": "Explicit 3D physics/4: whole ragdoll driven/simulated control, committed mode query and atomic assembly deletion. All member transforms require one System write authority. No partial control, surface cloth or skinning. Guest failure discards pending intents; solver failure terminates the session."},
{"name": "ctx.getPhysicsAssemblyMode", "minManifest": 7, "requiredCapability": "native-scene-physics/4", "requiredPhysicsDimension": "3d", "cost": "Bounded group/member lookups. Writes share the 256-command Tick budget; no per-Tick whole-World traversal.", "visibility": "Explicit 3D physics/4: whole ragdoll driven/simulated control, committed mode query and atomic assembly deletion. All member transforms require one System write authority. No partial control, surface cloth or skinning. Guest failure discards pending intents; solver failure terminates the session."},
{"name": "ctx.destroyPhysicsAssembly", "minManifest": 7, "requiredCapability": "native-scene-physics/4", "requiredPhysicsDimension": "3d", "cost": "Bounded group/member lookups. Writes share the 256-command Tick budget; no per-Tick whole-World traversal.", "visibility": "Explicit 3D physics/4: whole ragdoll driven/simulated control, committed mode query and atomic assembly deletion. All member transforms require one System write authority. No partial control, surface cloth or skinning. Guest failure discards pending intents; solver failure terminates the session."},
  {name:'ctx.commandPhysicsJoints',minManifest:6,requiredCapability:'native-scene-physics/3',cost:'Bounded semantic lookups; shares the 256-command Tick budget with motion, character, birth and deletion. No per-Tick whole-World work.',visibility:'Connect/disconnect authored fixed, hinge and distance joints. Both bound endpoints require write authority. Pending intents are invisible and discarded on guest failure. Physics Server commits after successful callbacks; solver failure quarantines the session.'},
  {name:'ctx.isPhysicsJointConnected',minManifest:6,requiredCapability:'native-scene-physics/3',cost:'One Server semantic joint lookup.',visibility:'Callback-scoped committed connection state. Deleted endpoints retire the definition; unknown joints reject.'},
{
  "name": "ctx.scene.instantiate",
  "minManifest": 5,
  "requiredCapability": "native-scene-composition/1",
  "cost": "Bounded instance/member index operations; create/unload touch only affected objects through the shared 256-operation structural queue. No whole-World copy or per-Tick JSON text.",
  "visibility": "Explicit scene_composition/1. Reads observe completed callbacks. Weak references include generation; unload invalidates them. Membership differs from transform hierarchy; foreign children reject unload. Whole-World persistence only; engine-protected templates reject."
},
{
  "name": "ctx.scene.describe",
  "minManifest": 5,
  "requiredCapability": "native-scene-composition/1",
  "cost": "Bounded instance/member index operations; create/unload touch only affected objects through the shared 256-operation structural queue. No whole-World copy or per-Tick JSON text.",
  "visibility": "Explicit scene_composition/1. Reads observe completed callbacks. Weak references include generation; unload invalidates them. Membership differs from transform hierarchy; foreign children reject unload. Whole-World persistence only; engine-protected templates reject."
},
{
  "name": "ctx.scene.reference",
  "minManifest": 5,
  "requiredCapability": "native-scene-composition/1",
  "cost": "Bounded instance/member index operations; create/unload touch only affected objects through the shared 256-operation structural queue. No whole-World copy or per-Tick JSON text.",
  "visibility": "Explicit scene_composition/1. Reads observe completed callbacks. Weak references include generation; unload invalidates them. Membership differs from transform hierarchy; foreign children reject unload. Whole-World persistence only; engine-protected templates reject."
},
{
  "name": "ctx.scene.resolve",
  "minManifest": 5,
  "requiredCapability": "native-scene-composition/1",
  "cost": "Bounded instance/member index operations; create/unload touch only affected objects through the shared 256-operation structural queue. No whole-World copy or per-Tick JSON text.",
  "visibility": "Explicit scene_composition/1. Reads observe completed callbacks. Weak references include generation; unload invalidates them. Membership differs from transform hierarchy; foreign children reject unload. Whole-World persistence only; engine-protected templates reject."
},
{
  "name": "ctx.scene.unload",
  "minManifest": 5,
  "requiredCapability": "native-scene-composition/1",
  "cost": "Bounded instance/member index operations; create/unload touch only affected objects through the shared 256-operation structural queue. No whole-World copy or per-Tick JSON text.",
  "visibility": "Explicit scene_composition/1. Reads observe completed callbacks. Weak references include generation; unload invalidates them. Membership differs from transform hierarchy; foreign children reject unload. Whole-World persistence only; engine-protected templates reject."
},
{
  "name": "ctx.behavior",
  "minManifest": 5,
  "requiredCapability": "native-object-behavior/1",
  "cost": "One source binding lookup and effective-enabled lookup per callback in the existing VM/phase/budget.",
  "visibility": "Explicit Behavior/1 retains one object per schedule entry. Behavior/2 declares up to256 object/state slots, shared definitions/VM, generation-scoped own writes and initialization/enable/disable/parent/retire/restore callbacks. State stays in schema components; getState stays per schedule entry. Behavior/3 instead selects prefab-local templates, deriving own-component write permissions from real prefab provenance and object generations without enumerating spawned IDs. Template instances have no shared system state or structure namespace; ordinary managers coordinate creation and persistence. Lifecycle records share256/1MiB event budget; retired state <=64KiB. No implicit migration, mobile/Web or performance qualification."
},
  {
    name: 'ctx.readAudio',
    minManifest: 6,
    requiredCapability: 'native-scene-audio/1',
    cost: 'Bounded scalar copy and ordered voice/component/clip lookup; at most 128 voices and 1024 clips. No decode, resource transfer or device access.',
    visibility:
      'Callback-scoped committed voice evaluated at fixed Tick, including fractional sample phase. Pending controls are invisible until commit. This is simulation state, not proof of audible output.',
  },
  {
    name: 'ctx.controlAudio',
    minManifest: 6,
    requiredCapability: 'native-scene-audio/1',
    cost: 'Bounded control conversion and ordered voice/permission/pending-state lookup. At most 256 accepted controls per Tick. Commit touches changed voices only; idle Ticks do not rewrite clocks.',
    visibility:
      'Requires bound voice component in system writable; namespace authority alone is insufficient. Play, pause, resume, stop, seek, volume and bus compose in order and commit after successful callbacks; guest failure discards controls. Device playback and resource residency require separate host support.',
  },
  {
    name: 'ctx.readAnimation',
    minManifest: 5,
    requiredCapability: 'native-scene-animation/1',
    cost: 'Ordered instance/component/catalog/clip lookups and a bounded detached clock result; no pose, skin or mesh traversal. At most 4096 instances, 256 animation catalogs and 256 clips per catalog. Scalar clock conversion is bounded; latency qualification remains pending.',
    visibility:
      'Callback-scoped committed clock at the current Tick. Queued controls remain invisible until successful guest completion. Unknown instances reject. Explicit animation/1, /2 and /3 select this operation: /2 admits static skins; pinned /3 in project /9 admits full controllers. Selection does not certify source, installed host delivery or performance.',
  },
  {
    name: 'ctx.controlAnimation',
    minManifest: 5,
    requiredCapability: 'native-scene-animation/1',
    cost: 'Bounded request conversion, ordered instance/permission/pending-state/catalog lookups and scalar clock validation. At most 256 commands per Tick across systems. Commit touches only controlled clocks; no per-material pose sampling or recurring full-world write.',
    visibility:
      'Callback-scoped play/pause/resume/seek/speed under explicit animation/1, /2 or /3. Requires bound clock component write permission; namespace alone is insufficient. Controls compose in order and commit after successful guest callbacks; failure discards them. Under /3, source-owned locomotion uses declared writable parameters; play selects the declared upper-body action, seek reanchors without marker replay, and the engine owns blending, markers, physical root intent and socket matrices. No guest pose/renderer handles. Resource selection and host/performance qualification remain separate.',
  },
  {
    name: 'ctx.updateNavigationObstacles',
    minManifest: 7,
    requiredPhysicsDimension: '3d',
    requiredCapability: 'native-scene-navigation/1',
    cost: 'Admission copies and validates a bounded catalog: at most 16 stored obstacles and 16 changes across all systems per Tick. Guest success triggers one changed-content mesh rebuild from cached base <=16384 cells/spans, then requeues at most 128 agents; no source rerasterization. No-op content avoids rebuild. Performance qualification remains pending.',
    visibility:
      'Callback-scoped, requires current system ID explicitly listed in source obstacle_writers. Expected committed mesh revision, unique semantic change IDs, finite in-bounds boxes. Guest failure discards intents; committed reads remain unchanged during callbacks. Destination/cancel then removed-body cancellation precede obstacle commit; active paths restart from actual physical anchors with unchanged destination version. Does not create physical colliders. Engine failure quarantines; no full solver rollback or disk save.',
  },
  {
    name: 'ctx.readNavigationMesh',
    minManifest: 7,
    requiredPhysicsDimension: '3d',
    requiredCapability: 'native-scene-navigation/1',
    cost: 'O(O) detached committed obstacle catalog copy, O <=16; no geometry or path copy.',
    visibility:
      'Callback-scoped read of mesh revision and semantic obstacle bounds. Queued edits are invisible until guest success and engine commit. Read permission does not grant obstacle writes.',
  },
  ...['ctx.navigate', 'ctx.cancelNavigation', 'ctx.readNavigation'].map(
    (name): Operation => ({
      name,
      minManifest: 7,
      requiredPhysicsDimension: '3d',
      requiredCapability: 'native-scene-navigation/1',
      cost:
        name === 'ctx.readNavigation'
          ? 'O(log A) lookup and bounded scalar result copy; no path array copy, A <= 128.'
          : 'O(log A + log B + log Q) admission; one intent per agent per Tick, Q <= 128. Engine shares 64 query scheduling units per Tick and existing 256 physical intents; follow uses completed paths. Source2 static regions use FIFO requests and at most one cold region cook per advance, with 1–8 derived meshes; ready paths do not retain meshes.',
      visibility:
        'Explicit navigation source and selected 3D physics; callback-scoped. Destination/cancel require bound-transform permission. Intents apply only after all guest callbacks succeed; readNavigation returns the prior completed engine state or null before a request. Character motion conflicts reject; removed bodies cancel. Obstacle edits require explicit source obstacle_writers; Navigation persistence requires the host complete AIGEXEC2 solver-save path; component-only checkpoints are insufficient. Static source2 regions reject obstacle writers/deformable terrain; pending data stays queued/searching, and failed NAV_ROUTE_UNAVAILABLE describes the selected route only. Complete restores validate paths and retain semantic residency order. Selection does not certify performance or installed Player delivery.',
    }),
  ),

  {
    name: 'ctx.instantiatePhysicsPrefab',
    minManifest: 6,
    requiredCapability: 'native-physics-prefabs/1',
    cost: 'Clones and validates only the selected prefab (up to 256 objects/bodies), updates affected indices and reserves capacity; births share the 256 physics-intent budget. No hot solver checkpoint or full-world copy.',
    visibility:
      'Explicit immutable catalog, namespace authority, semantic instance mapping and bounded translation. Components appear at callback exit; solver insertion follows guest success. Newborn motion/deletion wait until next Tick; motion uses writable transform keys or namespace authority over bodies born through this catalog; static bodies retain their original permission rule. Pending removal gives no capacity credit. Guest failure rolls back components and discards births; solver failure quarantines. Physical persistence requires a host complete solver-save contract; component observations are not solver saves.',
  },
  {
    name: 'ctx.destroyPhysicsObject',
    minManifest: 6,
    requiredCapability: 'native-scene-physics/1',
    cost: 'Bounded subtree traversal and indexed body lookup; at most 256 objects and shared 256 physics commands per Tick, one per removed body. Changed component/ownership journals and O(log B) binding updates; no full-world copy.',
    visibility:
      'Root object must own a physical body and the callback namespace must authorize all descendants. Whole subtree components disappear at callback exit; committed solver queries remain until the engine phase. Motion/character conflicts reject. Guest failure restores components and discards removals; solver failure quarantines. Physical birth and saves are separate capabilities.',
  },
  {
    name: 'ctx.moveCharacter',
    minManifest: 7,
    requiredPhysicsDimension: '3d',
    requiredCapability: 'native-scene-physics/1',
    cost: 'O(log B + log Q) admission with no collision query; shared Q <= 256 physics commands per Tick. Engine-phase resident capsule sweep cost depends on encountered geometry; bounded contact IDs, no solver copy.',
    visibility:
      '3D upright centered non-sensor kinematic capsule with zero velocity. Bound-transform write permission required; catalog-born bodies also accept their object namespace authority. One move per body/Tick, cannot mix with velocity/impulse on that body. Ordinary motion applies first, then characters in queued order, then solver step. Later characters see prior commits. Guest failure discards intents; solver failure quarantines. No autostep. Physical persistence requires a host complete solver-save contract.',
  },
  {
    name: 'ctx.readCharacterMovement',
    minManifest: 7,
    requiredPhysicsDimension: '3d',
    requiredCapability: 'native-scene-physics/1',
    cost: 'O(log B + log Q + H); Q <= 256 retained character results, H <= 256 semantic contact IDs. Detached values, no JSON text round trip.',
    visibility:
      '3D physics only, callback-scoped. Last completed Tick correction, grounded, slidingDownSlope and collisions with snapshotTick. Null for a known body not moved in that Tick; unknown IDs reject. Current callback intents are invisible until next Tick.',
  },
  {
    name: 'ctx.commandPhysics',
    minManifest: 6,
    requiredCapability: 'native-scene-physics/1',
    cost: 'O(C log(B+C)) native admission and O(C log B) bound-transform permission lookup; C new commands, at most 256 queued across one Tick. No solver snapshot or JSON text round trip; apply revalidates the total queue once.',
    visibility:
      'Callback-scoped velocity/impulse batch; requires each bound transform in system writable keys; catalog-born bodies also accept their object namespace authority. Atomically queued in callback order, applied after all guest callbacks succeed and before physics. Query snapshot remains unchanged during callbacks. Guest failure discards the queue; solver-phase failure quarantines the session. Generic physical transform writes remain denied.',
  },
  {
    name: 'ctx.queryPhysicsSnapshot',
    minManifest: 6,
    requiredCapability: 'native-scene-physics/1',
    cost: 'Resident solver BVH; worst O(B) candidates, O(H log H) ordering and O(H log B) semantic binding lookup; H <= 256. Selected residency additionally checks at most 256 region bounds and their bounded member lists. Bounded independent results, no cloned solver/world or JSON text round trip.',
    visibility:
      'Read-only last committed solver Tick for every callback. Strict dimension and ray/axis-aligned overlap requests; semantic body and transform IDs, layer/sensor/exclusion filters. Callable expires at callback exit; hit overflow rejects, never truncates. With Project10 native-physics-residency/1, overlapping an unresident region throws SDK_PHYSICS_QUERY_UNAVAILABLE (semantic unavailableCells); query does not load it or pretend there are no collisions. Declare pinned/required regions for remote queries. Host query counters do not imply performance qualification.',
  },
  ...(['ctx.getGamePause','ctx.setGamePaused'] as const).map(name => ({
    name, minManifest: 2, requiredCapability: 'native-game-pause/1' as const,
    cost: 'Constant clock read/request; original 256 events/1MiB budget shared with lifecycle. Source <=64KiB. No per-Tick world copy.',
    visibility: 'Explicit whole-World control/gameplay domains. Setter only declared control owner; transaction commits next-Tick eligibility. Global tick continues, gameplay tick stops without catch-up. Input requires current session/route and neutral rearm. Base capability native-game-pause/1 is also provided by explicitly selected /2. Version /1 retains basic gameplay animation/audio and no control media. Version /2 requires complete outputs.animations/audio domains: gameplay controller/root/action/event/deformation uses gameplay time; control basic clocks and voices use global Tick. Output writes cannot cross domains; reads use each output clock. Activity/residency, network, mobile and browser combinations reject. Save retains pause/time/events, never device held state. Debug/OS pause are independent.',
  })),
  ...(['ctx.getGameState','ctx.setGameState','ctx.requestGameFlow'] as const).map(name => ({
    name, minManifest: 2, requiredCapability: 'native-game-flow/1' as const,
    cost: 'Version /1 retains256 scalar fields/64KiB. Explicit /2: recursive records/arrays, depth8,256shape nodes,4096value nodes,1024array elements,32768UTF8 text bytes and65536JSON bytes; max256items per array and8192bytes per string, with tighter source shapes. Read/write/transfer cost scales with visited progress only; no idle-Tick scan. One pending replacement, mailbox<=16. First mutation journals bounded progress; no full-world copy.',
    visibility: 'Explicit game_flow/1 or /2 and mailbox/2. /2 declares shape/default/restart policy and uses native-game-flow-transfer/2; old scalar source/wire unchanged. Only declared owner system can read/write/request. State and frozen intent commit or roll back with Tick. continue captures selected progress; restart carries declared fields; new_game uses target defaults. Exact schema/source admission; load restores saved progress without defaults. Desktop Player/Studio and native headless; browser unsupported. No performance qualification.',
  })),
  {
    name: 'ctx.requestScene',
    minManifest: 2,
    requiredCapability: 'native-persistence-mailbox/2',
    cost: 'O(Q), Q <= 16 shared mailbox entries; journals on first mutation. Host validates and constructs the target world only after Tick commit.',
    visibility:
      'Stable ID from scripts/scenes.json. Studio/Worker and standalone Player window workers with a compiled native-player/4 catalog dispatch committed requests; failure returns on a later Tick, success replaces the world and cancels remaining old inputs/requests. Player /2 and /3 bundles without a catalog return unsupported. No filesystem access in script.',
  },
  {
    name: 'ctx.requestSave',
    minManifest: 2,
    requiredCapability: 'native-persistence-mailbox/1',
    cost: 'O(Q) bounded mailbox work, Q <= 16 pending plus unconsumed records; first changed write journals the mailbox. Disk I/O is host-owned outside Tick.',
    visibility:
      'Generated request ID in this world; publishes only after successful Tick. Player and the Studio default controller dispatch automatically for explicitly selected persistence. Saved outcome is input to a later Tick. Save formats are not yet interchangeable across hosts.',
  },
  {
    name: 'ctx.requestLoad',
    minManifest: 2,
    requiredCapability: 'native-persistence-mailbox/1',
    cost: 'O(Q) bounded mailbox work, Q <= 16; restore validation and full world construction run on the host only for an explicit load.',
    visibility:
      'Successful host load replaces the requesting world and returns a host receipt; remaining old requests and inputs are cancelled. Player /4 bundles write scene-aware save /3 and can restore a declared target directly from entry using the compiled catalog; incompatible package revisions reject without migration. Missing/failed results enter the next Tick. Studio updates generation and resamples mapped physical scalar inputs while preserving pause.',
  },
  {
    name: 'ctx.takePersistenceResult',
    minManifest: 2,
    requiredCapability: 'native-persistence-mailbox/1',
    cost: 'O(Q), Q <= 16; independent result copy and bounded journal on consumption.',
    visibility:
      'Own system completed request only; null when absent or pending. Consumes once; failed Tick rolls consumption back. IDs are world-local, not durable idempotency keys.',
  },
  {
    name: 'ctx.querySpatialSnapshot',
    minManifest: 6,
    cost: 'Engine-owned broad-phase tree; worst-case O(N) node visits and O(log limit) bounded result heap; up to 256 independent hits, no whole-world copy or JSON text round trip.',
    visibility:
      'Last committed Tick snapshot for all callbacks; current Tick writes and destruction appear after commit. Snapshot IDs may no longer have current components. Manifest /8 requires space=2d|3d and echoes space; /6 and /7 reject that extra field. Dimensions use independent transforms on one object graph. Work counters remain host-only.',
  },
  {
    name: 'ctx.tick',
    minManifest: 2,
    cost: 'O(1) property access.',
    visibility: 'Tick number captured for this callback; not wall-clock time.',
  },
  {
    name: 'ctx.readField',
    minManifest: 2,
    cost: 'O(log component count + pointer traversal + returned value size).',
    visibility:
      'Independent value; sees earlier component writes in this callback.',
  },
  {
    name: 'ctx.readView',
    minManifest: 2,
    cost: 'O(log component count); creates a scoped view, not a component copy.',
    visibility: 'View expires on component modification or callback exit.',
  },
  {
    name: 'view.read',
    minManifest: 2,
    cost: 'O(log component count + pointer traversal + returned value size), including scope/version validation.',
    visibility:
      'Independent value; expired views reject with SDK_VIEW_EXPIRED.',
  },
  {
    name: 'ctx.writeField',
    minManifest: 2,
    cost: componentWrite,
    visibility:
      'Immediate component visibility; write authority required; failed Tick rolls back. Under explicit project10 localReflections/cameraExposure selections, the same operation edits declared semantic resource IDs or exposure fields; it never captures reflection maps or accesses GPU adaptation history. Static contributor or lighting edits invalidate their captured resource, and the host must reject stale source. Cross-field exposure limits still require a valid whole candidate; no implicit renderer capability is granted.',
  },
  {
    name: 'ctx.readBatch',
    minManifest: 2,
    cost: 'O(request count * log component count + total pointer traversal + returned value size).',
    visibility:
      'Ordered independent values, including repeated requests; at most 256 requests and 1MiB result charge.',
  },
  {
    name: 'ctx.writeBatch',
    minManifest: 2,
    cost: 'Bounded input conversion plus indexed grouping and candidate validation. For each affected component, an initial empty-pointer replacement avoids copying its old value; an initial field write copies it once. Later writes update that staged candidate in order. Final charging and Schema validation traverse each affected candidate. At most 256 requests AND 65536 request-charge bytes; these are independent limits, so 256 entries are not always admissible. Original records are retained for Tick undo.',
    visibility:
      'Atomic batch; ordered writes, last duplicate wins. Caller getter side effects are outside batch rollback.',
  },
  {
    name: 'ctx.readComponentEnabled',
    minManifest: 2,
    cost: 'O(log component count).',
    visibility: 'Local component flag; disabled data remains readable.',
  },
  {
    name: 'ctx.setComponentEnabled',
    minManifest: 2,
    cost: 'O(log component count); first changed write also copies component undo data.',
    visibility:
      'Immediate visibility and view invalidation; unchanged value is a no-op; Tick rollback applies.',
  },
  {
    name: 'ctx.queryObjects',
    minManifest: 2,
    cost: 'O(object count + returned ID bytes).',
    visibility:
      'Independent sorted membership snapshot; disabled objects remain included.',
  },
  {
    name: 'ctx.queryComponents',
    minManifest: 2,
    cost: 'O(log type count + log matching component count + page size + returned ID bytes); visits at most limit + 1 candidates.',
    visibility:
      'Sorted independent keys, including disabled components; exclusive ordering cursor, not a pinned snapshot.',
  },
  {
    name: 'ctx.readObject',
    minManifest: 5,
    cost: 'O(log object count + bounded metadata copy).',
    visibility:
      'Reads metadata committed before this callback; queued object writes are not yet visible.',
  },
  {
    name: 'ctx.writeObjectState',
    minManifest: 5,
    cost: 'Subtree authority checks and ancestor cycle checks plus index/derived graph updates; scales with subtree size and ancestor depth.',
    visibility:
      'Full local-state replacement at callback exit; every descendant needs namespace authority; Tick rollback applies.',
  },
  {
    name: 'ctx.instantiatePrefab',
    minManifest: 4,
    cost: 'Copies selected prefab data and validates queued structure/index work; no runtime file read or source JSON reparse.',
    visibility:
      'Requires a selected prefab catalog. Atomic group at callback exit; independent ID map; each object consumes a structural operation.',
  },
  {
    name: 'ctx.spawnTyped',
    minManifest: 2,
    cost: structure,
    visibility:
      'Namespace-authorized structure becomes visible at callback exit; failed Tick rolls back.',
  },
  {
    name: 'ctx.addTypedComponent',
    minManifest: 2,
    cost: structure,
    visibility:
      'Namespace-authorized structure becomes visible at callback exit; failed Tick rolls back.',
  },
  {
    name: 'ctx.removeComponent',
    minManifest: 2,
    cost: structure,
    visibility:
      'Removal commits at callback exit; component authority required; failed Tick rolls back.',
  },
  {
    name: 'ctx.destroy',
    minManifest: 2,
    cost: 'Scales with destroyed subtree and removed component data/index work; /5 expands descendants and checks their authority.',
    visibility:
      'Destruction commits at callback exit; each destroyed object consumes structural budget.',
  },
  {
    name: 'ctx.readInput',
    minManifest: 2,
    cost: 'O(log held-action count + bounded input value copy).',
    visibility: 'Held input survives empty frames; null if never received.',
  },
  {
    name: 'ctx.inputEvents',
    minManifest: 2,
    cost: 'O(current input-event count + returned data size).',
    visibility:
      'Independent ordered events for the current Tick, including press and release.',
  },
  {
    name: 'ctx.getState',
    minManifest: 2,
    cost: 'O(log system count + state copy size).',
    visibility:
      'Independent state value owned by this system; null before initialization.',
  },
  {
    name: 'ctx.setState',
    minManifest: 2,
    cost: 'State conversion/validation plus indexed update and first-write undo copy.',
    visibility: 'Immediate system-state visibility; failed Tick rolls back.',
  },
  {
    name: 'ctx.randomU32',
    minManifest: 2,
    cost: 'O(1) scoped deterministic PRNG update.',
    visibility: 'Shared seeded Tick state; failed Tick restores PRNG state.',
  },
  {
    name: 'ctx.emit',
    minManifest: 2,
    cost: 'O(payload and semantic ID size), including conversion and bounded queue accounting.',
    visibility:
      'Ordered delivery next Tick; failed Tick rolls back queued events.',
  },
  {
    name: 'defineSystem',
    minManifest: 2,
    cost: 'O(1) module helper; program-load descriptor validation is separate.',
    visibility:
      'Declares synchronous onFixedUpdate/onEvent callbacks; persistent state belongs in ctx state APIs.',
  },
  {
    name: 'defineBehavior',
    minManifest: 2,
    cost: 'O(1) alias of defineSystem; program-load descriptor validation is separate.',
    visibility:
      'Declares synchronous callbacks; callback return must be undefined. Object targeting requires explicit native-object-behavior/1, /2 or /3; lifecycle callbacks run under /2 or /3. Unselected definitions retain global system semantics; selected /3 template definitions never fall back to global callbacks at zero instances.',
  },
];
export const gameSdkLimits = {
  maxObjects: 65536,
  maxComponents: 65536,
  maxWorldChargeBytes: 64 * 1024 * 1024,
  maxValueChargeBytes: 65536,
  maxValueNodes: 4096,
  maxValueDepth: 32,
  maxFieldPointerBytes: 4096,
  maxBatchRequestChargeBytes: 65536,
  maxBatchRequests: 256,
  maxBatchReadChargeBytes: 1024 * 1024,
  maxStructuralOperationsPerCallback: 256,
  maxEventsPerTick: 256,
  maxEventChargeBytesPerTick: 1024 * 1024,
  maxInputActions: 256,
  maxInputEventsPerTick: 256,
  maxQueryPage: 256,
  maxPhysicsQueryHits: 256,
  maxAnimationInstances: 4096,
  maxAnimationCatalogs: 256,
  maxAnimationClipsPerCatalog: 256,
  maxAnimationCommandsPerTick: 256,
};

/** Installed names only: project manifest selection is checked by discovery.
 * Return an independent set so callers cannot mutate the shared operation table.
 */
export function gameSdkOperationNames(): Set<string> {
  return new Set(gameSdkOperations.map((operation) => operation.name));
}

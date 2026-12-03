declare module '@aigame/sdk' {
  export type SemanticId = `${string}:${string}`;
  /** Explicit audio/3 component intent. Use existing scoped writeField/writeBatch
   * authority; the engine validates the whole routing graph before commit. */
  export interface GameAudioRoutingBus {
    schemaVersion:'native-audio-bus/2';busId:SemanticId;volume:number;muted:boolean;solo:boolean;bypass:boolean;
    send:SemanticId|'';sendGain:number;filterEnabled:boolean;cutoffHz:number;
  }
  export interface GameAudioStereoListener {
    schemaVersion:'native-audio-listener/2';position:{x:number;y:number;z:number};
    right:{x:number;y:number;z:number};spatialModel:'equal-power-stereo';
  }
  export type GamePersistenceOutcome =
    | { status: 'saved' | 'loaded'; tick: number }
    | { status: 'missing' }
    | { status: 'failed'; code: string };
  export type GamePersistenceResult = {
    id: SemanticId;
    system: SemanticId;
    outcome: GamePersistenceOutcome;
  } & (
    | { slot: string; operation: 'save' | 'load' }
    | { scene: SemanticId; operation: 'scene' }
  );
  export type GameSpatialQuery = (
    | {
        kind: 'region';
        min: [number, number, number];
        max: [number, number, number];
      }
    | { kind: 'nearest'; point: [number, number, number]; radius: number }
    | {
        kind: 'ray';
        origin: [number, number, number];
        direction: [number, number, number];
        length: number;
      }
  ) & {
    limit: number;
    filter?: {
      layers: number;
      include_disabled?: boolean;
      include_hidden?: boolean;
    };
  };
  export type GameSpatialSnapshot = {
    snapshotTick: number;
    hits: Array<{ object: SemanticId; distance: number }>;
  };
  /** Required by /8; /6 and /7 reject an explicit space field. */
  export type GameMixedSpatialQuery = GameSpatialQuery & {
    space: '2d' | '3d';
  };
  export type GameMixedSpatialSnapshot = GameSpatialSnapshot & {
    space: '2d' | '3d';
  };
  type GamePhysicsGeometry<V extends number[]> = (
    | { kind: 'ray'; origin: V; direction: V; distance: number }
    | {
        kind: 'overlap';
        position: V;
        shape:
          | { kind: 'ball'; radius: number }
          | { kind: 'box'; halfExtents: V };
      }
  ) & {
    limit: number;
    filter?: {
      memberships?: number;
      mask?: number;
      includeSensors?: boolean;
      exclude?: SemanticId;
    };
  };
  type GamePhysicsMotion<V extends number[]> = {
    commands: Array<{ kind: 'velocity' | 'impulse'; body: string; value: V }>;
  };
  /** native-scene-physics/3: source-defined joints only; both endpoints require write authority. */
  export type GameNavigationRegionChanges = {version:'navigation-region-update/1';expectedRevision:number;changes:Array<{op:'move_portal';id:SemanticId;position:[number,number,number]}|{op:'remove_portal';id:SemanticId}|{op:'availability';id:SemanticId;available:boolean}>};
  export type GameNavigationRegions = {revision:number;regions:number;availableRegions:number;links:number;resident:number;maxResident:number};
  export type GamePhysicsAssemblyMode = 'driven'|'simulated';
  export type GamePhysicsAssemblyPose = {body:SemanticId;position:[number,number,number];rotation:[number,number,number,number]};
  export type GamePhysicsAssemblyCommands = {version:'physics-assemblies/1';dimension:'3d';commands:Array<{kind:'mode';assembly:SemanticId;mode:GamePhysicsAssemblyMode}|{kind:'drive';assembly:SemanticId;poses:GamePhysicsAssemblyPose[]}>};
  export type GamePhysicsJointCommands = {version:'physics-joints/1'; dimension:'2d'|'3d'; commands:Array<{joint:SemanticId;connected:boolean}>};
  export type GamePhysicsCommands =
    | ({ dimension: '2d' } & GamePhysicsMotion<[number, number]>)
    | ({ dimension: '3d' } & GamePhysicsMotion<[number, number, number]>);
  export type GameCharacterCommand = {
    body: SemanticId;
    translation: [number, number, number];
    offset?: number;
    maxSlopeAngleDegrees?: number;
    snapToGround?: number;
  };
  export type GameCharacterMovement = {
    snapshotTick: number;
    translation: [number, number, number];
    grounded: boolean;
    slidingDownSlope: boolean;
    collisions: SemanticId[];
  };
  export type GamePhysicsQuery =
    | ({ dimension: '2d' } & GamePhysicsGeometry<[number, number]>)
    | ({ dimension: '3d' } & GamePhysicsGeometry<[number, number, number]>);
  export type GamePhysicsSnapshot<
    Q extends GamePhysicsQuery = GamePhysicsQuery,
  > = {
    snapshotTick: number;
    hits: Array<
      { body: SemanticId; transform: ComponentKey } & (Q extends { kind: 'ray' }
        ? { distance: number; point: number[]; normal: number[] }
        : unknown)
    >;
  };
  export type GameObjectState = {
    name: string;
    parent: SemanticId | null;
    enabled: boolean;
    visible: boolean;
    order: number;
  };
  export type GameObjectRecord = {
    local: GameObjectState;
    effective: { enabled: boolean; visible: boolean };
    version: number;
  };
  export type Json =
    | null
    | boolean
    | number
    | string
    | Json[]
    | { [key: string]: Json };
  export type ComponentKey = Readonly<{
    object: SemanticId;
    component: SemanticId;
  }>;
  export type ReadRequest = ComponentKey & Readonly<{ pointer: string }>;
  export type WriteRequest = ReadRequest & Readonly<{ value: Json }>;
  export type TypedComponent = Readonly<{
    enabled?: boolean;
    component_type: SemanticId;
    value: Record<string, Json>;
  }>;
  export type InputValue =
    | boolean
    | number
    | [number, number]
    | [number, number, number];
  export type InputEvent = Readonly<{
    action: SemanticId;
    phase: 'pressed' | 'released' | 'value';
    value: InputValue;
  }>;
  export type GameEvent = Readonly<{
    type: SemanticId;
    sourceSystem: SemanticId;
    payload: Json;
  }>;
  /** Valid only during its callback and until the component is modified. */
  export interface ComponentView {
    read(pointer: string): Json;
  }
  /** SDK v2; callback handles expire. Copies are independent values, not live mutable storage. */
  /** Persistable weak reference. Unload invalidates it; recreating an ID does not revive it. */
  export type SceneReference = Readonly<{
    version: 'native-scene-reference/1'; instance: SemanticId; generation: number; object: SemanticId;
  }>;
  export type SceneInstance = Readonly<{
    definition: SemanticId; generation: number; members: Readonly<Record<SemanticId, SemanticId>>;
  }>;
  /** Explicit native-scene-composition/1 on object-model manifests /5 through /10.
   * Membership is independent of transform parents and business references.
   * A callback shares the existing 256 structural-operation budget. Reads see the
   * last completed callback; creation returns a detached preview. Namespace and
   * engine-owned component restrictions still apply. Whole-World saves only.
   */
  export interface SceneContext {
    readonly version: 'native-scene-composition/1';
    instantiate(definition: SemanticId, instance: SemanticId): SceneInstance;
    describe(instance: SemanticId): SceneInstance | null;
    reference(instance: SemanticId, object: SemanticId): SceneReference | null;
    resolve(reference: SceneReference): SemanticId | null;
    /** Rejects foreign children; direct destroy of instance members is denied. */
    unload(instance: SemanticId): undefined;
  }
  export interface GameNavigationAvoidanceWork {neighbors:number;candidates:number;saturated:boolean;blocked:boolean;mapLimited:boolean;}
  /** Pure JSON-compatible progress. /2 enforces source shapes and separate depth/node/element/text/byte limits. */
export type GameProgressValue = boolean | number | string | readonly GameProgressValue[] | { readonly [key: string]: GameProgressValue };
export type GameProgressRecord = Readonly<Record<string, GameProgressValue>>;
export interface GameContext {
    /** Only when explicitly admitted and attached by the Host. No transport access. */
    readonly network?: {
      status(): { version: 'network-session/1'; role: 'authority' | 'client'; connected: boolean; generation: number; remoteTick: number };
      read(id: SemanticId): number | boolean | string;
      publish(id: SemanticId, value: number | boolean | string): void;
      send(id: SemanticId, value: number | boolean | string): void;
      messages(): readonly { id: SemanticId; value: number | boolean | string }[];
    };
    readonly scene?: SceneContext;
    /** Explicit native-object-behavior/1 binding on a declared schedule entry.
     * Exists/enabled checked before every callback; visible does not stop logic.
     * No additional writable permission. getState remains per schedule entry,
     * including while its target is absent; instance state belongs in components.
     */
    readonly behavior?: Readonly<{version: 'native-object-behavior/1'; object: SemanticId}> | BehaviorInstance;

    /** Requires selected physics and each bound transform's write permission; catalog-born bodies also accept namespace authority.
     * Ordered, atomic admission; applies after all guest callbacks succeed, before physics.
     * At most 256 commands per Tick across callbacks; finite vectors in [-1000,1000].
     * Existing 64KiB charged-value budget also applies per request; split large batches.
     * Velocity: dynamic/kinematic; impulse: dynamic. Failed guest Tick discards the queue.
     * O(C log(B+C)) validation, bounded queue; callback expiry rejects SDK_VIEW_EXPIRED. */
    commandPhysics?(request: GamePhysicsCommands): void;
    /** Ordered intent; shared 256-command Tick budget; guest failure discards it. */
    /** Explicit physics/4. Whole-group authority; committed reads, deferred writes. */
    readonly updateNavigationRegions?: (request:GameNavigationRegionChanges)=>void;
    readonly readNavigationRegions?: ()=>GameNavigationRegions;
    readonly commandPhysicsAssemblies?: (request:GamePhysicsAssemblyCommands)=>void;
    readonly getPhysicsAssemblyMode?: (assembly:SemanticId)=>GamePhysicsAssemblyMode;
    readonly destroyPhysicsAssembly?: (assembly:SemanticId)=>void;
    readonly commandPhysicsJoints?: (request: GamePhysicsJointCommands) => void;
    /** Committed Server connection state. Pending commands are invisible. */
    readonly isPhysicsJointConnected?: (joint: SemanticId) => boolean;
    /** Requires selected physics and object_namespace authority for the whole subtree.
     * Root must own a bound physical body. Removes objects/components at callback exit;
     * committed solver queries remain unchanged until all callbacks succeed.
     * At most 256 affected objects and 256 total physics commands per Tick (one per body).
     * Cannot mix with motion/character intents on removed bodies. Failed guest Tick rolls
     * back components and discards removals; solver-phase failures quarantine the session.
     * Indexed subtree/body work, no full-world copy. Physical creation and saves remain separate. */
    destroyPhysicsObject?(object: SemanticId): void;
    /** Explicit native-physics-prefabs/1 catalog. Namespace-authorized, callback-safe creation.
     * translation offsets source root body positions; components appear at callback exit,
     * solver insertion follows guest success. Motion/deletion start next Tick; motion requires
     * writable transform keys or namespace authority over bodies born through this catalog. Shares 256 physics intents; reserves capacity without
     * credit for pending deletion. Saves require a supported host solver-save contract.
     * Returns source-to-instance object IDs. */
    instantiatePhysicsPrefab?(request: {
      prefab: SemanticId;
      instance: SemanticId;
      translation: [number, number] | [number, number, number];
    }): Record<SemanticId, SemanticId>;
    /** Selected 3D physics only: upright, centered, non-sensor kinematic capsule, zero velocity.
     * Requires bound-transform write permission or namespace authority over a catalog-born body. One move per body/Tick; cannot mix with motion commands.
     * Shared 256-command Tick budget. Translation coordinates [-10,10]; defaults offset .01,
     * slope 45 degrees (0 <= angle < 90), snap .15 (0..1); offset .001..radius/2.
     * Admission O(log B + log Q), no solve. Engine applies ordinary motion then characters in order,
     * then steps physics. Later characters observe earlier commits; no simultaneous solve or autostep.
     * Callback-scoped; guest failure discards intents, solver failure quarantines the session. */
    moveCharacter?(request: GameCharacterCommand): void;
    /** Explicit native-scene-navigation/2 with native-navigation/3 and matching 2D Physics.
     * XY world coordinates, centered kinematic circles. Same authority and shared budgets as 3D navigation. */
    readonly navigate2d?: (request: {agent:SemanticId;target:[number,number]}) => void;
    readonly cancelNavigation2d?: (agent:SemanticId) => void;
    readonly readNavigation2d?: (agent:SemanticId) => ReturnType<NonNullable<GameContext['readNavigation']>>;
    readonly updateNavigationObstacles2d?: (request:{expectedRevision:number;changes:Array<{op:'upsert';obstacle:{id:SemanticId;min:[number,number];max:[number,number]}}|{op:'remove';id:SemanticId}>}) => void;
    readonly readNavigationMap2d?: () => {revision:number;obstacles:Array<{id:SemanticId;min:[number,number];max:[number,number]}>};
    /** Prior committed bounded work; null before a ready request or if avoidance is unselected.
     * Neighbors <=16, candidates <=34; saturation stops movement. No backend handles or velocity cache. */
    readonly readNavigationAvoidance?: (agent:SemanticId) => GameNavigationAvoidanceWork|null;
    /** Explicit native-scene-navigation/1 on Project7–10 with 3D physics. Bound-transform
     * write permission; one intent per agent/Tick, at most 128. Deferred until guest success.
     * Engine owns bounded path search and character following; conflicting motion rejects.
     * Source2 static regions use bounded mesh residency and FIFO sliced region paths.
     * Pending preparation stays queued/searching; failed NAV_ROUTE_UNAVAILABLE describes
     * the selected semantic route, not exhaustive proof of global unreachability. */
    navigate?(request: {
      agent: SemanticId;
      target: [number, number, number];
    }): void;
    /** Same scoped authority/budget as navigate; cancels the current destination. */
    cancelNavigation?(agent: SemanticId): void;
    /** Prior committed engine state, null before a request. O(log A) and scalar copy;
     * no path array. Navigation saves require the host complete AIGEXEC2 solver-save path. */
    readNavigation?(agent: SemanticId): {
      destinationVersion: number;
      meshRevision: number;
      status:
        | 'queued'
        | 'searching'
        | 'ready'
        | 'unreachable'
        | 'outside'
        | 'cancelled'
        | 'invalidated'
        | 'failed';
      error: string | null;
      iterations: number;
      following: 'Waiting' | 'Moving' | 'Arrived' | 'Stopped';
    } | null;

    /** Explicit native-scene-audio/1 (project6–9) or /2 (project10).
     * Committed fixed-Tick voice state;
     * bounded lookups and scalar copy, no resource decoding or device output. */
    readAudio?(voice: SemanticId): {
      voice: SemanticId;
      clip: SemanticId;
      bus: SemanticId;
      frame: number;
      subFrame: number;
      playing: boolean;
      loop: boolean;
      volume: number;
      playSequence: number;
    };
    /** Queued engine-owned state; requires this voice in writable. At most 256
     * controls per Tick. readAudio sees committed state until Tick commit.
     * Host playback support must be checked separately. */
    controlAudio?(request: {
      voice: SemanticId;
      control:
        | { op: 'play'; clip: SemanticId; looping: boolean }
        | { op: 'pause' | 'resume' | 'stop' }
        | { op: 'seek'; frame: number }
        | { op: 'volume'; value: number }
        | { op: 'bus'; id: SemanticId };
    }): void;

    /** Explicit native-scene-animation/1. Committed clock at current fixed Tick;
     * O(log instances + log clips), bounded scalar copy; no pose sampling. */
    readAnimation?(instance: SemanticId): {
      instance: SemanticId;
      clipId: SemanticId;
      sourceTick: number;
      absoluteTick: number;
      playing: boolean;
      loop: boolean;
    };
    /** Requires explicit write permission for the bound clock. Deferred until guest
     * success; 256 commands/Tick; same-Tick reads see committed state. play resets
     * position and retains speed. Callback-scoped; no mutable engine handles. */
    controlAnimation?(request: {
      instance: SemanticId;
      control:
        | { op: 'pause' | 'resume' }
        | { op: 'seek'; position_tick: number }
        | { op: 'speed'; numerator: number; denominator: number }
        | { op: 'play'; clip: SemanticId; looping: boolean };
    }): void;

    /** Requires this system in navigation source obstacle_writers. Callback-scoped;
     * <=16 changes across all systems per Tick and <=16 stored obstacles. No duplicate IDs.
     * Bounded catalog admission, no mesh generation during the callback. Guest success
     * commits one mesh rebuild when content changes, then replans from actual body anchors.
     * Cached base grid <=16384 cells/spans; no source rerasterization. Does not create
     * physical colliders. Reads see prior committed state; engine failure quarantines. */
    updateNavigationObstacles?(request: {
      expectedRevision: number;
      changes: Array<
        | {
            op: 'upsert';
            obstacle: {
              id: SemanticId;
              min: [number, number, number];
              max: [number, number, number];
            };
          }
        | { op: 'remove'; id: SemanticId }
      >;
    }): void;
    /** Callback-scoped detached committed catalog, O(O) copy with O <=16. */
    readNavigationMesh?(): {
      revision: number;
      obstacles: Array<{
        id: SemanticId;
        min: [number, number, number];
        max: [number, number, number];
      }>;
    };

    /** O(log B + log Q + H) detached result from the last completed physics Tick, H <= 256.
     * Null if this known body was not moved in that Tick. Unknown IDs reject. Callback-scoped. */
    readCharacterMovement?(body: SemanticId): GameCharacterMovement | null;
    /** Requires native-scene-physics/1. Last committed solver state; scoped callable, independent results.
     * Resident BVH; worst O(B) candidates + O(H log H + H log B), at most 256 hits.
     * Overflow rejects PHYSICS_QUERY_HIT_LIMIT. With native-physics-residency/1, a query overlapping
     * an unresident region rejects SDK_PHYSICS_QUERY_UNAVAILABLE with semantic unavailableCells;
     * it never returns false empty hits or loads the region. Declare pinned/required regions for remote queries.
     * No truncation, world copy or JSON text round trip. */
    queryPhysicsSnapshot?<Q extends GamePhysicsQuery>(
      request: Q,
    ): GamePhysicsSnapshot<Q>;
    /** Requires explicit game-project/6 (2D shapes) or /7 (3D bounds). Last whole-Tick committed shape bounds;
     * current writes/destruction appear next Tick. At most 256 detached candidates,
     * not exact physics hits. Worst-case O(N) traversal. */
    querySpatialSnapshot?(
      request: GameMixedSpatialQuery,
    ): GameMixedSpatialSnapshot;
    querySpatialSnapshot?(request: GameSpatialQuery): GameSpatialSnapshot;
    readonly tick: number;
    /** Indexed lookup plus path traversal and returned-value copy. JSON Pointer syntax. */
    readField(object: SemanticId, component: SemanticId, pointer: string): Json;
    /** Local component flag, independent of object flags. O(log N); disabled data remains readable. */
    readComponentEnabled(object: SemanticId, component: SemanticId): boolean;
    /** Immediate visibility, component write authority, Tick rollback and view invalidation.
     * Repeated values are no-ops. Systems remain global; queries retain disabled members. */
    setComponentEnabled(
      object: SemanticId,
      component: SemanticId,
      enabled: boolean,
    ): void;
    readView(object: SemanticId, component: SemanticId): ComponentView;
    /** Empty pointer replaces the whole value without copying the old component.
     * Field writes copy the affected component; both paths validate the whole candidate.
     * Input conversion, capacity charging and Tick undo remain required. */
    writeField(
      object: SemanticId,
      component: SemanticId,
      pointer: string,
      value: Json,
    ): void;
    /** At most 256 requests and 64KiB conservative total request charge
     * (4096 nodes, depth 32); ordered copied results, at most 1MiB. */
    readBatch(requests: readonly ReadRequest[]): Json[];
    /** At most 256 writes and 64KiB conservative total request charge
     * (4096 nodes, depth 32); validates all before changing any field.
     * Fewer than 256 entries can still exceed the aggregate request budget.
     * Per component, initial whole-value replacement avoids the old-value copy;
     * an initial field write copies it once. Later writes update the staged candidate. */
    writeBatch(requests: readonly WriteRequest[]): void;
    /** Sorted independent membership snapshot; O(number of objects). */
    queryObjects(): SemanticId[];
    /** Indexed type membership, sorted by object then component ID; independent keys.
     * limit defaults to 256 (1..256). next is an exclusive ordering cursor, not a pinned snapshot.
     * Structure changes appear at callback exit; disabled members remain included.
     * O(log types + log matching components + page size), at most limit+1 candidates. */
    queryComponents(
      type: SemanticId,
      after?: ComponentKey | null,
      limit?: number,
    ): {
      keys: ComponentKey[];
      next: ComponentKey | null;
    };
    /** Requires game-project/5; absent on earlier contexts. O(log N), independent copy.
     * Reads metadata committed before this callback, including after queued writes. */
    readObject?(object: SemanticId): GameObjectRecord;
    /** Requires game-project/5; absent on earlier contexts. Full local state replacement.
     * Commits at callback exit; namespace authority required for every descendant.
     * O(subtree size + ancestor depth); shares the 256-operation callback budget.
     * System callbacks remain global: disabled state does not suspend a system. */
    writeObjectState?(object: SemanticId, state: GameObjectState): void;
    /** Game-project/4 catalog; /5 also preserves local metadata and remaps parents.
     * Atomic group creation at callback exit; O(prefab data size plus index operations).
     * Root uses instance ID, other IDs append SHA256(source ID). Returns independent ID mapping.
     * Counts each object toward the 256 structural operations per callback limit. */
    instantiatePrefab(
      prefab: SemanticId,
      instance: SemanticId,
    ): Record<SemanticId, SemanticId>;
    /** Structure changes become visible at the end of this callback. Namespace authority required. */
    spawnTyped(
      object: SemanticId,
      components: Readonly<Record<string, TypedComponent>>,
    ): void;
    addTypedComponent(
      object: SemanticId,
      component: SemanticId,
      type: SemanticId,
      value: Record<string, Json>,
    ): void;
    removeComponent(object: SemanticId, component: SemanticId): void;
    destroy(object: SemanticId): void;
    /** Held input survives empty input frames. Null means no value has been received. */
    readInput(action: SemanticId): InputValue | null;
    inputEvents(): InputEvent[];
    getState(): Json;
    setState(value: Json): void;
    /** Requires explicit persistence: "native-persistence-mailbox/1" or /2 in the manifest.
     * Slots: 1..64 lowercase ASCII letters/digits/_/-, starting alphanumeric.
     * O(Q), Q <= 16 pending + unconsumed records. Commits with Tick, not immediate I/O.
     * Player and Studio auto-dispatch after explicit capability selection.
     * Save formats are host-specific; cross-host interchange is not implemented. */
    requestSave?(slot: string): SemanticId;
    /** Same opt-in and queue limit. Successful Player load ends the calling world;
     * host receives loaded, while missing/failed enter a later Tick in this world. */
    requestLoad?(slot: string): SemanticId;
    /** Explicit mailbox /2 only. O(Q), shares the 16-record limit with saves.
     * Scene ID is resolved through scripts/scenes.json after Tick commit.
     * Studio/Worker success replaces the world; failed results arrive next Tick.
     * Player window workers dispatch from a compiled native-player/4 catalog;
     * /2 and /3 bundles without that catalog return unsupported. */
    requestScene?(scene: SemanticId): SemanticId;
  /** Explicit native-game-pause/1 or /2; committed domain state, global tick remains unchanged. */
  getGamePause?(): { version: 'native-game-pause/1' | 'native-game-pause/2'; paused: boolean; gameplayTick: number; routeRevision: number };
  /** Declared control owner only. Applies with this Tick, changes eligibility next Tick. */
  setGamePaused?(paused: boolean): void;
  /** Explicit game-flow/1 scalar or /2 structured progress. Owner only; copy on read, validated transactional replacement on write. /2: depth8,4096nodes,1024array elements,32768UTF8 text bytes,65536JSON bytes; source shapes may be stricter. */
  getGameState?<T extends GameProgressRecord = Readonly<Record<string, boolean | number | string>>>(): Readonly<T>;
  setGameState?(state: GameProgressRecord): void;
  /** Captures progress with this Tick. new_game uses defaults; restart carries only declared fields. */
  requestGameFlow?(scene: SemanticId, mode: 'new_game' | 'restart' | 'continue'): SemanticId;
    /** O(Q), own system result only. Independent copy; consumes once with Tick rollback.
     * IDs are scoped to the world, not durable retry keys. Null if pending or absent. */
    takePersistenceResult?(id: SemanticId): GamePersistenceResult | null;
    randomU32(): number;
    /** Ordered delivery next Tick. 256 events / 1MiB total per Tick. */
    emit(type: SemanticId, payload: Json): void;
  }
  export interface GameSystem {
    onFixedUpdate?(context: GameContext): undefined;
    onEvent?(event: GameEvent, context: GameContext): undefined;
  }
  export function defineSystem<T extends GameSystem>(system: T): T;
  /** Factory identity; object semantics require an explicit manifest binding (/1,/2) or prefab permission template (/3). */
  export function defineBehavior<T extends GameBehavior>(behavior: T): T;
  export function defineBehavior<T extends GameSystem>(behavior: T): T;
  /** Explicit Behavior/2 identity; component state stays in the declared own object. */
  export interface BehaviorInstance {
    readonly version: 'native-object-behavior/2' | 'native-object-behavior/3';
    /** Present only for explicit Behavior/3 templates. No creation authority. */
    readonly origin?: Readonly<{ prefab: SemanticId; object: SemanticId; instance: SemanticId }>;
    readonly object: SemanticId;
    readonly generation: number;
    readonly parent: SemanticId | null;
    readonly scene: readonly [SemanticId, number] | null;
    readonly stateComponent: SemanticId;
  }
  /** Retired scopes cannot read/write World or create/save/replace sessions. */
  export interface RetiredBehaviorContext {
    readonly tick: number;
    readonly behavior: BehaviorInstance & Readonly<{retired: true; state: Json}>;
    emit(type: SemanticId, payload: Json): void;
  }
  export interface GameBehavior extends GameSystem {
    onInitialize?(context: GameContext): undefined;
    onEnable?(context: GameContext): undefined;
    onDisable?(context: GameContext | RetiredBehaviorContext): undefined;
    onParentChanged?(context: GameContext): undefined;
    onRestore?(context: GameContext): undefined;
    onDestroy?(context: RetiredBehaviorContext): undefined;
  }
}

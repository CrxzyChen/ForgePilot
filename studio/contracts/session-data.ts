import type { NativeAudioSource } from './compiled-project.ts';
import type { RuntimeAssetReference } from './runtime-session-protocol.ts';
import type { NativeUiStateDocument } from './compiled-project.ts';
import type { RuntimeRenderSnapshot } from './runtime-session-protocol.ts';
import type {NativeControllerWire} from './native-controller-wire.ts';
export type NativeInput = {
  action: string;
  phase: 'pressed' | 'released' | 'value';
  value: boolean | number | number[];
};

export type NativeAdvance = {
  component_observation?:
    | 'presentation-components/1'
    | 'presentation-components/2'
    | 'presentation-components/3'
    | 'presentation-components/4'
    | 'presentation-audio2-components/1';
  persistence_yield?: NativePersistenceYield;
  timing?: NativeTickTiming;
  system_cost?: NativeSystemCost;
  sdk_access_work?: NativeSdkAccessWork;
  world_work?: NativeWorldWork;
  backend_work?: NativeBackendWork;
  contact_work?: NativeContactWork;
  sdk_spatial_work?: NativeSdkSpatialWork;
  spatial_work?: NativeSpatialWork;
  protocol: 'native-session/6';
  work: {
    module_compilations: number;
    module_instantiations: number;
    system_calls: number;
  };
  session: string;
  revision: string;
  sequence: number;
  start_tick: number;
  next_tick: number;
  ticks: unknown[];
  failure: null | {
    code: string;
    detail: string;
    source?: string | null;
    system?: string | null;
  };
};

/** Detached scalar counters for explicitly selected host diagnostics. */
export type NativeContactWork = {
  version: 'native-contact-work/1';
  active_contact_scans: number;
  contact_pair_candidates: number;
  intersection_pair_candidates: number;
  active_contacts_returned: number;
  changed_events_returned: number;
  changed_events_emitted: number;
  continued_events_emitted: number;
};

/** Detached scalar counters for explicitly selected host diagnostics. */
export type NativeBackendWork = {
  version: 'native-backend-work/1';
  physics: null | {
    steps: number;
    insertions: number;
    configured_insertions: number;
    removals: number;
    pose_reads: number;
    transform_writes: number;
    cold_checkpoint_captures: number;
    dynamics_updates: number;
    collider_updates: number;
    mass_recomputations: number;
    query_requests: number;
    query_returned_hits: number;
    query_insertion_leaf_updates: number;
    query_pose_leaf_updates: number;
    commands_queued: number;
    commands_applied: number;
    commands_discarded: number;
  };
  navigation: null | {
    cooks: number;
    source_rasterizations: number;
    obstacle_updates: number;
    query_starts: number;
    iterations: number;
    scheduling_units: number;
    completed: number;
  };
};

export type NativePersistenceYield = {
  version: 'native-persistence-yield/1' | 'native-persistence-yield/2';
  remaining_frames: number;
  pending: Array<
    {
      id: string;
      system: string;
      outcome: null;
    } & (
      | { slot: string; operation: 'save' | 'load' }
      | { scene: string; operation: 'scene'; game_flow?: import('./native-game-flow.ts').NativeGameFlowTransfer }
    )
  >;
};

export type NativeTickTiming = {
  format: 'native-tick-timing/1';
  records: Array<{ tick: number; elapsed_ms: number; committed: boolean; completed_at_ns?: string | null }>;
  /** Independent optional observation extension; absence cannot qualify throughput. */
  clock?: {
    version: 'native-session-timing-clock/1';
    origin: 'NATIVE_SESSION_TIMING_ENABLED';
    status: 'MEASURED' | 'INVALID';
    failure: string | null;
  };
};

/** Bounded host observation; call success does not imply a committed Tick. */
export type NativeSystemCost = {
  format: 'native-system-cost/1';
  complete: boolean;
  dropped_records: number;
  max_records: 256;
  max_returned_bytes: 524288;
  records: Array<{
    tick: number;
    system_id: string;
    module_id: string;
    source: string;
    phase: 'event' | 'update';
    elapsed_ms: number;
    callback_calls: number;
    call_succeeded: boolean;
  }>;
};

export type NativeSdkAccessWork = {
  version: 'native-sdk-access-counters/1';
  read_field: number;
  write_field: number;
  read_batch: number;
  write_batch: number;
  read_view: number;
  view_read: number;
  overflowed: boolean;
};
/** Conservative value_charge bytes, not encoded, allocated or GPU bytes. */
export type NativeWorldWork = {
  version: 'native-world-work/1';
  converted_value_nodes: number;
  converted_value_charge_bytes: number;
  staged_component_clones: number;
  staged_component_charge_bytes: number;
  candidate_validations: number;
  candidate_charge_bytes: number;
  full_world_snapshots: number;
  full_world_snapshot_charge_bytes: number;
  projected_component_charge_bytes: number;
  query_candidates_visited: number;
  type_index_updates: number;
  overflowed: boolean;
};

export type NativeSdkSpatialWork = {
  version: 'native-sdk-spatial-counters/1';
  query_spatial_snapshot: number;
  overflowed: boolean;
};
/** Scalar actual query traversal and committed index work; not world authority. */
export type NativeSpatialWork = {
  version: 'native-spatial-work/1';
  query_calls: number;
  query_visited_nodes: number;
  query_tested_leaves: number;
  max_query_visited_nodes: number;
  max_query_tested_leaves: number;
  index2d_updates: number;
  index3d_updates: number;
  index2d_refits: number;
  index3d_refits: number;
  index2d_rotations: number;
  index3d_rotations: number;
  overflowed: boolean;
};

export type NativePersistentAdvance = {
  receipt: 'native-persistent-advance/1';
  status: 'advanced' | 'replaced' | 'failed';
  initial: Identity;
  final: Identity;
  requestedFrames: number;
  committedFrames: number;
  remainingFrames: NativeInput[][];
  cancelledFrames: NativeInput[][];
  segments: Array<
    NativeAdvanceSummary & {
      persistenceInputs: NativePersistenceDelivery['inputs'];
    }
  >;
  persistence: NativePersistenceReceipt[];
};

export type Identity = { session: string; revision: string; tick: number };

export type NativeAdvanceSummary = Omit<NativeAdvance, 'ticks'> & {
  receipt: 'native-advance-summary/1';
  committedTicks: number;
};

export type NativePersistenceDelivery = {
  session: string;
  inputs: Array<{ id: string; outcome: NativePersistenceOutcome }>;
};

export type NativePersistenceOutcome =
  | { status: 'saved' | 'loaded'; tick: number }
  | { status: 'missing' }
  | { status: 'failed'; code: string };

export type NativePersistenceReceipt = {
  originSession: string;
  requestId: string;
  slot?: string;
  scene?: string;
  status: 'saved' | 'loaded' | 'missing' | 'failed' | 'switched';
  tick: number;
  code?: string;
  sha256?: string;
};

export type NativeAudioSnapshot = Identity & { payload: NativeAudioPayload };

export type NativeAudioPayload = {
  source: NativeAudioSource | null;
  resources: RuntimeAssetReference[];
  voices: NativeAudioRow[];
};

export type NativeAudioRow = { id: string; active: boolean; state: unknown };

export type NativeAudioPatch = {
  version: 'native-worker-audio/1';
  session: string;
  execution: string;
  serial: number;
} & (
  | { reset: true; payload: NativeAudioPayload }
  | { reset: false; baseSerial: number; voices: NativeAudioRow[] }
);

export type NativeUiStatePatch = {
  version: 'native-worker-ui-state/1';
  session: string;
  execution: string;
  serial: number;
  epoch: number;
  baseSerial?: number;
  reset: boolean;
  documents?: NativeUiStateDocument[];
  changes: readonly NativeUiStateChange[];
};

export type NativeUiStateChange = Readonly<{
  document: string;
  node: string;
  fields: NativeUiStateFields;
}>;

export type NativeUiStateFields = Readonly<{
  text: string;
  visible: boolean;
  enabled: boolean;
}>;

export type Journal = {
  replace: boolean;
  changes: readonly NativeUiStateChange[];
};

export type NativeRenderPatch = {
  controller?: Payload['controller'];
  activeSceneId: Payload['activeSceneId'];
  cameras: Patch<Payload['cameras'][number]>;
  drawables: Patch<Payload['drawables'][number]>;
  lights: Patch<Payload['lights'][number]>;
  resources: Patch<Payload['resources'][number]>;
};

/** Private owned Worker presentation transport; canonical patches stay unchanged. */
export type NativeControllerRenderWirePatch = {
  version:'native-controller-render-patch/1';
  patch:NativeRenderPatch;
  controller:NativeControllerWire;
};
export type NativeRenderPatchDelivery = NativeRenderPatch | NativeControllerRenderWirePatch;

export type Payload = RuntimeRenderSnapshot['payload'];

export type Patch<T extends Entry> = { changed: T[]; order?: string[] };

export type Entry = { readonly id: string };

export type NativeWorldChanges = {
  objectStates?: string[];
  objects: string[];
  components: Array<{ key: Key; type: string | null }>;
};

export type Key = { object: string; component: string };

export type NativeAffine2D = [number, number, number, number, number, number];

export type NativeObjectRecord = {
  local: {
    name: string;
    parent: string | null;
    enabled: boolean;
    visible: boolean;
    order: number;
  };
  effective: { enabled: boolean; visible: boolean };
  version: number;
};

export type NativeAffine3D = [
  number,
  number,
  number,
  number,
  number,
  number,
  number,
  number,
  number,
  number,
  number,
  number,
];

import type { RuntimeAssetReference } from "./runtime-session-protocol.ts";
import type { SceneDocument } from "./scene-documents.ts";
import type { NativeControllerResourceCatalog } from "./native-controller-resources.ts";
export type NativeOpenCommand = {
  /** Whole fixed Tick wall time. Native project/10 may opt in to 1–5000 ms. */
  tick_watchdog?: { version: "tick-watchdog/1"; maxTickMs: number };
  game_pause?: import("./native-game-pause.ts").NativeGamePause;
  game_flow?: import("./native-game-flow.ts").NativeGameFlow;
  scene_composition?: import("./native-scene-composition.ts").NativeSceneComposition;
  behaviors?: import("./native-scene-composition.ts").NativeObjectBehaviors;
  persistence_regions?: import("./native-persistence-regions.ts").NativePersistenceRegions;
  physics_residency?: import("./native-physics-residency.ts").NativePhysicsResidencySource;
  activity?: import("./native-activity.ts").NativeActivitySource;
  audio?:
    NativeAudioSource | import("./native-audio-v2.ts").NativeAudioSourceV2 | import("./native-audio-v3.ts").NativeAudioSourceV3 | import("./native-audio-v3.ts").NativeAudioSourceV4;
  animation?: NativeAnimationSource;
  navigation?: NativeNavigationSource;
  physics?: NativeCompiledPhysics["physics"];
  physics_prefabs?: NativePhysicsPrefabs;
  engine_write_policy?: NativeCompiledPhysics["engine_write_policy"];
  persistence?: "native-persistence-mailbox/1" | "native-persistence-mailbox/2";
  spatial?:
    "shape2d-snapshot/2" | "bounds3d-snapshot/1" | "mixed-spatial-snapshots/1";
  object_states?: Record<
    string,
    {
      name: string;
      parent: string | null;
      enabled: boolean;
      visible: boolean;
      order: number;
    }
  >;
  op: "open";
  input_actions: Record<string, "boolean" | "number" | "vec2" | "vec3">;
  project_revision: string;
  registry: unknown;
  objects: string[];
  components: Array<
    [
      { object: string; component: string },
      { component_type: string; enabled?: boolean; value: RecordValue },
    ]
  >;
  modules: Array<{ id: string; source: string; code: string }>;
  systems: Array<{
    id: string;
    module: string;
    export: string;
    writable: Array<{ object: string; component: string }>;
    object_namespace: string | null;
  }>;
  seed: number;
};

export type NativeAudioSource = {
  version: "native-audio-controls/1";
  clips: Array<{ id: string; sample_rate: number; frames: number }>;
  buses: string[];
  voices: Array<{ id: string; key: { object: string; component: string } }>;
};

export type NativeAnimationSource = {
  version:
    | "native-animation-clocks/1"
    | "native-animation-clocks/2"
    | "native-animation-clocks/7";
  /** Strict controller resource records; complete semantic admission belongs to Runtime. */
  events?: Record<string, unknown>;
  controllers?: Record<string, unknown>;
  roots?: Record<string, unknown>;
  actions?: Record<string, unknown>;
  deformations?: Record<string, unknown>;
  skins?: Array<{
    key: { object: string; component: string };
    value: Record<string, string>;
  }>;
  catalog: Array<{
    id: string;
    ticks_per_second: number;
    clips: Array<{ id: string; duration_ticks: number }>;
  }>;
  bindings: Array<{
    id: string;
    key: { object: string; component: string };
    animation: string;
  }>;
};

export type NativeNavigationSource = {
  id: string;
  obstacle_writers?: string[];
  config: {
    radius: number;
    height: number;
    cell_size: number;
    cell_height: number;
    climb: number;
    slope_degrees: number;
  };
  agents: Array<{
    id: string;
    body: string;
    anchor_offset: number[];
    speed: number;
    arrival_distance: number;
    layers?: number;
  }>;
} & (
  | { version: "native-navigation/1"; geometry: NativeNavigationGeometry }
  | { version: "native-navigation/2"; regions: NativeNavigationRegions }
  | { version: "native-navigation/4"; regions: NativeNavigationRegionGraph }
  | { version: "native-navigation/3"; dimension: "2d" | "3d";
      map2d?: NativeNavigationMap2d; geometry?: NativeNavigationGeometry; regions?: NativeNavigationRegions;
      avoidance?: {version:1;neighbors:number;distance:number;horizon:number} }
);
export type NativeNavigationRegionGraph = Omit<NativeNavigationRegions,"version"> & {version:"native-navigation-regions/2"};
export type NativeNavigationMap2d = {version:"native-navigation-map2d/1";polygons:Array<{id:string;layer:number;outer:number[][];holes:number[][][]}>};
export type NativeNavigationGeometry = {
  vertices: number[][];
  triangles: number[][];
  areas?: number[];
};
export type NativeNavigationRegions = {
  version: "native-navigation-regions/1";
  max_resident: number;
  regions: Array<{ id: string; geometry: NativeNavigationGeometry }>;
  portals: Array<{ id: string; regions: [string, string]; position: number[] }>;
};

export type NativeCompiledPhysics = {
  physics: {
    version: "native-physics/3" | "native-physics/4" | "native-physics/5" | "native-physics/6";
    assemblies?: import("./physics-assemblies.ts").PhysicsAssembly[];
    joints?: import("./physics-constraints.ts").PhysicsJoint[];
    world: {
      dimension: "2d" | "3d";
      gravity: number[];
      capacity: number;
      bodies: Body[];
    };
  };
  engine_write_policy: {
    version: "native-engine-write-policy/2";
    components: Key[];
    component_types: string[];
  };
};

export type Body = {
  id: string;
  transform: Key;
  motion: "fixed" | "dynamic" | "kinematic";
  velocity: number[];
  shape:
    | { kind: "compound"; parts: import("./physics-constraints.ts").PhysicsPart[] }
    | { kind: "box"; half_extents: number[] }
    | { kind: "ball"; radius: number }
    | { kind: "capsule"; half_height: number; radius: number }
    | {
        kind: "heightfield";
        surface: import("./native-terrain.ts").TerrainSurface;
        component: Key;
      };
  density: number;
  restitution: number;
  friction: number;
  sensor: boolean;
  memberships: number;
  filter: number;
  collider: { offset: number[]; mass?: number };
  dynamics?: { gravity_scale: number; linear_damping: number };
};

export type Key = { object: string; component: string };

export type NativePhysicsPrefabs = {
  version: "native-physics-prefabs/1";
  catalog: {
    dimension: "2d" | "3d";
    prefabs: Record<
      string,
      NativeCompiledPhysics["physics"]["world"]["bodies"]
    >;
  };
};

export type RecordValue = Record<string, unknown>;

export type NativeCompiledDefinition = {
  saveEvolution?: import('./native-save-evolution.ts').NativeSaveEvolution;
  network?: import('./network-session.ts').NetworkDefinition;
  renderingFeatures?: import('./rendering-features.ts').RenderingFeatures;
  capabilities?: import('./engine-capabilities.ts').EngineCapabilityRequirements;
  resourceBudget?: import('./resource-budget.ts').ResolvedResourceBudget;
  sceneSource: {
    format: "native-scene-source/1";
    sceneId: string;
    path: string;
    sourceSha256: string;
  };
  controllerAttachments?: import("./native-controller-attachments.ts").NativeControllerAttachments;
  controllerResources?: NativeControllerResourceCatalog;
  ui?: NativeUiCatalog;
  resources: RuntimeAssetReference[];
  command: NativeOpenCommand;
  scenePath: string;
  scene: SceneDocument;
};

export type NativeUiCatalog = {
  version:
    | "native-ui-catalog/1"
    | "native-ui-catalog/2"
    | "native-ui-catalog/3"
    | "native-ui-catalog/4"
    | "native-ui-catalog/5"
    | "native-ui-catalog/6";
  resourcesV2?: {
    font: typeof import("./native-ui-resources-v2.ts").NATIVE_UI_FONT_V2 | import("./text-font-set.ts").TextFontSet;
    sources: readonly RuntimeAssetReference[];
    images: readonly import("./native-ui-resources-v2.ts").NativeUiImageResourceV2[];
  };
  stateDocuments?: NativeUiStateDocument[];
  entry?: string;
  documents: Array<{
    id: string;
    source: string;
    sha256: string;
    bytes: number;
    bindings?: Array<{ node: string; action: string }>;
  }>;
};

export type NativeUiStateDocument = {
  id: string;
  staticTextBytes: number;
  bindings: NativeUiStateBinding[];
};

export type NativeUiStateBinding = {
  node: string;
  key: Key;
  maxTextBytes: number;
};

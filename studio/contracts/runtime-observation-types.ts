/** Observation/replay DTOs; no SDK execution is implemented in TypeScript. */
import type { SceneDocument } from './scene-documents.ts';
import type { RuntimeTestAssertion } from './runtime-test-data.ts';
import type {
  RuntimeAudioEvent,
  RuntimeRenderSnapshot,
  RuntimeDebugSnapshot,
  RuntimeSessionId,
} from './runtime-session-protocol.ts';
export type RuntimeCommand = {
  tick: number;
  type: string;
  payload: Record<string, unknown>;
};

export type RuntimeInput = { tick: number; action: string; value: number };
export type RuntimePhysicsContact = {
  key: string;
  space: '2d' | '3d';
  objectA: string;
  colliderA: string;
  objectB: string;
  colliderB: string;
  sensor: boolean;
  normal: [number, number] | [number, number, number];
  contacts: Array<[number, number] | [number, number, number]>;
  impulse: number;
};
export type RuntimePhysicsEvent = RuntimePhysicsContact & {
  phase: 'enter' | 'stay' | 'exit';
  tick: number;
};
export type RuntimeControl = {
  tick: number;
  action: 'disable' | 'destroy';
  objectId: string;
};
export type RuntimeBreakpoint = {
  id: string;
  enabled?: boolean;
  moduleId?: string;
  systemId?: string;
  objectId?: string;
  hook?: string;
  line?: number;
  column?: number;
};

export type RuntimeDiagnostic = {
  code: string;
  severity: 'error' | 'warning' | 'info';
  message: string;
  tick: number;
  phase: string;
  systemId: string | null;
  objectId: string | null;
  moduleId: string | null;
  file: string;
  line: number;
  column: number;
  stack: string;
  state: unknown;
};

export type ProjectRuntimeResult = {
  snapshotPages?: import('./runtime-test-data.ts').RuntimeSnapshotPages;
  saveRequests: import('./player-save-data.ts').PlayerSaveRequest[];
  status: 'completed' | 'paused' | 'failed';
  tick: number;
  seed: number;
  activeScene: string;
  scene: SceneDocument;
  stateHash: string;
  timeline: Array<Record<string, unknown>>;
  systemTrace: Array<Record<string, unknown>>;
  testDebugRetention?: {
    policy: 'recent-successful-calls';
    droppedTimelineEntries: number;
    droppedSystemTraceEntries: number;
    coalescedVisibilityEntries: number;
  };
  diagnostics: RuntimeDiagnostic[];
  snapshots: Array<{
    tick: number;
    activeScene: string;
    scene: SceneDocument;
    stateHash: string;
  }>;
  watches: Array<{ tick: number; path: string; value?: unknown }>;
  pausedAt: Record<string, unknown> | null;
  randomState: number;
  pendingEvents: Array<Record<string, unknown>>;
  pendingLifecycle: Array<Record<string, unknown>>;
  physicsContacts: RuntimePhysicsContact[];
  physicsEvents: RuntimePhysicsEvent[];
  audioEvents: RuntimeAudioEvent[];
  renderSnapshot: RuntimeRenderSnapshot;
  debugSnapshot: RuntimeDebugSnapshot;
  budgets: {
    operations: number;
    events: number;
    memoryUsedBytes: number;
    memoryLimitBytes: number;
  };
  bundle: {
    schemaVersion: '1.0.0';
    sdkVersion: string;
    engineCompatibility: '>=0.2.0-alpha.1 <0.3.0';
    compiler: 'typescript-5.9-es2022-commonjs';
    moduleHashes: Record<string, string>;
    sourceMapHashes: Record<string, string>;
    outputHash: string;
  };
};

export type RunProjectOptions = {
  /** Host-owned navigation policy; explicit receipt replay remains side-effect free. */
  saveIOPolicy?: 'live' | 'preview';
  yieldOnSaveRequest?: boolean;
  saveReceiptInputs?: import('./player-save-data.ts').PlayerSaveReceiptInput[];
  saveReceipts?: import('./player-save-data.ts').PlayerSaveReceipt[];
  scene?: string;
  sceneState?: SceneDocument;
  activeScene?: string;
  startTick?: number;
  started?: boolean;
  randomState?: number;
  pendingEvents?: Array<Record<string, unknown>>;
  pendingLifecycle?: Array<Record<string, unknown>>;
  physicsContacts?: RuntimePhysicsContact[];
  sessionId?: RuntimeSessionId;
  generation?: number;
  sequence?: number;
  ticks?: number;
  seed?: number;
  commands?: RuntimeCommand[];
  inputs?: RuntimeInput[];
  controls?: RuntimeControl[];
  breakpoints?: RuntimeBreakpoint[];
  watches?: string[];
  expectedHashes?: Array<{ tick: number; stateHash: string }>;
  assertions?: RuntimeTestAssertion[];
  testFile?: string;
  persistTrace?: boolean;
  snapshotTicks?: number[];
};

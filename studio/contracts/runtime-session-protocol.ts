import type { DirectionalShadowSettings } from './render-settings.ts';
export const RUNTIME_PROTOCOL_VERSION = '3.0.0-preview.1' as const;

export type RuntimeProtocolVersion = typeof RUNTIME_PROTOCOL_VERSION;
export type RuntimeSessionId = `session:${string}`;
export type RuntimeSemanticId = `${string}:${string}`;
export type RuntimeHash = string;
export type Vector2 = readonly [number, number];
export type Vector3 = readonly [number, number, number];
export type Quaternion = readonly [number, number, number, number];
export type LinearColor = readonly [number, number, number, number];

export type RuntimeSessionState =
  | 'stopped'
  | 'starting'
  | 'playing'
  | 'paused'
  | 'stepping'
  | 'reloading'
  | 'stopping'
  | 'failed';

export type RuntimeEnvelope<TKind extends string, TPayload> = Readonly<{
  protocolVersion: RuntimeProtocolVersion;
  kind: TKind;
  sessionId: RuntimeSessionId;
  generation: number;
  sequence: number;
  tick: number;
  correlationId?: RuntimeSemanticId;
  payload: Readonly<TPayload>;
}>;

export type RuntimeControlAction =
  'start' | 'pause' | 'resume' | 'step' | 'stop' | 'restart' | 'reload';

export type RuntimeControlMessage = RuntimeEnvelope<
  'session.control',
  {
    action: RuntimeControlAction;
    seed?: number;
    expectedState?: RuntimeSessionState;
    reloadPolicy?:
      'migrate-authoritative' | 'restart-authoritative' | 'presentation-only';
  }
>;

export type RuntimeStateMessage = RuntimeEnvelope<
  'session.state',
  {
    state: RuntimeSessionState;
    previousState?: RuntimeSessionState;
    projectHash: RuntimeHash;
    activeSceneId: RuntimeSemanticId;
    stateHash: RuntimeHash | null;
    reloadOutcome?: 'not-applicable' | 'migrated' | 'restarted' | 'rejected';
    reason?: string;
  }
>;

export type RuntimeInputValue = boolean | number | Vector2 | Vector3;

export type RuntimeInputActionMessage = RuntimeEnvelope<
  'input.action',
  {
    actionId: RuntimeSemanticId;
    phase: 'pressed' | 'released' | 'value';
    targetTick: number;
    value: RuntimeInputValue;
    source?: 'keyboard' | 'pointer' | 'gamepad' | 'replay' | 'automation';
  }
>;

export type RuntimePhysicsEventMessage = RuntimeEnvelope<
  'physics.event',
  {
    phase: 'enter' | 'stay' | 'exit';
    space: '2d' | '3d';
    objectA: RuntimeSemanticId;
    colliderA: RuntimeSemanticId;
    objectB: RuntimeSemanticId;
    colliderB: RuntimeSemanticId;
    sensor: boolean;
    normal?: Vector2 | Vector3;
    contacts?: readonly (Vector2 | Vector3)[];
    impulse?: number;
  }
>;

export type RuntimeAssetReference = Readonly<{
  id: RuntimeSemanticId;
  kind: 'image' | 'audio' | 'font' | 'mesh' | 'material' | 'shader' | 'light-probes' | 'reflection-probes';
  sourceHash: RuntimeHash;
  derivedHash?: RuntimeHash;
  projectPath: string;
  variant?: string;
}>;

export type RuntimeTransform2D = Readonly<{
  /** Native world affine [a,b,c,d,tx,ty]; when present it replaces local TRS. */
  matrix?: readonly [number, number, number, number, number, number];
  position: Vector2;
  /** Degrees, counter-clockwise in the Y-up world (not radians). */
  rotation: number;
  scale: Vector2;
}>;

export type RuntimeTransform3D = Readonly<{
  position: Vector3;
  rotation: Quaternion;
  scale: Vector3;
}>;

export type RuntimeCameraProjection = Readonly<{
  imaging?: import('./native-camera-imaging.ts').CameraImaging | import('./native-camera-exposure.ts').NativeCameraExposure;
  environmentVisibility?: import('./native-environment-visibility.ts').EnvironmentVisibility;
  spatialLighting?: import('./native-spatial-lighting.ts').SpatialLighting;
  /** Full affine camera world matrix; overrides transform3d TRS when present. */
  worldMatrix?: import('./animation-bindings.ts').AnimationMatrix;
  /** Inverse world linear basis, applied around transform2d.position. */
  viewBasis2d?: readonly [number, number, number, number];
  id: RuntimeSemanticId;
  space: '2d' | '3d' | 'ui';
  primary: boolean;
  transform2d?: RuntimeTransform2D;
  transform3d?: RuntimeTransform3D;
  orthographicHeight?: number;
  verticalFovRadians?: number;
  near?: number;
  far?: number;
  clearColor?: LinearColor;
}>;

export type RuntimeDrawableProjection = Readonly<{
  /** Optional primitive dielectric roughness; absent retains legacy shading. */
  roughness?: number;
  meshVariants?: import('./native-scene-interaction.ts').MeshVariants;
  waterInteraction?: import('./native-scene-interaction.ts').WaterInteraction;
  waterImpulses?: import('./native-scene-interaction.ts').WaterImpulse[];
  particleMedium?: import('./native-particle-medium.ts').NativeParticleMedium;
  burst?: import('./native-burst3d.ts').Burst3D;
  burstEmissions?: readonly import('./native-burst3d.ts').BurstEmission[];
  materialBinding?: import('./native-material-binding.ts').NativeMaterialBinding;
  resourceLod?: Readonly<{ version: 'native-static-mesh-lod/1'; resources: readonly [RuntimeAssetReference, RuntimeAssetReference] }>;
  id: RuntimeSemanticId;
  objectId: RuntimeSemanticId;
  space: '2d' | '3d' | 'ui';
  primitive:
    'sprite2d' | 'shape2d' | 'text2d' | 'mesh3d' | 'ui-text' | 'ui-image';
  visible: boolean;
  animationLod?: import('./animation-bindings.ts').AnimationLodBinding;
  boneLod?: import('./animation-bindings.ts').AnimationBoneLodBinding;
  layer: number;
  transform2d?: RuntimeTransform2D;
  transform3d?: RuntimeTransform3D;
  /** Derived affine world transform; preserves socket shear without TRS decomposition. */
  worldMatrix?: import('./animation-bindings.ts').AnimationMatrix;
  asset?: RuntimeAssetReference;
  rootMotion?: import('./animation-bindings.ts').AnimationRootMotionBinding;
  constraints?: import('./animation-bindings.ts').AnimationConstraintBinding;
  morph?:
    | import('./animation-bindings.ts').AnimationMorphBinding
    | import('./animation-bindings.ts').AnimationMorphRetargetBinding;
  animation?:
    | import('./animation-bindings.ts').AnimationNodeBinding
    | import('./animation-bindings.ts').AnimationNodeLayerBinding
    | import('./animation-bindings.ts').AnimationNodeMachineBinding
    | import('./animation-bindings.ts').AnimationSceneBinding
    | import('./animation-bindings.ts').AnimationLayerBinding;
  material?: RuntimeAssetReference;
  texture?: RuntimeAssetReference;
  resourceIssue?: Readonly<{
    code: 'RUNTIME_RESOURCE_REFERENCE_INVALID';
    componentId: string;
    field: 'mesh' | 'texture';
    reference: string;
    reason:
      'missing' | 'invalid' | 'unavailable' | 'ambiguous' | 'kind-mismatch';
  }>;
  tint?: LinearColor;
  text?: string;
  size?: Vector2;
  pivot?: Vector2;
  filter?: 'nearest' | 'linear';
  atlasRegion?: readonly [number, number, number, number];
  atlasRegionUnits?: 'pixels';
  inputAction?: string;
}>;

export type RuntimeDirectionalLightProjection = Readonly<{
  lightProbes?: import('./native-light-probes.ts').NativeLightProbes;
  reflectionProbes?: import('./native-reflection-probes.ts').NativeReflectionProbes;
  environment?: import('./native-environment.ts').NativeEnvironment;
  id: RuntimeSemanticId;
  objectId: RuntimeSemanticId;
  kind: 'directional';
  shadow?: DirectionalShadowSettings;
  /** Optional constant fill for reproducible model observation; default 0.22. */
  ambientIntensity?: number;
  color: LinearColor;
  intensity: number;
  direction?: Vector3;
}>;

/** R15 wire preparation only; content selection remains unavailable until its
 * compiler/runtime/host vertical slice passes. No GPU handles enter this DTO. */
export type RuntimePointLightProjection = Readonly<{
  id: RuntimeSemanticId;
  objectId: RuntimeSemanticId;
  kind: 'point';
  burst?: import('./native-burst3d.ts').Burst3D;
  burstEmissions?: readonly import('./native-burst3d.ts').BurstEmission[];
  position: Vector3;
  radius: number;
  color: LinearColor;
  intensity: number;
  ambientIntensity: 0;
  direction?: never;
  shadow?: never;
}>;

export type RuntimeLightProjection =
  | RuntimeDirectionalLightProjection
  | RuntimePointLightProjection;

export type RuntimeRenderSnapshot = RuntimeEnvelope<
  'render.snapshot',
  {
    activeSceneId: RuntimeSemanticId;
    cameras: readonly RuntimeCameraProjection[];
    drawables: readonly RuntimeDrawableProjection[];
    lights: readonly RuntimeLightProjection[];
    resources: readonly RuntimeAssetReference[];
    controller?: Readonly<{
      version: 'native-controller-render/1';
      catalog: import('./native-controller-resources.ts').NativeControllerResourceCatalog;
      observation: import('./native-animation-pose.ts').NativeAnimationPoseObservation;
    }>;
  }
>;

export type RuntimeAudioEvent = RuntimeEnvelope<
  'audio.event',
  {
    eventId: RuntimeSemanticId;
    action: 'play' | 'stop' | 'pause' | 'resume' | 'set-volume' | 'set-muted';
    busId: RuntimeSemanticId;
    clip?: RuntimeAssetReference;
    instanceId?: RuntimeSemanticId;
    volume?: number;
    loop?: boolean;
    muted?: boolean;
  }
>;

export type RuntimeDiagnostic = Readonly<{
  code: string;
  severity: 'error' | 'warning' | 'info';
  message: string;
  tick: number;
  phase?: RuntimeSemanticId;
  systemId?: RuntimeSemanticId;
  moduleId?: RuntimeSemanticId;
  objectId?: RuntimeSemanticId;
  projectPath?: string;
  line?: number;
  column?: number;
}>;

export type RuntimeDebugSnapshot = RuntimeEnvelope<
  'debug.snapshot',
  {
    stateHash: RuntimeHash;
    diagnostics: readonly RuntimeDiagnostic[];
    watches: Readonly<Record<string, unknown>>;
    systemTrace: readonly Readonly<Record<string, unknown>>[];
    budgets: Readonly<{
      memoryBytes: number;
      instructions: number;
      events: number;
    }>;
  }
>;

export type RuntimeSessionMessage =
  | RuntimeControlMessage
  | RuntimeStateMessage
  | RuntimeInputActionMessage
  | RuntimePhysicsEventMessage
  | RuntimeRenderSnapshot
  | RuntimeAudioEvent
  | RuntimeDebugSnapshot;

export const PREVIEW_HOST_PROTOCOL_VERSION = RUNTIME_PROTOCOL_VERSION;

export type PreviewHostId = `preview-host:${string}`;
export type PreviewSurfaceId = `surface:${string}`;
export type PreviewHostMessageKind =
  | 'host.hello'
  | 'host.ready'
  | 'surface.attach'
  | 'surface.resize'
  | 'surface.detach'
  | 'frame.ready'
  | 'frame.ack'
  | 'host.health'
  | 'host.failure'
  | 'host.shutdown';

export type PreviewHostMessage = Readonly<{
  protocolVersion: RuntimeProtocolVersion;
  kind: PreviewHostMessageKind;
  hostId: PreviewHostId;
  sequence: number;
  correlationId?: RuntimeSemanticId;
  payload: Readonly<Record<string, unknown>>;
}>;

export function isRuntimeSessionId(value: string): value is RuntimeSessionId {
  return /^session:[a-z0-9][a-z0-9_-]*$/u.test(value);
}

export function isRuntimeSemanticId(value: string): value is RuntimeSemanticId {
  return /^[a-z][a-z0-9_-]*:[a-z0-9][a-z0-9_./-]*$/u.test(value);
}

export function assertRuntimeSequence(
  previous: Pick<
    RuntimeSessionMessage,
    'sessionId' | 'generation' | 'sequence'
  >,
  next: Pick<RuntimeSessionMessage, 'sessionId' | 'generation' | 'sequence'>,
): void {
  if (
    previous.sessionId !== next.sessionId ||
    previous.generation !== next.generation ||
    next.sequence <= previous.sequence
  ) {
    throw new Error('RUNTIME_PROTOCOL_SEQUENCE_INVALID');
  }
}

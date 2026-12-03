import type { SceneDocument } from './scene-documents.ts';
import type { NativeAudioSource, NativeUiStateDocument } from './compiled-project.ts';
import type { RuntimeAssetReference, RuntimeRenderSnapshot, RuntimeSessionId } from './runtime-session-protocol.ts';
import type { Identity, Key, NativeAffine2D, NativeAffine3D, NativeObjectRecord, NativeWorldChanges, NativeUiStateFields, Journal } from './session-data.ts';

/** Internal derived-state ports. They do not expose or own the authoritative Rust world. */
export type SessionObservation = Identity & {
  failed: boolean;
  components: Array<{
    key: Key;
    objectExists: boolean;
    component: {
      enabled?: boolean;
      component_type: string;
      value: unknown;
    } | null;
  }>;
};
export type ProjectionSelection =
  | boolean
  | 'presentation-components/1'
  | 'presentation-components/2'
  | 'presentation-components/3'
  | 'presentation-components/4'
    | 'presentation-audio2-components/1';
export type RenderProjectionWork = {
  convertedObjects: number;
  orderingPasses: number;
  resourceOrderingPasses: number;
};
export type RenderProjectionDiagnostic = { code: string; message: string };
export interface ProjectionWorld {
  readonly tick: number;
  readonly copiedComponents: number;
  readonly transferredComponents: number;
  readonly stagedComponents: number;
  readonly reusedImmutableComponents: number;
  readonly residency: {
    residentComponents: number;
    residentComponentBytes: number;
  };
  readonly initializationWork: {
    validatedComponents: number;
    createdComponentRecords: number;
  };
  readonly hasObjectState: boolean;
  readonly presentationCopies: {
    matrices3d?: number;
    records: number;
    matrices: number;
  };
  installObjectState(
    metadata: unknown,
    matrices: unknown,
    matrices3d?: unknown,
  ): void;
  objectPresentation(object: string): {
    metadata: NativeObjectRecord;
    matrix: NativeAffine2D;
    matrix3d?: NativeAffine3D | null;
  } | null;
  objectIds(): string[];
  hasObject(object: string): boolean;
  componentTypes(object: string): Array<{ key: Key; type: string }>;
  observe(requests: Key[]): Pick<SessionObservation, 'tick' | 'components'>;
  applyRecords(
    receipts: unknown[],
    collectChanges: boolean,
  ): NativeWorldChanges | undefined;
  applyTransferredRecords(
    receipts: unknown[],
    collectChanges: boolean,
  ): NativeWorldChanges | undefined;
}
export interface RenderProjectionPort {
  readonly work: RenderProjectionWork;
  readonly error: RenderProjectionDiagnostic | undefined;
  recreate(world: ProjectionWorld): RenderProjectionPort;
  update(world: ProjectionWorld, changes: NativeWorldChanges): void;
  snapshot(
    sessionId: RuntimeSessionId,
    generation: number,
    sequence: number,
    tick: number,
  ): RuntimeRenderSnapshot | undefined;
}
export interface AudioProjectionPort {
  readonly payload: import('./native-audio-delivery.ts').NativeAudioDeliveryPayload;
  readonly work: { convertedVoices: number } | { voices: number; buses: number; listener: number; emitters: number };
  recreate(world: ProjectionWorld): AudioProjectionPort;
  update(world: ProjectionWorld, changes: NativeWorldChanges): void;
}
export interface UiStateProjectionPort {
  readonly work: {
    convertedStates: number;
    changedNodes: number;
    pendingNodes: number;
  };
  update(world: ProjectionWorld, changes: NativeWorldChanges): void;
  snapshot(
    document: string,
  ): ReadonlyArray<Readonly<{ node: string; fields: NativeUiStateFields }>>;
  drain(): Journal | undefined;
}
export interface SessionProjectionFactories {
  preparedWorld(
    initial: { tick: number; objects: unknown; components: unknown },
    selection: ProjectionSelection,
  ): ProjectionWorld;
  transferredWorld(
    checkpoint: unknown,
    selection: ProjectionSelection,
  ): ProjectionWorld;
  render(
    scene: SceneDocument,
    world: ProjectionWorld,
    resources: RuntimeAssetReference[],
  ): RenderProjectionPort;
  audio(
    world: ProjectionWorld,
    source: NativeAudioSource | import('./native-audio-v2.ts').NativeAudioSourceV2 | import('./native-audio-v3.ts').NativeAudioSourceV3 | import('./native-audio-v3.ts').NativeAudioSourceV4 | undefined,
    resources: RuntimeAssetReference[],
  ): AudioProjectionPort;
  uiState(
    world: ProjectionWorld,
    documents: NativeUiStateDocument[],
  ): UiStateProjectionPort;
}

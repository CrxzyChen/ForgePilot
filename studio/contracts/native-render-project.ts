import type { NativeCompiledDefinition } from './compiled-project.ts';
import type { SceneDocument } from './scene-documents.ts';
import type { RuntimeAssetReference } from './runtime-session-protocol.ts';
import type { ProjectionWorld, RenderProjectionPort, SessionProjectionFactories } from './session-projection-ports.ts';
import type { NativeControllerResourceCatalog } from './native-controller-resources.ts';
import type { NativeAnimationSource } from './compiled-project.ts';
import type { NativeAnimationPoseRequest, NativeAnimationPoseObservation } from './native-animation-pose.ts';

/** Internal presentation composition, independent of the process/Worker owner. */
export interface NativeControllerRenderPort extends RenderProjectionPort {
  readonly controllerVersion: 'native-controller-render/1';
  /** Internal opt-in: requests read only committed world and immutable source
   * bindings, so they may start before this port's derived update. */
  readonly poseRequestsBeforeUpdate?: boolean;
  poseRequests(world: ProjectionWorld): NativeAnimationPoseRequest[];
  acceptPoses(observation: NativeAnimationPoseObservation): void;
  /** Installed private host transport; no guest/public capability registration. */
  readonly committedPoseCatalog?: NativeControllerResourceCatalog;
  readonly advanceControllerVersion?: 'native-advance-controller/1';
  readonly committedPoseSelection?: readonly import('./native-animation-pose.ts').NativeAnimationPoseSelection[];
  acceptControllerPacket?(packet: NonNullable<import('./runtime-session-protocol.ts').RuntimeRenderSnapshot['payload']['controller']>): void;
}

/** Explicit selected delivery metadata; no live world or GPU handles. */
export type NativeRenderSelection = { version: 'native-scene-render/1'; lightProbes?: 'native-light-probes/1'; localReflections?: 'native-reflection-probes/1'; cameraExposure?: 'native-camera-exposure/1' };
export type NativeRenderedDefinition = NativeCompiledDefinition & { rendering?: NativeRenderSelection };
export interface NativeRenderProjectionFactories extends SessionProjectionFactories {
  controllerRender?(
    scene: SceneDocument,
    world: ProjectionWorld,
    resources: RuntimeAssetReference[],
    rendering: NativeRenderSelection,
    catalog: NativeControllerResourceCatalog,
    bindings: NativeAnimationSource['bindings'],
    attachments?: import('./native-controller-attachments.ts').NativeControllerAttachments,
  ): NativeControllerRenderPort;
  selectedRender?(
    scene: SceneDocument,
    world: ProjectionWorld,
    resources: RuntimeAssetReference[],
    rendering: NativeRenderSelection,
  ): RenderProjectionPort;
}

import type { AnimationMatrix, AnimationVector3 } from './animation-bindings.ts';
export type NativeAnimationPoseRequest = {
  instance: string;
  sourceHash: string;
  actorWorld: AnimationMatrix;
};
export type NativeAnimationPoseSelection = Pick<NativeAnimationPoseRequest, 'instance' | 'sourceHash'>;
export type NativeAnimationLocalPose = {
  translation: AnimationVector3;
  rotation: [number, number, number, number];
  scale: AnimationVector3;
};
export type NativeAnimationPoseSnapshot = {
  version: 'native-animation-pose-snapshot/1' | 'native-animation-pose-snapshot/2';
  instance: string;
  sourceHash: string;
  committedTick: number;
  poses: Record<string, NativeAnimationLocalPose>;
  boneWorlds: Record<string, AnimationMatrix>;
  nodeWorlds: Record<string, AnimationMatrix>;
  socketId: string;
  socketWorld: AnimationMatrix;
  deformation?: {
    constraintHash: string;
    morphHash: string;
    morphBaseHash: string;
    morphWeights: Record<string, number>;
  };
};
export type NativeAnimationPoseObservation = {
  version: 'native-animation-pose-observation/1';
  session: string;
  revision: string;
  tick: number;
  actors: NativeAnimationPoseSnapshot[];
};

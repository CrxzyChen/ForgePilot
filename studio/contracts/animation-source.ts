import type { AnimationMatrix, AnimationVector3 } from './animation-bindings.ts';

/** Quaternion components are x, y, z, w. */
export type AnimationQuaternion = [number, number, number, number];
export type AnimationPose = {
  translation: AnimationVector3;
  rotation: AnimationQuaternion;
  scale: AnimationVector3;
};
export type AnimationNode = {
  id: string;
  parentId: string | null;
  pose: AnimationPose;
};
export type AnimationSkeleton = { id: string; bones: AnimationNode[] };
export type AnimationSkin = {
  /** Required in source 1.1; absent in 1.0 means rest-pose. */
  bindingMode?: 'rest-pose' | 'mesh-to-joint';
  id: string;
  skeletonId: string;
  meshResourceId: string;
  meshPartId: string;
  /** rest-pose: mesh bind to skeleton; mesh-to-joint: output local to skeleton. */
  bindMatrix: AnimationMatrix;
  /** rest-pose: inverse world bind TRS; mesh-to-joint: source mesh to joint coordinates. */
  bindings: { boneId: string; inverseBindMatrix: AnimationMatrix }[];
  vertices: {
    vertexId: string;
    influences: { boneId: string; weight: number }[];
  }[];
};
export type AnimationMeshBinding = {
  id: string;
  nodeId: string;
  meshResourceId: string;
  meshPartId: string;
  /** Maps model-space geometry into the bound node's local coordinates. */
  bindMatrix: AnimationMatrix;
  vertexIds: string[];
};
export type AnimationKey = {
  id: string;
  tick: number;
  value: AnimationVector3 | AnimationQuaternion;
  inTangent?: AnimationVector3 | AnimationQuaternion;
  outTangent?: AnimationVector3 | AnimationQuaternion;
};
export type AnimationTrack = {
  id: string;
  target: { kind: 'bone' | 'node'; id: string };
  path: 'translation' | 'rotation' | 'scale';
  interpolation: 'STEP' | 'LINEAR' | 'CUBICSPLINE';
  keys: AnimationKey[];
};
export type AnimationClip = {
  id: string;
  durationTicks: number;
  tracks: AnimationTrack[];
};
export type AnimationSource = {
  schemaVersion: '1.0.0' | '1.1.0' | '1.2.0' | '1.3.0';
  animationId: string;
  ticksPerSecond: number;
  nodes: AnimationNode[];
  skeletons: AnimationSkeleton[];
  skins: AnimationSkin[];
  /** Required only in 1.3; unskinned geometry, without synthetic joints. */
  meshes?: AnimationMeshBinding[];
  clips: AnimationClip[];
};
/** Minimal admitted inputs consumed by local-pose sampling; geometry weights are not read. */
export type AnimationSamplingSource = Pick<AnimationSource, 'nodes' | 'skeletons' | 'clips'>;
/** Palette calculation needs semantic bindings, not per-vertex influences. */
export type AnimationPaletteSource = Pick<AnimationSource, 'skeletons'> & {
  skins: Omit<AnimationSkin, 'vertices'>[];
};
/** Final node transforms do not consume authoring vertex correspondence. */
export type AnimationNodeTransformSource = Pick<AnimationSource, 'nodes'> & {
  meshes?: Omit<AnimationMeshBinding, 'vertexIds'>[];
};
/** Derived playback projection after full source admission and GPU packet compilation.
 * This is not an AnimationSource and cannot be used to recompile weights or author a model.
 */
export type PreparedAnimationPlaybackSource = AnimationSamplingSource & AnimationPaletteSource & AnimationNodeTransformSource & {
  format: 'prepared-animation-playback/1';
  sourceSchemaVersion: AnimationSource['schemaVersion'];
  sourceSha256: string;
  animationId: string;
  ticksPerSecond: number;
};
export type AnimationDiagnostic = {
  code: string;
  path: string;
  message: string;
};
export class AnimationSourceError extends Error {
  readonly diagnostics: AnimationDiagnostic[];
  constructor(diagnostics: AnimationDiagnostic[]) {
    super(
      diagnostics.map((d) => `${d.code} ${d.path}: ${d.message}`).join('\n'),
    );
    this.name = 'AnimationSourceError';
    this.diagnostics = diagnostics;
  }
}

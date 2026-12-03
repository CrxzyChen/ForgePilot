import type { AssetCandidatePreviewAnimation } from '../../contracts/asset-candidate-preview.ts';
import { animationSkinPalette } from '../../animation/animation-skinning.ts';
import { animationNodeMeshPoseTransform } from '../../animation/animation-node-mesh-sampling.ts';
import { sampleAnimationSourceTick } from '../../animation/animation-sampler.ts';
import { WebGlSkinner } from './webgl-animation-skinner.ts';

/** Disposable review playback over admitted data; no project/resource lookup or IPC. */
export class ModelPreviewAnimation {
  readonly outputs = new Map<string, WebGLBuffer>();
  transforms: Record<string, number[]> = {};
  private readonly skins: {
    part: AssetCandidatePreviewAnimation['parts'][number];
    kernel: WebGlSkinner;
    palette: Float32Array;
  }[] = [];
  private disposed = false;
  constructor(
    gl: WebGL2RenderingContext,
    private readonly animation: AssetCandidatePreviewAnimation,
    meshes: readonly { partId: string; sourcePartId: string; count: number }[],
  ) {
    const ids = new Set<string>();
    let bytes = 0;
    try {
      if (animation.source.format !== 'prepared-animation-playback/1')
        throw Error('ANIMATION_PREVIEW_SOURCE_VERSION');
      if (animation.parts.length > 256)
        throw Error('ANIMATION_PREVIEW_PART_BUDGET');
      for (const part of animation.parts) {
        const mesh = meshes.find((value) => value.partId === part.partId);
        if (
          !mesh ||
          mesh.sourcePartId !== part.sourcePartId ||
          ids.has(part.partId) ||
          mesh.count !== part.vertexCount ||
          part.vertexBytes.byteLength !== part.vertexCount * 128
        )
          throw Error('ANIMATION_PREVIEW_GEOMETRY_MISMATCH');
        ids.add(part.partId);
        bytes +=
          part.vertexBytes.byteLength +
          part.vertexCount * 64 +
          part.boneIds.length * 64;
        if (!Number.isSafeInteger(bytes) || bytes > 128 * 1024 * 1024)
          throw Error('ANIMATION_PREVIEW_GPU_BUDGET');
        if (part.kind !== 'skin') continue;
        const kernel = new WebGlSkinner(
          gl,
          part.vertexBytes,
          part.boneIds.length,
        );
        this.skins.push({
          part,
          kernel,
          palette: new Float32Array(part.boneIds.length * 16),
        });
        this.outputs.set(part.partId, kernel.buffer);
      }
      this.seek(null, 0);
    } catch (error) {
      this.dispose();
      throw error;
    }
  }
  seek(clipId: string | null, tick: number) {
    if (this.disposed) throw Error('ANIMATION_PREVIEW_DISPOSED');
    const source = this.animation.source;
    const poses =
      clipId === null
        ? [
            ...source.nodes.map((node) => ({
              id: node.id,
              kind: 'node' as const,
              pose: node.pose,
            })),
            ...source.skeletons.flatMap((skeleton) =>
              skeleton.bones.map((bone) => ({
                id: bone.id,
                kind: 'bone' as const,
                pose: bone.pose,
              })),
            ),
          ]
        : sampleAnimationSourceTick(source, clipId, tick).poses;
    const byId = new Map(poses.map((value) => [value.id, value.pose]));
    const transforms: Record<string, number[]> = {};
    for (const part of this.animation.parts) {
      if (part.kind === 'node')
        transforms[part.partId] = animationNodeMeshPoseTransform(
          source,
          part.bindingId,
          this.animation.meshResourceId,
          part.sourcePartId,
          poses,
        );
    }
    for (const { part, kernel, palette } of this.skins) {
      const matrices = animationSkinPalette(source, part.bindingId, byId);
      part.boneIds.forEach((id, index) => {
        const matrix = matrices.get(id);
        if (!matrix) throw Error('ANIMATION_PREVIEW_BONE_REFERENCE');
        palette.set(matrix, index * 16);
      });
      kernel.update(new Uint8Array(palette.buffer));
    }
    this.transforms = transforms;
  }
  dispose() {
    if (this.disposed) return;
    for (const { kernel } of this.skins) kernel.dispose();
    this.skins.length = 0;
    this.outputs.clear();
    this.transforms = {};
    this.disposed = true;
  }
}

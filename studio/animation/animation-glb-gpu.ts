import type { importAnimationGlb } from './animation-glb-import.ts';
import { animationGpuPacket, type AnimationRenderVertex } from './animation-gpu-packet.ts';
import { prepareModelTangents } from '../model/model-tangent-frame.ts';
import { AnimationSourceError, type AnimationPose } from '../contracts/animation-source.ts';

/** Disposable triangle-corner adapter for an already validated GLB import. */
export function animationGlbGpu(
  imported: ReturnType<typeof importAnimationGlb>,
  skinId: string,
  poses?: ReadonlyMap<string, AnimationPose>,
) {
  const fail = (message: string): never => {
    throw new AnimationSourceError([
      { code: 'ANIMATION_GLB_GPU', path: `/skins/${skinId}`, message },
    ]);
  };
  const rendered = imported.renderMeshes.get(skinId);
  if (!rendered) return fail('Missing imported render mesh.');
  const { geometry, sourceVertexIds } = rendered;
  if (
    !geometry.normals ||
    geometry.positions.length !== sourceVertexIds.length * 3 ||
    geometry.normals.length !== geometry.positions.length ||
    !geometry.indices.length ||
    geometry.indices.length % 3 ||
    geometry.indices.length > 300000
  )
    return fail('Invalid render vertex identity/attribute counts.');
  const generated =
    !geometry.tangents && rendered.material.normalTexture
      ? prepareModelTangents({
          positions: geometry.positions,
          normals: geometry.normals,
          uvs: geometry.uvs ?? [],
          indices: geometry.indices,
        })
      : null;
  const conversions = generated ? ['GENERATED_MIKKTSPACE_TANGENTS'] : [];
  if (!geometry.tangents && !generated)
    conversions.push('DERIVED_UNTEXTURED_ORTHOGONAL_TANGENT');
  const vertices: AnimationRenderVertex[] = geometry.indices.map(
    (index, corner) => {
      if (
        !Number.isSafeInteger(index) ||
        index < 0 ||
        index >= sourceVertexIds.length
      )
        return fail('Invalid render triangle reference.');
      const vertexId = sourceVertexIds[index];
      const position = geometry.positions.slice(index * 3, index * 3 + 3),
        normal = geometry.normals!.slice(index * 3, index * 3 + 3);
      const expected = imported.positions.get(skinId)?.get(vertexId);
      if (!expected || position.some((value, axis) => value !== expected[axis]))
        return fail('Render vertex position differs from its semantic source.');
      let tangent =
        geometry.tangents?.slice(index * 4, index * 4 + 4) ??
        (generated
          ? Array.from(generated.tangents.slice(corner * 4, corner * 4 + 4))
          : null);
      if (!tangent) {
        const axis = Math.abs(normal[0]) < 0.8 ? [1, 0, 0] : [0, 1, 0];
        const dot = axis.reduce((sum, value, i) => sum + value * normal[i], 0);
        const vector = axis.map((value, i) => value - dot * normal[i]),
          length = Math.hypot(...vector);
        tangent = [...vector.map((value) => value / length), 1];
      }
      return {
        vertexId,
        position,
        normal,
        tangent,
        outlineNormal: [...normal],
        uv: geometry.uvs?.slice(index * 2, index * 2 + 2) ?? [0, 0],
      };
    },
  );
  return {
    packet: animationGpuPacket(imported.source, skinId, vertices, poses),
    renderVertexIds: vertices.map((vertex) => vertex.vertexId),
    conversions,
  };
}

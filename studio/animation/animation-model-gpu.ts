import { buildModelGeometry } from '../model/model-geometry.ts';
import { linkAnimationMesh } from './animation-mesh-link.ts';
import { animationGpuPacket } from './animation-gpu-packet.ts';
import { prepareModelTangents } from '../model/model-tangent-frame.ts';
import { AnimationSourceError, type AnimationSource, type AnimationPose } from '../contracts/animation-source.ts';

/** Build runtime vertices from the current editable model, never a stale import snapshot. */
export function animationModelGpu(
  source: AnimationSource,
  skinId: string,
  modelSource: string,
  poses?: ReadonlyMap<string, AnimationPose>,
  materialSources?: ReadonlyMap<string, string>,
) {
  const fail = (message: string): never => {
    throw new AnimationSourceError([
      { code: 'ANIMATION_MODEL_GPU', path: `/skins/${skinId}`, message },
    ]);
  };
  const skin = source.skins.find((skin) => skin.id === skinId);
  if (!skin) return fail('Unknown skin.');
  linkAnimationMesh(source, skinId, {
    id: skin.meshResourceId,
    source: modelSource,
  });
  const geometry = buildModelGeometry(modelSource, {
    includeSourceVertexIds: true,
    materialSources,
  });
  const mesh = geometry.meshes.find((mesh) => mesh.partId === skin.meshPartId);
  if (
    !mesh?.sourceVertexIds ||
    mesh.sourceVertexIds.length * 3 !== mesh.positions.length
  )
    return fail(
      'Missing authoring vertex correspondence; subdivided surfaces require weight interpolation.',
    );
  const material = geometry.materials.find(
    (material) => material.id === mesh.materialId,
  );
  const generated =
    !mesh.tangents && material?.normalTexture
      ? prepareModelTangents(mesh)
      : null;
  const vertices = mesh.indices.map((index, corner) => {
    const normal = mesh.normals.slice(index * 3, index * 3 + 3);
    let tangent =
      mesh.tangents?.slice(index * 4, index * 4 + 4) ??
      (generated
        ? Array.from(generated.tangents.slice(corner * 4, corner * 4 + 4))
        : null);
    if (!tangent) {
      const axis = Math.abs(normal[0]) < 0.8 ? [1, 0, 0] : [0, 1, 0];
      const dot = axis.reduce((sum, value, i) => sum + value * normal[i], 0);
      const orthogonal = axis.map((value, i) => value - dot * normal[i]);
      const length = Math.hypot(...orthogonal);
      tangent = [...orthogonal.map((value) => value / length), 1];
    }
    return {
      vertexId: mesh.sourceVertexIds![index],
      position: mesh.positions.slice(index * 3, index * 3 + 3),
      normal,
      tangent,
      outlineNormal: [...normal],
      uv: mesh.uvs.slice(index * 2, index * 2 + 2),
    };
  });
  return {
    packet: animationGpuPacket(source, skinId, vertices, poses),
    renderVertexIds: vertices.map((vertex) => vertex.vertexId),
    positions: vertices.map((vertex) => vertex.position),
    material,
  };
}

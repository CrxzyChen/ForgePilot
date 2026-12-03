import type { ModelMesh } from '../contracts/model-geometry.ts';

import { outlineVertices } from '../model/outline-vertices.ts';
import { tangentBuffer } from '../model/model-tangent-buffer.ts';
import { animationGpuPacket } from './animation-gpu-packet.ts';
import {
  AnimationSourceError,
  type AnimationSource,
  type AnimationPose,
} from '../contracts/animation-source.ts';

/** Use the verified published draw geometry, including its actual corner order and outline frame. */
export function animationPreviewGpu(
  source: AnimationSource,
  skinId: string,
  resourceId: string,
  mesh: ModelMesh,
  poses?: ReadonlyMap<string, AnimationPose>,
) {
  const fail = (message: string): never => {
    throw new AnimationSourceError([
      { code: 'ANIMATION_PREVIEW_GPU', path: '/mesh', message },
    ]);
  };
  const skin = source.skins.find((entry) => entry.id === skinId);
  if (
    !skin ||
    skin.meshResourceId !== resourceId ||
    skin.meshPartId !== mesh.sourcePartId
  )
    return fail('Published mesh identity does not match the selected skin.');
  const vertices = animationPreviewVertices(mesh);
  return {
    packet: animationGpuPacket(source, skinId, vertices, poses),
    renderVertexIds: vertices.map((v) => v.vertexId),
    positions: vertices.map((v) => v.position),
  };
}

export function animationPreviewVertices(mesh: ModelMesh) {
  const fail = (message: string): never => {
    throw Error(`ANIMATION_PREVIEW_GPU: ${message}`);
  };
  if (
    !mesh.sourceVertexIds ||
    mesh.sourceVertexIds.length * 3 !== mesh.positions.length ||
    !mesh.indices.length ||
    mesh.indices.length > 1_000_000 ||
    mesh.indices.some(
      (index) =>
        !Number.isSafeInteger(index) ||
        index < 0 ||
        index >= mesh.sourceVertexIds!.length,
    )
  )
    return fail('Missing or invalid semantic render-vertex mapping.');
  const draw = outlineVertices(mesh);
  const tangents = mesh.tangents ? tangentBuffer(mesh) : null;
  const vertices = mesh.indices.map((index, corner) => {
    const offset = corner * 11;
    const normal = Array.from(draw.slice(offset + 3, offset + 6));
    let tangent = tangents
      ? Array.from(tangents.slice(corner * 4, corner * 4 + 4))
      : null;
    if (!tangent) {
      const axis = Math.abs(normal[0]) < 0.8 ? [1, 0, 0] : [0, 1, 0];
      const dot = axis.reduce((sum, value, i) => sum + value * normal[i], 0);
      const orthogonal = axis.map((value, i) => value - dot * normal[i]);
      const length = Math.hypot(...orthogonal);
      tangent = [...orthogonal.map((value) => value / length), 1];
    }
    return {
      vertexId: mesh.sourceVertexIds![index],
      position: Array.from(draw.slice(offset, offset + 3)),
      normal,
      tangent,
      outlineNormal: Array.from(draw.slice(offset + 8, offset + 11)),
      uv: Array.from(draw.slice(offset + 6, offset + 8)),
    };
  });
  return vertices;
}

/** Corner carrier shared with morph evaluation; unused joint/weight lanes stay zero. */
export function animationNodePreviewGpu(
  source: AnimationSource,
  bindingId: string,
  resourceId: string,
  mesh: ModelMesh,
) {
  const binding = source.meshes?.find((m) => m.id === bindingId);
  if (
    !binding ||
    binding.meshResourceId !== resourceId ||
    binding.meshPartId !== mesh.sourcePartId
  )
    throw Error('ANIMATION_NODE_MESH_REFERENCE');
  const vertices = animationPreviewVertices(mesh),
    ids = new Set(binding.vertexIds);
  if (vertices.some((v) => !ids.has(v.vertexId)))
    throw Error('ANIMATION_NODE_VERTEX_REFERENCE');
  const vertexBytes = new Uint8Array(vertices.length * 128),
    view = new DataView(vertexBytes.buffer);
  vertices.forEach((v, i) => {
    for (const [offset, values] of [
      [0, [...v.position, 1]],
      [16, [...v.normal, 0]],
      [32, v.tangent],
      [48, [...v.outlineNormal, 0]],
    ] as const)
      values.forEach((x, j) => {
        if (!Number.isFinite(Math.fround(x)))
          throw Error('ANIMATION_NODE_NONFINITE');
        view.setFloat32(i * 128 + offset + j * 4, x, true);
      });
  });
  return {
    packet: { boneIds: [] as string[], vertexBytes },
    renderVertexIds: vertices.map((v) => v.vertexId),
  };
}

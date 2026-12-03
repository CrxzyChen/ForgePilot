import type { ModelMesh } from '../../contracts/model-geometry.ts';
import type { AssetCandidatePreviewAnimation } from '../../contracts/asset-candidate-preview.ts';

/** Reuse the worker-admitted corner frame; do not rebuild welds/tangents in the window. */
export function animationPreviewAttributes(
  mesh: ModelMesh,
  part: AssetCandidatePreviewAnimation['parts'][number],
  normalMapped: boolean,
) {
  if (
    mesh.partId !== part.partId ||
    mesh.sourcePartId !== part.sourcePartId ||
    mesh.indices.length !== part.vertexCount ||
    part.vertexBytes.byteLength !== part.vertexCount * 128
  )
    throw Error('ANIMATION_PREVIEW_GEOMETRY_MISMATCH');
  const source = new DataView(
    part.vertexBytes.buffer,
    part.vertexBytes.byteOffset,
    part.vertexBytes.byteLength,
  );
  const frame = new Float32Array(16);
  const vertices = new Float32Array(part.vertexCount * 11);
  const tangents = normalMapped ? new Float32Array(part.vertexCount * 4) : null;
  for (let index = 0; index < part.vertexCount; index++) {
    const input = index * 128,
      output = index * 11,
      uv = mesh.indices[index] * 2;
    // Frame data was validated while constructing the immutable GPU packet.
    // Recheck values at this renderer admission boundary before any upload.
    for (let component = 0; component < 16; component++) {
      frame[component] = source.getFloat32(input + component * 4, true);
      if (!Number.isFinite(frame[component]))
        throw Error('ANIMATION_PREVIEW_FRAME_INVALID');
    }
    if (!Number.isFinite(mesh.uvs[uv]) || !Number.isFinite(mesh.uvs[uv + 1]))
      throw Error('ANIMATION_PREVIEW_UV_INVALID');
    for (let axis = 0; axis < 3; axis++) {
      vertices[output + axis] = frame[axis];
      vertices[output + 3 + axis] = frame[4 + axis];
      vertices[output + 8 + axis] = frame[12 + axis];
    }
    vertices[output + 6] = mesh.uvs[uv];
    vertices[output + 7] = mesh.uvs[uv + 1];
    if (tangents)
      for (let axis = 0; axis < 4; axis++)
        tangents[index * 4 + axis] = frame[8 + axis];
  }
  return { vertices, tangents };
}

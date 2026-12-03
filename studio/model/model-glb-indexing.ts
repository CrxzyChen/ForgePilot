import type { ModelMesh } from '../contracts/model-geometry.ts';

import { ModelDocumentError } from '../contracts/model-error.ts';

/** Deduplicate only complete published corners, within one material primitive.
 * Semantic identity and float32 bits (including -0) keep seams and animation maps.
 * Input geometry remains authoritative and unchanged; this is export-owned data.
 */
export function indexModelGlbMesh(mesh: ModelMesh): ModelMesh {
  const positions: number[] = [],
    normals: number[] = [],
    uvs: number[] = [];
  const tangents = mesh.tangents ? ([] as number[]) : undefined;
  const sourceVertexIds = mesh.sourceVertexIds ? ([] as string[]) : undefined;
  const slots = new Map<string, number>(),
    remap: number[] = [];
  const fields = [
    [mesh.positions, positions, 3],
    [mesh.normals, normals, 3],
    [mesh.uvs, uvs, 2],
    ...(mesh.tangents ? [[mesh.tangents, tangents!, 4] as const] : []),
  ] as const;
  const keyBytes = Buffer.alloc(mesh.tangents ? 48 : 32);
  for (let vertex = 0; vertex < mesh.positions.length / 3; vertex++) {
    let offset = 0;
    for (const [input, , width] of fields)
      for (let axis = 0; axis < width; axis++) {
        const value = Math.fround(input[vertex * width + axis]);
        if (!Number.isFinite(value))
          throw new ModelDocumentError(
            'MODEL_EXPORT_FLOAT_RANGE',
            '/geometry',
            'Geometry cannot be represented as finite float32.',
          );
        keyBytes.writeFloatLE(value, offset);
        offset += 4;
      }
    const semantic = mesh.sourceVertexIds?.[vertex];
    const key = `${semantic === undefined ? 'none' : `id:${semantic.length}:${semantic}`}/${keyBytes.toString('hex')}`;
    let slot = slots.get(key);
    if (slot === undefined) {
      slot = positions.length / 3;
      slots.set(key, slot);
      for (const [input, output, width] of fields)
        for (let axis = 0; axis < width; axis++)
          output.push(input[vertex * width + axis]);
      if (sourceVertexIds) sourceVertexIds.push(semantic!);
    }
    remap.push(slot);
  }
  return {
    ...mesh,
    positions,
    normals,
    uvs,
    tangents,
    sourceVertexIds,
    indices: mesh.indices.map((index) => remap[index]),
  };
}

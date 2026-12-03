import type { ModelGeometryResult } from '../contracts/model-geometry.ts';

import {
  prepareModelTangents,
  MODEL_TANGENT_ADAPTER,
} from './model-tangent-frame.ts';
import { tangentBuffer } from './model-tangent-buffer.ts';

/** Worker/build preparation only. Authored geometry and stable part IDs stay unchanged.
 * Expand disposable corners only for normal-mapped meshes lacking authored tangents.
 */
export function prepareNormalMappedGeometry(
  source: ModelGeometryResult,
  checkCancelled: () => void = () => {},
) {
  const geometry = structuredClone(source);
  const generated: string[] = [],
    preserved: string[] = [];
  for (const mesh of geometry.meshes) {
    checkCancelled();
    const material = geometry.materials.find(
      (material) => material.id === mesh.materialId,
    );
    if (!material?.normalTexture) continue;
    const scale = material.normalTexture.scale ?? 1;
    if (!Number.isFinite(scale) || scale < 0 || scale > 4)
      throw new Error('Normal scale must be finite and between 0 and 4.');
    if (mesh.tangents) {
      tangentBuffer(mesh);
      preserved.push(mesh.partId);
      continue;
    }
    const frame = prepareModelTangents(mesh, checkCancelled);
    if (mesh.sourceVertexIds)
      mesh.sourceVertexIds = mesh.indices.map(
        (index) => mesh.sourceVertexIds![index],
      );
    mesh.positions = [...frame.positions];
    mesh.normals = [...frame.normals];
    mesh.uvs = [...frame.uvs];
    mesh.tangents = [...frame.tangents];
    mesh.indices = Array.from(
      { length: frame.positions.length / 3 },
      (_, i) => i,
    );
    generated.push(mesh.partId);
  }
  checkCancelled();
  return { geometry, adapter: MODEL_TANGENT_ADAPTER, generated, preserved };
}

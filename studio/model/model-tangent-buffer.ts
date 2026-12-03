import type { ModelGeometryResult } from '../contracts/model-geometry.ts';

export function tangentBuffer(mesh: ModelGeometryResult['meshes'][number]) {
  const values = mesh.tangents;
  if (
    !values ||
    values.length !== (mesh.positions.length / 3) * 4 ||
    values.some((n) => !Number.isFinite(n))
  )
    throw new Error('法线贴图缺少有效的派生切线。');
  for (let i = 0; i < values.length; i += 4) {
    const j = (i / 4) * 3;
    if (
      ![1, -1].includes(values[i + 3]) ||
      Math.abs(Math.hypot(values[i], values[i + 1], values[i + 2]) - 1) >
        1e-4 ||
      Math.abs(
        values[i] * mesh.normals[j] +
          values[i + 1] * mesh.normals[j + 1] +
          values[i + 2] * mesh.normals[j + 2],
      ) > 1e-4
    )
      throw new Error('切线必须与法线垂直且具有单位长度。');
  }
  return Float32Array.from(
    mesh.indices.flatMap((index) => values.slice(index * 4, index * 4 + 4)),
  );
}

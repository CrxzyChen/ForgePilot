/** Disposable draw data. Surface normals remain authoritative and unchanged. */
export function outlineVertices(mesh: {
  positions: number[];
  normals: number[];
  uvs: number[];
  indices: number[];
}): Float32Array {
  const positions = Float32Array.from(mesh.positions);
  const min = [Infinity, Infinity, Infinity],
    max = [-Infinity, -Infinity, -Infinity];
  for (const index of mesh.indices)
    for (let axis = 0; axis < 3; axis++) {
      min[axis] = Math.min(min[axis], positions[index * 3 + axis]);
      max[axis] = Math.max(max[axis], positions[index * 3 + axis]);
    }
  const scale = Math.max(
    Math.max(...max.map((n, i) => Math.fround(n - min[i]))) * 1e-6,
    1e-12,
  );
  const key = (index: number) =>
    Array.from(
      positions.slice(index * 3, index * 3 + 3),
      (n) => Math.sign(n) * Math.floor(Math.abs(n / scale) + 0.5),
    ).join(',');
  const sums = new Map<string, number[]>();
  for (const index of mesh.indices) {
    const k = key(index),
      sum = sums.get(k) ?? [0, 0, 0];
    for (let axis = 0; axis < 3; axis++)
      sum[axis] = Math.fround(
        sum[axis] + Math.fround(mesh.normals[index * 3 + axis]),
      );
    sums.set(k, sum);
  }
  const result = new Float32Array(mesh.indices.length * 11);
  mesh.indices.forEach((index, vertex) => {
    const normal = mesh.normals.slice(index * 3, index * 3 + 3),
      sum = sums.get(key(index))!;
    const length = Math.hypot(...sum),
      expansion = length > 1e-20 ? sum.map((n) => n / length) : normal;
    result.set(positions.slice(index * 3, index * 3 + 3), vertex * 11);
    result.set(normal, vertex * 11 + 3);
    result.set(mesh.uvs.slice(index * 2, index * 2 + 2), vertex * 11 + 6);
    result.set(expansion, vertex * 11 + 8);
  });
  return result;
}

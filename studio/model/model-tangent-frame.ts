import { generateTangents } from 'mikktspace';
import { ModelDocumentError } from '../contracts/model-error.ts';

export const MODEL_TANGENT_ADAPTER = 'mikktspace-1.1.1-gltf/2';
type TangentInput = {
  positions: readonly number[];
  normals: readonly number[];
  uvs: readonly number[];
  indices: readonly number[];
};
/** Shared normal-map preparation. Produces disposable unindexed corners, never source IDs.
 * Used by build/preview workers; never execute synchronous preparation on the UI thread.
 */
export function prepareModelTangents(
  input: TangentInput,
  checkCancelled: () => void = () => {},
) {
  const fail = (path: string, message: string): never => {
    throw new ModelDocumentError('MODEL_TANGENT_INVALID', path, message);
  };
  const { positions, normals, uvs, indices } = input;
  if (
    !positions.length ||
    positions.length % 3 ||
    positions.length > 900000 ||
    normals.length !== positions.length ||
    uvs.length !== (positions.length / 3) * 2 ||
    !indices.length ||
    indices.length % 3 ||
    indices.length > 300000
  )
    fail(
      '/geometry',
      'Expected bounded matching POSITION/NORMAL/UV0 triangle attributes.',
    );
  for (const [name, values] of [
    ['positions', positions],
    ['normals', normals],
    ['uvs', uvs],
  ] as const)
    if (values.some((v) => !Number.isFinite(v) || Math.abs(v) > 1000000))
      fail(`/${name}`, 'Expected finite bounded values.');
  if (
    indices.some(
      (i) => !Number.isInteger(i) || i < 0 || i >= positions.length / 3,
    )
  )
    fail('/indices', 'Invalid triangle reference.');
  for (let i = 0; i < normals.length; i += 3)
    if (
      Math.abs(Math.hypot(normals[i], normals[i + 1], normals[i + 2]) - 1) >
      1e-4
    )
      fail('/normals', 'Expected unit normals.');
  checkCancelled();
  const p = new Float32Array(indices.length * 3),
    n = new Float32Array(indices.length * 3),
    uv = new Float32Array(indices.length * 2);
  indices.forEach((index, corner) => {
    for (let axis = 0; axis < 3; axis++) {
      p[corner * 3 + axis] = positions[index * 3 + axis];
      n[corner * 3 + axis] = normals[index * 3 + axis];
    }
    uv[corner * 2] = uvs[index * 2];
    uv[corner * 2 + 1] = uvs[index * 2 + 1];
  });
  // Reject unusable UV charts after f32 conversion, rather than claim a useful fallback basis.
  for (let corner = 0; corner < indices.length; corner += 3) {
    if (corner % 3072 === 0) checkCancelled();
    const i = corner * 2,
      du1 = uv[i + 2] - uv[i],
      dv1 = uv[i + 3] - uv[i + 1],
      du2 = uv[i + 4] - uv[i],
      dv2 = uv[i + 5] - uv[i + 1];
    const determinant = du1 * dv2 - du2 * dv1;
    if (determinant === 0)
      fail(
        '/uvs',
        'Degenerate UV triangle cannot define a normal-map tangent frame.',
      );
    const j = corner * 3,
      a = [p[j + 3] - p[j], p[j + 4] - p[j + 1], p[j + 5] - p[j + 2]],
      b = [p[j + 6] - p[j], p[j + 7] - p[j + 1], p[j + 8] - p[j + 2]];
    if (
      Math.hypot(
        a[1] * b[2] - a[2] * b[1],
        a[2] * b[0] - a[0] * b[2],
        a[0] * b[1] - a[1] * b[0],
      ) === 0
    )
      fail('/positions', 'Degenerate triangle cannot define a tangent frame.');
  }
  const tangents = generateTangents(p, n, uv);
  let recoveredCorners = 0;
  checkCancelled();
  if (tangents.length !== indices.length * 4)
    fail('/tangents', 'Tangent generator returned an invalid count.');
  for (let corner = 0; corner < indices.length; corner++) {
    const t = corner * 4,
      j = corner * 3;
    // MikkTSpace can return a zero tangent for a nondegenerate triangle with
    // strongly varying vertex normals. Recover only that corner from its UV
    // derivatives in double precision; never invent an arbitrary axis.
    if (tangents[t] === 0 && tangents[t + 1] === 0 && tangents[t + 2] === 0) {
      const triangle = Math.floor(corner / 3) * 3,
        pi = triangle * 3,
        ui = triangle * 2,
        du1 = uv[ui + 2] - uv[ui],
        dv1 = uv[ui + 3] - uv[ui + 1],
        du2 = uv[ui + 4] - uv[ui],
        dv2 = uv[ui + 5] - uv[ui + 1],
        determinant = du1 * dv2 - du2 * dv1,
        normalLength = Math.hypot(n[j], n[j + 1], n[j + 2]),
        normal = [n[j], n[j + 1], n[j + 2]].map((v) => v / normalLength),
        edge1 = [0, 1, 2].map((axis) => p[pi + 3 + axis] - p[pi + axis]),
        edge2 = [0, 1, 2].map((axis) => p[pi + 6 + axis] - p[pi + axis]),
        derivative = edge1.map(
          (v, axis) => (v * dv2 - edge2[axis] * dv1) / determinant,
        ),
        bitangent = edge1.map(
          (v, axis) => (edge2[axis] * du1 - v * du2) / determinant,
        ),
        projection = derivative.reduce(
          (sum, v, axis) => sum + v * normal[axis],
          0,
        ),
        projected = derivative.map((v, axis) => v - projection * normal[axis]),
        length = Math.hypot(...projected);
      if (
        !Number.isFinite(length) ||
        length <= Math.hypot(...derivative) * 1e-8
      )
        fail(
          '/tangents',
          'UV derivative cannot define a tangent at this normal.',
        );
      const direction = projected.map((v) => v / length),
        cross = [
          normal[1] * direction[2] - normal[2] * direction[1],
          normal[2] * direction[0] - normal[0] * direction[2],
          normal[0] * direction[1] - normal[1] * direction[0],
        ],
        orientation = cross.reduce(
          (sum, v, axis) => sum + v * bitangent[axis],
          0,
        );
      if (
        !Number.isFinite(orientation) ||
        Math.abs(orientation) <= Math.hypot(...bitangent) * 1e-8
      )
        fail('/tangents', 'UV derivatives cannot define tangent handedness.');
      tangents.set([...direction, orientation > 0 ? 1 : -1], t);
      recoveredCorners++;
    }
    // Conversion required by the pinned mikktspace-wasm package for glTF normal-map convention.
    tangents[t + 3] *= -1;
    if (
      ![1, -1].includes(tangents[t + 3]) ||
      !Number.isFinite(
        Math.hypot(tangents[t], tangents[t + 1], tangents[t + 2]),
      ) ||
      Math.abs(Math.hypot(tangents[t], tangents[t + 1], tangents[t + 2]) - 1) >
        1e-4 ||
      Math.abs(
        tangents[t] * n[j] +
          tangents[t + 1] * n[j + 1] +
          tangents[t + 2] * n[j + 2],
      ) > 1e-4
    )
      fail('/tangents', 'Invalid generated tangent frame.');
  }
  return {
    adapter: MODEL_TANGENT_ADAPTER,
    positions: p,
    normals: n,
    uvs: uv,
    tangents,
    recoveredCorners,
  };
}

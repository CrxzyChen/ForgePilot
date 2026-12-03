import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { prepareModelTangents } from '../studio/model/model-tangent-frame.ts';
const mesh = {
  positions: [0, 0, 0, 1, 0, 0, 0, 1, 0],
  normals: [0, 0, 1, 0, 0, 1, 0, 0, 1],
  uvs: [0, 0, 1, 0, 0, 1],
  indices: [0, 1, 2],
};
const original = structuredClone(mesh),
  basis = prepareModelTangents(mesh);
assert.deepEqual(mesh, original);
assert.deepEqual(
  basis.tangents,
  new Float32Array([1, 0, 0, -1, 1, 0, 0, -1, 1, 0, 0, -1]),
);
assert.deepEqual(prepareModelTangents(mesh), basis);
const mirrored = prepareModelTangents({ ...mesh, uvs: [0, 0, -1, 0, 0, 1] });
assert.deepEqual(
  mirrored.tangents,
  new Float32Array([-1, 0, 0, 1, -1, 0, 0, 1, -1, 0, 0, 1]),
);
// Rotated UV chart: generated tangent rotates, not just the sign.
const rotated = prepareModelTangents({ ...mesh, uvs: [0, 0, 0, 1, -1, 0] });
for (let i = 0; i < rotated.tangents.length; i += 4) {
  assert.equal(rotated.tangents[i], 0);
  assert.equal(rotated.tangents[i + 1], -1);
}
// Same source vertex can belong to incompatible UV orientations; keep distinct output corners.
const split = {
  positions: [...mesh.positions, ...mesh.positions],
  normals: [...mesh.normals, ...mesh.normals],
  uvs: [...mesh.uvs, 0, 0, -1, 0, 0, 1],
  indices: [0, 1, 2, 3, 4, 5],
};
const corners = prepareModelTangents(split);
// Real Tripo corner: MikkTSpace returns zero despite nondegenerate UV/geometry.
const varying = JSON.parse(
  readFileSync(
    new URL('./fixtures/tangent-varying-normals.json', import.meta.url),
    'utf8',
  ),
);
const before = structuredClone(varying);
const recovered = prepareModelTangents(varying);
assert.equal(recovered.recoveredCorners, 1);
assert.deepEqual(prepareModelTangents(varying), recovered);
assert.deepEqual(varying, before);
for (let corner = 0; corner < 3; corner++) {
  const tangent = recovered.tangents.slice(corner * 4, corner * 4 + 3);
  assert.ok(Math.abs(Math.hypot(...tangent) - 1) < 1e-4);
  assert.ok(
    Math.abs(
      tangent.reduce(
        (sum, v, i) => sum + v * varying.normals[corner * 3 + i],
        0,
      ),
    ) < 1e-4,
  );
}
assert.deepEqual(
  Array.from(recovered.tangents.slice(4, 8)).map(
    (v) => Math.round(v * 1000) / 1000,
  ),
  [-0.58, -0.795, -0.179, 1],
);
assert.equal(corners.tangents[3], -1);
assert.equal(corners.tangents[15], 1);
for (const invalid of [
  { ...mesh, uvs: [0, 0, 0, 0, 0, 0] },
  { ...mesh, positions: [0, 0, 0, 0, 0, 0, 0, 1, 0] },
  { ...mesh, indices: [0, 1, 3] },
  { ...mesh, normals: [0, 0, 0, 0, 0, 1, 0, 0, 1] },
  { ...mesh, uvs: [NaN, 0, 1, 0, 0, 1] },
  { ...mesh, indices: [] },
  { ...mesh, uvs: [0, 0, 1, 0] },
])
  assert.throws(() => prepareModelTangents(invalid));
assert.throws(
  () =>
    prepareModelTangents(mesh, () => {
      throw Error('cancelled');
    }),
  /cancelled/,
);
console.log(
  JSON.stringify({
    result: 'passed',
    adapter: basis.adapter,
    flatMirroredRotatedCharts: true,
    distinctCornerFrames: true,
    invalidRejected: true,
    sourceUnchanged: true,
    productionNormalMaps: false,
  }),
);

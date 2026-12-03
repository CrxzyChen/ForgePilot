import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { buildModelGeometry } from '../studio/model/model-geometry.ts';
import { prepareNormalMappedGeometry } from '../studio/model/model-normal-preparation.ts';
const source = buildModelGeometry(
  readFileSync('tests/fixtures/animation/deformation-strip.model.json', 'utf8'),
  { includeSourceVertexIds: true },
);
source.materials[0].normalTexture = {
  resourceId: 'image:test',
  scale: 1,
};
// The mathematical strip has no authored UV chart. Use its planar XY chart.
for (const mesh of source.meshes)
  mesh.uvs = mesh.positions.flatMap((_, i) =>
    i % 3 === 0 ? [mesh.positions[i], mesh.positions[i + 1]] : [],
  );
const expected = source.meshes.map((mesh) =>
  mesh.indices.map((i) => mesh.sourceVertexIds![i]),
);
const result = prepareNormalMappedGeometry(source);
result.geometry.meshes.forEach((mesh, i) =>
  assert.deepEqual(mesh.sourceVertexIds, expected[i]),
);
assert.equal(result.generated.length, 1);
console.log(
  'PASS normal-map tangent generation preserves semantic corner mapping',
);

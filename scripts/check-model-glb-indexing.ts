import type { ModelMesh } from '../studio/contracts/model-geometry.ts';
import assert from 'node:assert/strict';
import { indexModelGlbMesh } from '../studio/model/model-glb-indexing.ts';

const mesh: ModelMesh = {
  partId: 'part:surface',
  sourcePartId: 'part:source',
  materialId: 'material:surface',
  positions: [0, 0, 0, 1, 0, 0, 1, 1, 0, 0, 0, 0, 1, 1, 0, 0, 1, 0],
  normals: Array.from({ length: 6 }, () => [0, 0, 1]).flat(),
  uvs: [0, 0, 1, 0, 1, 1, 0, 0, 1, 1, 0, 1],
  tangents: Array.from({ length: 6 }, () => [1, 0, 0, 1]).flat(),
  sourceVertexIds: ['a', 'b', 'c', 'a', 'c', 'd'],
  indices: [0, 1, 2, 3, 4, 5],
  bounds: { min: [0, 0, 0], max: [1, 1, 0] },
};
function expanded(m: ModelMesh) {
  const out: Record<string, unknown> = {};
  for (const [name, width] of [
    ['positions', 3],
    ['normals', 3],
    ['uvs', 2],
    ['tangents', 4],
  ] as const) {
    const data = m[name];
    if (data) {
      const bytes = Buffer.alloc(m.indices.length * width * 4);
      m.indices.forEach((v, i) => {
        for (let a = 0; a < width; a++)
          bytes.writeFloatLE(data[v * width + a], (i * width + a) * 4);
      });
      out[name] = bytes;
    }
  }
  out.semantic =
    m.sourceVertexIds && m.indices.map((i) => m.sourceVertexIds![i]);
  return out;
}
let cases = 0;
function check(input: ModelMesh, vertices: number) {
  const before = structuredClone(input),
    result = indexModelGlbMesh(input);
  assert.deepEqual(input, before, 'Authoritative mesh must not be mutated.');
  assert.equal(result.positions.length / 3, vertices);
  assert.deepEqual(
    expanded(result),
    expanded(input),
    'Expanded triangle bytes and semantic map must match.',
  );
  assert.deepEqual(
    indexModelGlbMesh(result),
    result,
    'Export indexing is idempotent.',
  );
  assert.equal(result.materialId, input.materialId);
  assert.equal(result.sourcePartId, input.sourcePartId);
  cases++;
}
check(mesh, 4);
check({ ...mesh, sourceVertexIds: undefined, tangents: undefined }, 4);
for (const field of ['positions', 'normals', 'uvs', 'tangents'] as const) {
  const changed = structuredClone(mesh),
    width = field === 'uvs' ? 2 : field === 'tangents' ? 4 : 3;
  changed[field]![3 * width] = -0;
  check(changed, 5); // -0 remains a distinct float32 bit pattern.
}
for (const field of ['normals', 'uvs', 'tangents'] as const) {
  const changed = structuredClone(mesh),
    width = field === 'uvs' ? 2 : field === 'tangents' ? 4 : 3;
  changed[field]![3 * width] = 0.25;
  check(changed, 5);
}
check({ ...mesh, sourceVertexIds: ['a', 'b', 'c', 'different', 'c', 'd'] }, 5);
check({ ...mesh, indices: [5, 4, 3, 2, 1, 0] }, 4); // Winding/order unchanged.
const rounded = structuredClone(mesh);
rounded.positions[9] = Number.MIN_VALUE;
check(rounded, 4); // Identity is the exported float32 representation.
for (const value of [NaN, Infinity, -Infinity, Number.MAX_VALUE]) {
  const invalid = structuredClone(mesh);
  invalid.positions[0] = value;
  assert.throws(() => indexModelGlbMesh(invalid), /finite float32/);
  cases++;
}
console.log(
  JSON.stringify({
    status: 'PASS',
    cases,
    scope:
      'Indexed export byte parity, semantic and attribute seams, winding, finite-float rejection',
  }),
);

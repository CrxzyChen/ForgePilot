import { test } from 'node:test';
import assert from 'node:assert/strict';
import { inspectModelSurface } from './model-surface-inspection.ts';

const points = [
  [0, 0, 0],
  [1, 0, 0],
  [0, 1, 0],
  [0, 0, 1],
];
const faces = [
  [0, 2, 1],
  [0, 1, 3],
  [1, 2, 3],
  [2, 0, 3],
];
const surface = (triangles: number[][], nodeId = 'part:body') => ({
  nodeId,
  name: 'Shirt',
  geometry: {
    positions: triangles.flatMap((face) => face.flatMap((id) => points[id]!)),
    indices: triangles.flatMap((_, i) => [3 * i, 3 * i + 1, 3 * i + 2]),
  },
});

void test('hard normals, UV splits and separate materials on one closed node introduce no false boundary', () => {
  const [node] = inspectModelSurface([
    surface(faces.slice(0, 2)),
    surface(faces.slice(2)),
  ]).nodes;
  assert(node);
  assert.deepEqual(
    [
      node.boundaryEdges,
      node.nonManifoldEdges,
      node.inconsistentWindingEdges,
      node.degenerateTriangles,
    ],
    [0, 0, 0, 0],
  );
});

void test('a missing face has a located loop; an independent coincident object cannot mask the opening', () => {
  const [body, cap] = inspectModelSurface([
    surface(faces.slice(1)),
    surface(faces.slice(0, 1), 'part:detached'),
  ]).nodes;
  for (const node of [body, cap]) {
    assert(node);
    assert.equal(node.boundaryEdges, 3);
    assert.equal(node.boundaryRegions, 1);
    assert.deepEqual(node.largestBoundaries[0]!.bounds, {
      min: [0, 0, 0],
      max: [1, 1, 0],
    });
    assert.equal(node.largestBoundaries[0]!.closedLoop, true);
  }
});

void test('winding conflicts, nonmanifold edges and degenerate faces are distinct findings', () => {
  const node = inspectModelSurface([
    surface([[0, 1, 2], ...faces.slice(1), [3, 3, 1]]),
  ]).nodes[0]!;
  assert.equal(node.boundaryEdges, 0);
  assert.equal(node.inconsistentWindingEdges, 3);
  assert.equal(node.degenerateTriangles, 1);
  assert.equal(node.nonManifoldEdges, 0);
  const duplicated = inspectModelSurface([surface([...faces, faces[0]!])])
    .nodes[0]!;
  assert.equal(duplicated.nonManifoldEdges, 3);
});

void test('nearby independent positions remain open and reports bound location samples', () => {
  const parts = Array.from({ length: 10 }, (_, i) => {
    const part = surface([faces[0]!]);
    part.geometry.positions = part.geometry.positions.map((v, k) =>
      k % 3 === 2 ? v + i * 1e-6 : v,
    );
    return part;
  });
  const node = inspectModelSurface(parts).nodes[0]!;
  assert.equal(node.boundaryEdges, 30);
  assert.equal(node.boundaryRegions, 10);
  assert.equal(node.largestBoundaries.length, 3);
});

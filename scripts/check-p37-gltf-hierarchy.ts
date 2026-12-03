import assert from 'node:assert/strict';
import { readStaticGltfHierarchy } from '../studio/model/model-gltf-hierarchy.ts';
import { ModelDocumentError } from '../studio/contracts/model-error.ts';
const source = {
  scene: 0,
  scenes: [{ nodes: [0] }, { nodes: [2] }],
  meshes: [{}],
  nodes: [
    { name: 'Parent', translation: [2, 0, 0], scale: [2, 2, 2], children: [1] },
    { name: 'Same name', translation: [0, 3, 0], mesh: 0 },
    { name: 'Same name', translation: [8, 0, 0], mesh: 0 },
  ],
};
const graph = readStaticGltfHierarchy(source);
assert.equal(graph.nodes.length, 2);
assert.equal(graph.nodes[1].adapterParentIndex, 0);
assert.equal(graph.nodes[1].adapterMeshIndex, 0);
assert.deepEqual(graph.nodes[1].worldMatrix.slice(12, 15), [2, 6, 0]);
assert.equal(readStaticGltfHierarchy(source, 1).nodes[0].adapterNodeIndex, 2);
const matrix = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 4, 5, 6, 1];
assert.deepEqual(
  readStaticGltfHierarchy({ scenes: [{ nodes: [0] }], nodes: [{ matrix }] })
    .nodes[0].worldMatrix,
  matrix,
);
const rejected = (document: Record<string, unknown>) =>
  assert.throws(
    () => readStaticGltfHierarchy(document),
    (e: unknown) => e instanceof ModelDocumentError,
  );
for (const node of [
  { children: [0] },
  { children: [1, 1] },
  { mesh: 1 },
  { rotation: [0, 0, 0, 0] },
  { matrix, translation: [0, 0, 0] },
  { skin: 0 },
  { translation: [NaN, 0, 0] },
  { matrix: [...matrix.slice(0, 15), 0] },
])
  rejected({ ...source, nodes: [node, {}] });
rejected({ ...source, nodes: [{ children: [1] }, { children: [0] }, {}] });
rejected({ ...source, scenes: [{ nodes: [0, 1] }] });
rejected({ ...source, scene: 3 });
const shared = {
  scenes: [{ nodes: [0, 1] }],
  meshes: [{}],
  nodes: [{ mesh: 0 }, { mesh: 0, translation: [2, 0, 0] }],
};
assert.equal(readStaticGltfHierarchy(shared).nodes.length, 2);
const deep = Array.from({ length: 131 }, (_, i) =>
  i === 130 ? {} : { children: [i + 1] },
);
rejected({ scenes: [{ nodes: [0] }], nodes: deep });
const reversedDeep = Array.from({ length: 131 }, (_, i) =>
  i === 0 ? {} : { children: [i - 1] },
);
rejected({ scenes: [{ nodes: [] }], nodes: reversedDeep });
const shear = matrix.slice();
shear[4] = 0.5;
rejected({ scenes: [{ nodes: [0] }], nodes: [{ matrix: shear }] });
rejected({
  scenes: [{ nodes: [0] }],
  nodes: [
    { scale: [1e308, 1e308, 1e308], children: [1] },
    { scale: [1e308, 1e308, 1e308] },
  ],
});
const rotated = readStaticGltfHierarchy({
  scenes: [{ nodes: [0] }],
  nodes: [
    { rotation: [0, 0, Math.SQRT1_2, Math.SQRT1_2], children: [1] },
    { translation: [1, 0, 0] },
  ],
});
assert(Math.abs(rotated.nodes[1].worldMatrix[12]) < 1e-12);
assert(Math.abs(rotated.nodes[1].worldMatrix[13] - 1) < 1e-12);
console.log(
  'PASS glTF hierarchy TRS/matrix composition, scene selection, mesh instances, cycles, duplicate parents, invalid references and depth limits. Internal source indices are not authoring IDs.',
);

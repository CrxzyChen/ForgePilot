import assert from 'node:assert/strict';
import { createControlVertexDrag } from '../studio/electron/renderer/control-vertex-drag.ts';
import { modelPartTransforms } from '../studio/model/model-geometry.ts';
import { subdivideControlMesh } from '../studio/model/control-mesh-subdivision.ts';
import { smoothControlNormals } from '../studio/model/control-mesh-normals.ts';
import { Ajv2020 } from 'ajv/dist/2020.js';
import recipeSchema from '../schemas/model-recipe.schema.json' with { type: 'json' };
import controlSchema from '../schemas/control-mesh.schema.json' with { type: 'json' };
import { MODEL_OPERATION_SCHEMA } from '../studio/model/model-operation-schema.ts';
import { splitControlEdge, extrudeControlFace, mirrorControlVertices } from '../studio/model/control-mesh-operations.ts';
import { buildModelArtifact } from '../studio/model/model-build.ts';
import { parseModelRecipe } from '../studio/model/model-recipe.ts';
import { upgradeModelRecipeTo11 } from '../studio/model/model-recipe-migration.ts';
import { exportModelGlb } from '../studio/model/model-glb.ts';
import { buildControlMesh, controlMeshGeometry } from '../studio/model/control-mesh-build.ts';
import { readFileSync, mkdtempSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { ProjectManager } from '../studio/project/project-manager.ts';
import { StudioCommandRegistry } from '../studio/workspace/studio-command-registry.ts';
import { controlTopologyReport } from '../studio/model/control-topology-report.ts';
import { StudioChangeSetService } from '../studio/workspace/changesets/index.ts';
import { modelSourceHash } from '../studio/model/model-build.ts';
import { applyModelOperations } from '../studio/model/model-commands.ts';
import { parseControlMesh, serializeControlMesh, validateControlMesh, type ControlMesh } from '../studio/model/control-mesh.ts';
import { ModelDocumentError } from '../studio/contracts/model-error.ts';

const mesh: ControlMesh = {
  schemaVersion: '1.0.0',
  vertices: [
    { id: 'vertex:a', position: [0, 0, 0] },
    { id: 'vertex:b', position: [1, 0, 0] },
    { id: 'vertex:c', position: [1, 1, 0] },
    { id: 'vertex:d', position: [0, 1, 0] },
  ],
  edges: [
    { id: 'edge:ab', vertices: ['vertex:a', 'vertex:b'] },
    { id: 'edge:bc', vertices: ['vertex:b', 'vertex:c'] },
    { id: 'edge:ca', vertices: ['vertex:c', 'vertex:a'] },
    { id: 'edge:cd', vertices: ['vertex:c', 'vertex:d'] },
    { id: 'edge:da', vertices: ['vertex:d', 'vertex:a'] },
  ],
  faces: [
    {
      id: 'face:lower',
      vertices: ['vertex:a', 'vertex:b', 'vertex:c'],
      edges: ['edge:ab', 'edge:bc', 'edge:ca'],
    },
    {
      id: 'face:upper',
      vertices: ['vertex:a', 'vertex:c', 'vertex:d'],
      edges: ['edge:ca', 'edge:cd', 'edge:da'],
    },
  ],
};
const before = JSON.stringify(mesh);
assert.deepEqual(subdivideControlMesh(mesh, 0), mesh);
const sub = subdivideControlMesh(mesh, 1);
const cube: ControlMesh = {
  schemaVersion: '1.0.0',
  vertices: [
    [-1, -1, -1],
    [1, -1, -1],
    [1, 1, -1],
    [-1, 1, -1],
    [-1, -1, 1],
    [1, -1, 1],
    [1, 1, 1],
    [-1, 1, 1],
  ].map((position, i) => ({
    id: `vertex:c${i}`,
    position: position as [number, number, number],
  })),
  edges: [],
  faces: [],
};
const cubeEdges = new Map<string, string>();
[
  [0, 3, 2, 1],
  [4, 5, 6, 7],
  [0, 1, 5, 4],
  [3, 7, 6, 2],
  [0, 4, 7, 3],
  [1, 2, 6, 5],
].forEach((loop, i) => {
  const vertices = loop.map((v) => `vertex:c${v}`);
  const edges = vertices.map((a, j) => {
    const b = vertices[(j + 1) % 4],
      key = JSON.stringify([a, b].sort());
    let id = cubeEdges.get(key);
    if (!id) {
      id = `edge:c${cube.edges.length}`;
      cubeEdges.set(key, id);
      cube.edges.push({ id, vertices: [a, b] });
    }
    return id;
  });
  cube.faces.push({ id: `face:c${i}`, vertices, edges });
});
const roundedCube = subdivideControlMesh(cube, 1);
const sharpCube = subdivideControlMesh(
  cube,
  2,
  undefined,
  cube.edges.map((e) => e.id),
);
assert(
  sharpCube.vertices.every((v) => v.position.some((p) => Math.abs(p) === 1)),
  'Fully creased cube retains planar boundary',
);
assert(
  sharpCube.vertices.some((v) => v.position.every((p) => p === -1)),
  'Three-crease corner remains fixed',
);
assert.deepEqual(
  subdivideControlMesh(
    cube,
    2,
    undefined,
    [...cube.edges].reverse().map((e) => e.id),
  ),
  sharpCube,
);
for (const creases of [['edge:missing'], [cube.edges[0].id, cube.edges[0].id]])
  assert.throws(
    () => subdivideControlMesh(cube, 1, undefined, creases),
    ModelDocumentError,
  );
assert.equal(roundedCube.vertices.length, 26);
assert.equal(roundedCube.faces.length, 24);
assert(
  roundedCube.vertices
    .find((v) => v.id === 'vertex:sub-v0')!
    .position.every((v) => Math.abs(v + 5 / 9) < 1e-12),
);
assert.equal(buildControlMesh(subdivideControlMesh(cube, 3)).length, 768);
// Enough valid disconnected components to exceed topology limits before level 3.
const many: ControlMesh = {
  schemaVersion: '1.0.0',
  vertices: [],
  edges: [],
  faces: [],
};
for (let i = 0; i < 150; i++) {
  const suffix = (id: string) => `${id}-${i}`;
  many.vertices.push(
    ...cube.vertices.map((v) => ({
      id: suffix(v.id),
      position: [...v.position] as [number, number, number],
    })),
  );
  many.edges.push(
    ...cube.edges.map((e) => ({
      id: suffix(e.id),
      vertices: e.vertices.map(suffix) as [string, string],
    })),
  );
  many.faces.push(
    ...cube.faces.map((f) => ({
      id: suffix(f.id),
      vertices: f.vertices.map(suffix),
      edges: f.edges.map(suffix),
    })),
  );
}
assert.throws(
  () => subdivideControlMesh(many, 3),
  (e: unknown) =>
    e instanceof ModelDocumentError &&
    e.diagnostic.code === 'CONTROL_MESH_SUBDIVISION_BUDGET',
);
assert.equal(sub.vertices.length, 11);
assert.equal(sub.faces.length, 6);
assert.equal(buildControlMesh(sub).length, 12);
assert.deepEqual(
  sub.vertices.find((v) => v.id === 'vertex:sub-v0')!.position,
  [0.125, 0.125, 0],
);
const shuffled = structuredClone(mesh);
shuffled.vertices.reverse();
shuffled.edges.reverse();
shuffled.faces.reverse();
assert.deepEqual(
  subdivideControlMesh(shuffled, 2),
  subdivideControlMesh(mesh, 2),
);
assert.equal(JSON.stringify(mesh), before);
for (const level of [-1, 0.5, 4, Infinity])
  assert.throws(() => subdivideControlMesh(mesh, level), ModelDocumentError);
assert.throws(
  () =>
    subdivideControlMesh(mesh, 1, () => {
      throw new Error('cancelled');
    }),
  /cancelled/,
);
const mirrorInput = {
  axis: 'x' as const,
  plane: 0,
  pairs: [
    { sourceId: 'vertex:b', targetId: 'vertex:a' },
    { sourceId: 'vertex:c', targetId: 'vertex:d' },
  ],
};
const mirrored = mirrorControlVertices(mesh, mirrorInput);
assert.deepEqual(
  mirrored.vertices.map((v) => v.position),
  [
    [-1, 0, 0],
    [1, 0, 0],
    [1, 1, 0],
    [-1, 1, 0],
  ],
);
assert.equal(buildControlMesh(mirrored).length, 2);
assert.equal(JSON.stringify(mesh), before);
assert.deepEqual(
  mirrorControlVertices(mesh, {
    ...mirrorInput,
    pairs: [...mirrorInput.pairs].reverse(),
  }),
  mirrored,
);
for (const [index, axis] of (['x', 'y', 'z'] as const).entries()) {
  const input = {
    axis,
    plane: 0.25,
    pairs: [{ sourceId: 'vertex:b', targetId: 'vertex:a' }],
  };
  const result = mirrorControlVertices(mesh, input);
  assert.equal(
    result.vertices[0].position[index],
    0.5 - mesh.vertices[1].position[index],
  );
  const seam = mirrorControlVertices(mesh, {
    ...input,
    pairs: [{ sourceId: 'vertex:a', targetId: 'vertex:a' }],
  });
  assert.equal(seam.vertices[0].position[index], 0.25);
}
for (const bad of [
  { ...mirrorInput, plane: Infinity },
  { ...mirrorInput, plane: 1000001 },
  { ...mirrorInput, pairs: [] },
  {
    ...mirrorInput,
    pairs: [{ sourceId: 'vertex:b', targetId: 'vertex:missing' }],
  },
  { ...mirrorInput, pairs: [...mirrorInput.pairs, mirrorInput.pairs[0]] },
  {
    ...mirrorInput,
    pairs: [
      { sourceId: 'vertex:b', targetId: 'vertex:a' },
      { sourceId: 'vertex:a', targetId: 'vertex:c' },
    ],
  },
])
  assert.throws(() => mirrorControlVertices(mesh, bad), ModelDocumentError);
assert.throws(
  () => mirrorControlVertices(mesh, { ...mirrorInput, plane: -1000000 }),
  ModelDocumentError,
);
const extrudeInput = {
  faceId: 'face:lower',
  offset: [0, 0, 0.5] as [number, number, number],
  corners: mesh.faces[0].vertices.map((id) => ({
    sourceVertexId: id,
    vertexId: `${id}-top`,
    verticalEdgeId: `edge:rise-${id.split(':')[1]}`,
    topEdgeId: `edge:top-${id.split(':')[1]}`,
    sideFaceId: `face:side-${id.split(':')[1]}`,
  })),
};
const extrusion = extrudeControlFace(mesh, extrudeInput);
assert.equal(JSON.stringify(mesh), before);
assert.equal(extrusion.faces.length, 5);
assert.equal(buildControlMesh(extrusion).length, 8);
assert.deepEqual(
  extrusion.faces.find((face) => face.id === 'face:lower')?.vertices,
  ['vertex:a-top', 'vertex:b-top', 'vertex:c-top'],
);
assert.deepEqual(
  extrudeControlFace(mesh, {
    ...extrudeInput,
    corners: [...extrudeInput.corners].reverse(),
  }),
  extrusion,
  'corner storage ordering is not identity',
);
assert.throws(
  () => extrudeControlFace(mesh, { ...extrudeInput, offset: [0, 0, 0] }),
  ModelDocumentError,
);
assert.throws(
  () =>
    extrudeControlFace(mesh, {
      ...extrudeInput,
      corners: extrudeInput.corners.slice(1),
    }),
  ModelDocumentError,
);
assert.throws(
  () =>
    extrudeControlFace(mesh, {
      ...extrudeInput,
      corners: extrudeInput.corners.map((c) => ({
        ...c,
        vertexId: 'vertex:a',
      })),
    }),
  ModelDocumentError,
);
const splitInput = {
  edgeId: 'edge:ca',
  vertexId: 'vertex:center',
  firstEdgeId: 'edge:c-center',
  secondEdgeId: 'edge:center-a',
  fraction: 0.5,
};
const split = splitControlEdge(mesh, splitInput);
assert.equal(JSON.stringify(mesh), before, 'split must not mutate input');
assert.equal(split.mesh.vertices.length, 5);
assert.equal(split.mesh.edges.length, 6);
assert(
  split.mesh.faces.every((face) => face.vertices.includes('vertex:center')),
);
assert.deepEqual(split.replacements['edge:ca'], [
  'edge:c-center',
  'edge:center-a',
]);
assert.equal(buildControlMesh(split.mesh).length, 4);
assert.throws(
  () => splitControlEdge(mesh, { ...splitInput, vertexId: 'vertex:a' }),
  ModelDocumentError,
);
assert.throws(
  () => splitControlEdge(mesh, { ...splitInput, fraction: 0 }),
  ModelDocumentError,
);
assert.throws(
  () => splitControlEdge(mesh, { ...splitInput, edgeId: 'edge:missing' }),
  ModelDocumentError,
);
const legacy = JSON.stringify({
  schemaVersion: '1.0.0',
  generatorVersion: 'forgepilot-static-1',
  modelId: 'model:surface',
  name: 'surface',
  units: 'meters',
  coordinateSystem: 'right-handed-y-up',
  parameters: [],
  materials: [
    { id: 'material:clay', name: 'clay', baseColor: [0.6, 0.6, 0.6, 1] },
  ],
  parts: [
    {
      id: 'part:surface',
      name: 'surface',
      parentId: null,
      materialId: 'material:clay',
      geometry: { kind: 'plane', size: [1, 1] },
      transform: {
        translation: [0, 0, 0],
        rotation: [0, 0, 0, 1],
        scale: [1, 1, 1],
      },
    },
  ],
});
const upgraded = upgradeModelRecipeTo11(legacy);
assert.equal(parseModelRecipe(legacy).schemaVersion, '1.0.0');
assert.equal(upgradeModelRecipeTo11(upgraded), upgraded);
assert.deepEqual(
  buildModelArtifact(legacy).geometry.meshes,
  buildModelArtifact(upgraded).geometry.meshes,
);
const integrated = parseModelRecipe(upgraded);
integrated.parts[0].geometry = { kind: 'controlMesh', mesh };
const integratedSource = JSON.stringify(integrated);
const creaseOperation = {
  kind: 'mesh.edges.crease',
  partId: 'part:surface',
  edgeIds: ['edge:ca'],
  enabled: true,
};
const markedSource = applyModelOperations(integratedSource, [creaseOperation]);
assert.equal(
  applyModelOperations(markedSource, [creaseOperation]),
  markedSource,
  'marking is idempotent',
);
const unmarkedRecipe = parseModelRecipe(
  applyModelOperations(markedSource, [{ ...creaseOperation, enabled: false }]),
);
assert(unmarkedRecipe.parts[0].geometry.kind === 'controlMesh');
assert.deepEqual(unmarkedRecipe.parts[0].geometry.creaseEdges, []);
for (const bad of [
  { ...creaseOperation, edgeIds: [] },
  { ...creaseOperation, edgeIds: ['edge:ca', 'edge:ca'] },
  { ...creaseOperation, edgeIds: ['edge:missing'] },
  { ...creaseOperation, enabled: 'true' },
])
  assert.throws(
    () => applyModelOperations(integratedSource, [bad]),
    ModelDocumentError,
  );
const creasedRecipe = structuredClone(integrated);
if (creasedRecipe.parts[0].geometry.kind !== 'controlMesh')
  throw new Error('fixture');
creasedRecipe.parts[0].geometry.creaseEdges = ['edge:ca'];
const creasedSource = JSON.stringify(creasedRecipe);
const sharpRecipe = structuredClone(integrated);
if (sharpRecipe.parts[0].geometry.kind !== 'controlMesh')
  throw new Error('fixture');
sharpRecipe.parts[0].geometry.mesh = cube;
sharpRecipe.parts[0].geometry.shading = 'smooth';
sharpRecipe.parts[0].geometry.creaseEdges = cube.edges.map((edge) => edge.id);
for (const level of [0, 1, 2]) {
  sharpRecipe.parts[0].geometry.subdivision = level;
  const artifact = buildModelArtifact(JSON.stringify(sharpRecipe));
  const normals = artifact.geometry.meshes[0].normals;
  for (let i = 0; i < normals.length; i += 3) {
    const n = normals.slice(i, i + 3);
    assert.equal(
      n.filter((v) => Math.abs(v) > 1e-10).length,
      1,
      'fully creased cube normals must remain face-aligned',
    );
    assert(Math.abs(Math.hypot(...n) - 1) < 1e-12);
  }
}
const hardSource = JSON.stringify(sharpRecipe);
sharpRecipe.parts[0].geometry.creaseEdges = [];
assert.notDeepEqual(
  buildModelArtifact(hardSource).geometry.meshes[0].normals,
  buildModelArtifact(JSON.stringify(sharpRecipe)).geometry.meshes[0].normals,
);
const splitCrease = parseModelRecipe(
  applyModelOperations(creasedSource, [
    { kind: 'mesh.edge.split', partId: 'part:surface', ...splitInput },
  ]),
);
assert(splitCrease.parts[0].geometry.kind === 'controlMesh');
assert.deepEqual(splitCrease.parts[0].geometry.creaseEdges, [
  splitInput.firstEdgeId,
  splitInput.secondEdgeId,
]);
const curved = structuredClone(integrated);
if (curved.parts[0].geometry.kind !== 'controlMesh') throw new Error('fixture');
curved.parts[0].geometry.mesh.vertices[2].position[2] = 0.5;
const flatGeometry = buildModelArtifact(JSON.stringify(curved)).geometry
  .meshes[0];
curved.parts[0].geometry.shading = 'smooth';
const smoothSource = JSON.stringify(curved);
const splitNormalsRecipe = structuredClone(curved);
if (splitNormalsRecipe.parts[0].geometry.kind !== 'controlMesh')
  throw new Error('fixture');
splitNormalsRecipe.parts[0].geometry.creaseEdges = ['edge:ca'];
const splitNormalsGeometry = buildModelArtifact(
  JSON.stringify(splitNormalsRecipe),
).geometry.meshes[0];
assert.deepEqual(splitNormalsGeometry.positions, flatGeometry.positions);
splitNormalsGeometry.normals.forEach((n, i) =>
  assert(
    Math.abs(n - flatGeometry.normals[i]) < 1e-12,
    'marked interior edge separates incident normals',
  ),
);
const subdividedRecipe = structuredClone(curved);
if (subdividedRecipe.parts[0].geometry.kind !== 'controlMesh')
  throw new Error('fixture');
subdividedRecipe.parts[0].geometry.subdivision = 2;
const subdivisionSource = JSON.stringify(subdividedRecipe);
assert.equal(buildModelArtifact(subdivisionSource).triangleCount, 48);
assert.deepEqual(
  parseModelRecipe(subdivisionSource).parts[0].geometry,
  subdividedRecipe.parts[0].geometry,
);
assert(
  exportModelGlb(subdivisionSource).bytes.length >
    exportModelGlb(smoothSource).bytes.length,
);
const smoothGeometry = buildModelArtifact(smoothSource).geometry.meshes[0];
assert.deepEqual(smoothGeometry.positions, flatGeometry.positions);
assert.notDeepEqual(smoothGeometry.normals, flatGeometry.normals);
for (let i = 0; i < smoothGeometry.normals.length; i += 3)
  assert(
    Math.abs(Math.hypot(...smoothGeometry.normals.slice(i, i + 3)) - 1) < 1e-12,
  );
const normalIds = buildControlMesh(curved.parts[0].geometry.mesh).flatMap(
  (t) => t.vertexIds,
);
const firstNormals = new Map<string, number[]>();
normalIds.forEach((id, i) => {
  const n = smoothGeometry.normals.slice(i * 3, i * 3 + 3);
  if (firstNormals.has(id)) assert.deepEqual(n, firstNormals.get(id));
  firstNormals.set(id, n);
});
curved.parts[0].transform.scale = [2, 1, 0.5];
const scaledSmooth = buildModelArtifact(JSON.stringify(curved)).geometry
  .meshes[0];
assert.deepEqual(
  scaledSmooth.normals,
  smoothControlNormals(scaledSmooth.positions, normalIds),
);
assert.throws(() => smoothControlNormals([0, 0, 0], []), ModelDocumentError);
assert.throws(
  () => smoothControlNormals([0, 0, 0, 0, 0, 0, 0, 0, 0], ['a', 'b', 'c']),
  ModelDocumentError,
);
assert.throws(
  () =>
    smoothControlNormals(smoothGeometry.positions, normalIds, () => {
      throw new Error('cancelled');
    }),
  /cancelled/,
);
assert(exportModelGlb(smoothSource).bytes.length > 0);
const upgrades = [
  { kind: 'model.upgrade', schemaVersion: '1.1.0' },
  {
    kind: 'part.update',
    partId: 'part:surface',
    patch: { geometry: { kind: 'controlMesh', mesh } },
  },
];
assert.deepEqual(
  parseModelRecipe(applyModelOperations(legacy, upgrades)),
  integrated,
);
const vertexEdit = [
  {
    kind: 'mesh.vertices.set',
    partId: 'part:surface',
    vertices: [{ id: 'vertex:c', position: [1.5, 1, 0] }],
  },
];
const splitOperation = {
  kind: 'mesh.edge.split',
  partId: 'part:surface',
  ...splitInput,
};
const splitRecipe = parseModelRecipe(
  applyModelOperations(integratedSource, [splitOperation]),
);
const topologyReport = controlTopologyReport(integrated, splitRecipe, [
  splitOperation,
]);
assert.deepEqual(topologyReport.parts.items[0].edges.replacements.items, [
  {
    oldId: splitInput.edgeId,
    newIds: [splitInput.firstEdgeId, splitInput.secondEdgeId].sort(),
  },
]);
assert.equal(topologyReport.parts.items[0].faces.removed.total, 0);
assert.equal(topologyReport.parts.items[0].vertices.created.total, 1);
assert.deepEqual(controlTopologyReport(integrated, integrated).parts.items, []);
const chainedSplit = {
  ...splitOperation,
  edgeId: splitInput.firstEdgeId,
  vertexId: 'vertex:second-split',
  firstEdgeId: 'edge:second-a',
  secondEdgeId: 'edge:second-b',
};
const chainOps = [splitOperation, chainedSplit];
const chainRecipe = parseModelRecipe(
  applyModelOperations(integratedSource, chainOps),
);
assert.deepEqual(
  controlTopologyReport(integrated, chainRecipe, chainOps).parts.items[0].edges
    .replacements.items,
  [
    {
      oldId: splitInput.edgeId,
      newIds: [
        splitInput.secondEdgeId,
        'edge:second-a',
        'edge:second-b',
      ].sort(),
    },
  ],
);
assert(
  controlTopologyReport(integrated, { ...integrated, parts: [] }).parts.items[0]
    .partRemoved,
);
const extrudeOperation = {
  kind: 'mesh.face.extrude',
  partId: 'part:surface',
  ...extrudeInput,
};
const mirrorOperation = {
  kind: 'mesh.vertices.mirror',
  partId: 'part:surface',
  ...mirrorInput,
};
const mirrorSource = applyModelOperations(integratedSource, [mirrorOperation]);
assert.equal(buildModelArtifact(mirrorSource).triangleCount, 2);
// Compile the real published documents, including local refs and version conditionals.
const ajv = new Ajv2020({ strict: false, allErrors: true });
const schemaRecipe = ajv.compile(recipeSchema);
assert(
  schemaRecipe(JSON.parse(subdivisionSource)),
  JSON.stringify(schemaRecipe.errors),
);
assert(
  schemaRecipe(JSON.parse(smoothSource)),
  JSON.stringify(schemaRecipe.errors),
);
const schemaControl = ajv.compile(controlSchema);
const schemaOperations = ajv.compile(MODEL_OPERATION_SCHEMA);
assert(
  schemaOperations([creaseOperation]),
  JSON.stringify(schemaOperations.errors),
);
assert(
  schemaOperations([mirrorOperation]),
  JSON.stringify(schemaOperations.errors),
);
assert.equal(schemaOperations([{ ...mirrorOperation, axis: 'screen' }]), false);
assert.throws(
  () =>
    applyModelOperations(integratedSource, [
      { ...mirrorOperation, axis: 'screen' },
    ]),
  ModelDocumentError,
);
for (const source of [JSON.parse(legacy), JSON.parse(upgraded), integrated]) {
  assert(schemaRecipe(source), JSON.stringify(schemaRecipe.errors));
}
assert(schemaControl(mesh), JSON.stringify(schemaControl.errors));
assert(
  schemaOperations([
    ...upgrades,
    ...vertexEdit,
    splitOperation,
    extrudeOperation,
  ]),
  JSON.stringify(schemaOperations.errors),
);
for (const bad of [
  {
    ...integrated,
    schemaVersion: '1.0.0',
    generatorVersion: 'forgepilot-static-1',
  },
  { ...integrated, generatorVersion: 'forgepilot-static-1' },
  { ...integrated, unexpected: true },
]) {
  assert.equal(schemaRecipe(bad), false);
  assert.throws(
    () => parseModelRecipe(JSON.stringify(bad)),
    ModelDocumentError,
  );
}
for (const offset of [
  [0, 0, 1000001],
  [0, 0, -1000001],
] as [number, number, number][]) {
  const source = structuredClone(mesh);
  // Keep resulting positions in range: rejection must concern the operation itself.
  source.vertices.forEach((v) => {
    v.position[2] = -Math.sign(offset[2]);
  });
  assert.equal(schemaOperations([{ ...extrudeOperation, offset }]), false);
  assert.throws(
    () => extrudeControlFace(source, { ...extrudeInput, offset }),
    (error: unknown) =>
      error instanceof ModelDocumentError &&
      error.diagnostic.code === 'MODEL_EXTRUDE_OFFSET',
  );
}
for (const bad of [
  { ...splitOperation, fraction: 0 },
  { ...splitOperation, fraction: 1 },
  { ...splitOperation, vertexId: 'renderer-index-3' },
  { ...extrudeOperation, corners: extrudeInput.corners.slice(1) },
  { ...vertexEdit[0], vertices: [{ id: 'vertex:c', position: [0, 0] }] },
]) {
  assert.equal(schemaOperations([bad]), false);
  assert.throws(
    () => applyModelOperations(integratedSource, [bad]),
    ModelDocumentError,
  );
}
assert.equal(
  buildModelArtifact(applyModelOperations(integratedSource, [extrudeOperation]))
    .triangleCount,
  8,
);
assert.equal(
  buildModelArtifact(applyModelOperations(integratedSource, [splitOperation]))
    .triangleCount,
  4,
);
const edited = parseModelRecipe(
  applyModelOperations(integratedSource, vertexEdit),
);
assert.equal(edited.parts[0].geometry.kind, 'controlMesh');
assert.equal(
  buildModelArtifact(JSON.stringify(edited)).geometry.bounds?.max[0],
  1.5,
);
assert.throws(
  () =>
    applyModelOperations(integratedSource, [
      {
        ...vertexEdit[0],
        vertices: [{ id: 'vertex:missing', position: [1, 2, 3] }],
      },
    ]),
  ModelDocumentError,
);
assert.throws(
  () =>
    applyModelOperations(integratedSource, [
      {
        ...vertexEdit[0],
        vertices: [...vertexEdit[0].vertices, ...vertexEdit[0].vertices],
      },
    ]),
  ModelDocumentError,
);
const scratch = mkdtempSync(join(tmpdir(), 'forgepilot-p42-transaction-'));
mkdirSync(join(scratch, 'projects'));
const manager = new ProjectManager({
  templateRoot: resolve('templates'),
  storageDirectory: join(scratch, 'settings'),
  engineVersion: '0.4.0-preview.1',
});
const project = manager.createProject({
  parentDirectory: join(scratch, 'projects'),
  directoryName: 'mesh',
  name: 'Control mesh transactions',
  preset: 'empty-3d',
  initializeGit: false,
});
const registry = new StudioCommandRegistry({
  projectRoot: project.root,
  kernelCliPath: resolve('target/debug/kernelctl.exe'),
});
try {
  const path = 'models/surface.model.json',
    absolute = join(project.root, path);
  registry.execute('model.create', {
    path,
    expectedSourceHash: null,
    recipe: JSON.parse(legacy),
  });
  const original = readFileSync(absolute, 'utf8');
  const input = {
    path,
    expectedSourceHash: modelSourceHash(original),
    operations: [...upgrades, splitOperation, ...vertexEdit],
  };
  registry.execute('model.preview', { command: 'model.edit', input });
  assert.equal(readFileSync(absolute, 'utf8'), original);
  registry.execute('model.edit', input);
  const human = readFileSync(absolute, 'utf8');
  const selectionQuery = registry.execute('model.query', {
    path,
    selection: { partId: 'part:surface', kind: 'vertex', id: 'vertex:a' },
  }).data as {
    sourceHash: string;
    source?: string;
    element: { id: string };
    incidentEdges: { ids: string[]; truncated: boolean };
  };
  assert.equal(selectionQuery.sourceHash, modelSourceHash(human));
  assert.equal(selectionQuery.element.id, 'vertex:a');
  assert.equal(
    selectionQuery.source,
    undefined,
    'Localized queries must not return the whole model',
  );
  assert(selectionQuery.incidentEdges.ids.length > 0);
  assert.equal(
    readFileSync(absolute, 'utf8'),
    human,
    'Selection query is read-only',
  );
  assert.throws(() =>
    registry.execute('model.query', {
      path,
      selection: { partId: 'part:surface', kind: 'edge', id: 'edge:missing' },
    }),
  );
  assert.throws(() =>
    registry.execute('model.query', {
      path,
      selection: { partId: 'part:surface', kind: 'renderer', id: 'vertex:a' },
    }),
  );
  registry.execute('history.undo');
  assert.equal(readFileSync(absolute, 'utf8'), original);
  const service = new StudioChangeSetService({
    projectRoot: project.root,
    kernelCliPath: resolve('target/debug/kernelctl.exe'),
    registry,
  });
  const change = await service.propose({
    summary: 'Upgrade and edit control vertex',
    operations: [{ command: 'model.edit', input }],
  });
  assert.equal(readFileSync(absolute, 'utf8'), original);
  assert.throws(() => service.apply(change.id));
  service.approve(change.id);
  service.apply(change.id);
  assert.equal(readFileSync(absolute, 'utf8'), human);
  assert.throws(() => registry.execute('model.edit', input));
  service.rollback(change.id);
  assert.equal(readFileSync(absolute, 'utf8'), original);
  const extrusionInput = {
    ...input,
    operations: [...upgrades, extrudeOperation],
  };
  registry.execute('model.preview', {
    command: 'model.edit',
    input: extrusionInput,
  });
  assert.equal(readFileSync(absolute, 'utf8'), original);
  registry.execute('model.edit', extrusionInput);
  const humanExtrusion = readFileSync(absolute, 'utf8');
  assert.equal(buildModelArtifact(humanExtrusion).triangleCount, 8);
  registry.execute('history.undo');
  const extrusionChange = await service.propose({
    summary: 'Extrude a control face',
    operations: [{ command: 'model.edit', input: extrusionInput }],
  });
  service.approve(extrusionChange.id);
  service.apply(extrusionChange.id);
  assert.equal(readFileSync(absolute, 'utf8'), humanExtrusion);
  service.rollback(extrusionChange.id);
  assert.equal(readFileSync(absolute, 'utf8'), original);
  const symmetryInput = {
    ...input,
    operations: [...upgrades, mirrorOperation, creaseOperation],
  };
  registry.execute('model.preview', {
    command: 'model.edit',
    input: symmetryInput,
  });
  assert.equal(readFileSync(absolute, 'utf8'), original);
  registry.execute('model.edit', symmetryInput);
  const humanSymmetry = readFileSync(absolute, 'utf8');
  registry.execute('history.undo');
  assert.equal(readFileSync(absolute, 'utf8'), original);
  const symmetryChange = await service.propose({
    summary: 'Mirror paired control vertices',
    operations: [{ command: 'model.edit', input: symmetryInput }],
  });
  service.approve(symmetryChange.id);
  service.apply(symmetryChange.id);
  assert.equal(readFileSync(absolute, 'utf8'), humanSymmetry);
  service.rollback(symmetryChange.id);
  assert.equal(readFileSync(absolute, 'utf8'), original);
} finally {
  registry.dispose();
}
// Bridge actual gesture coordinates into a durable project edit, then reconstruct the service.
const durablePath = 'models/surface.model.json';
const durableAbsolute = join(project.root, durablePath);
let durableBefore = '',
  durableAfter = '';
const editorRegistry = new StudioCommandRegistry({
  projectRoot: project.root,
  kernelCliPath: resolve('target/debug/kernelctl.exe'),
});
try {
  const legacySource = readFileSync(durableAbsolute, 'utf8');
  editorRegistry.execute('model.edit', {
    path: durablePath,
    expectedSourceHash: modelSourceHash(legacySource),
    operations: upgrades,
  });
  durableBefore = readFileSync(durableAbsolute, 'utf8');
  const matrix = modelPartTransforms(parseModelRecipe(durableBefore)).get(
    'part:surface',
  )!;
  const drag = createControlVertexDrag(
    { target: [0, 0, 0], distance: 5, yaw: 0, pitch: 0 },
    200,
    200,
    matrix,
    [1, 1, 0],
    [100, 100],
  );
  assert(drag);
  const position = drag(120, 100)!;
  const input = {
    path: durablePath,
    expectedSourceHash: modelSourceHash(durableBefore),
    operations: [
      {
        kind: 'mesh.vertices.set',
        partId: 'part:surface',
        vertices: [{ id: 'vertex:c', position }],
      },
    ],
  };
  editorRegistry.execute('model.preview', { command: 'model.edit', input });
  assert.equal(readFileSync(durableAbsolute, 'utf8'), durableBefore);
  editorRegistry.execute('model.edit', input);
  durableAfter = readFileSync(durableAbsolute, 'utf8');
  assert.notEqual(durableAfter, durableBefore);
  assert.equal(
    durableAfter,
    applyModelOperations(durableBefore, input.operations),
  );
  assert.throws(
    () => editorRegistry.execute('model.edit', input),
    'stale drag start must not overwrite newer source',
  );
  assert.equal(readFileSync(durableAbsolute, 'utf8'), durableAfter);
} finally {
  editorRegistry.dispose();
}
const reopenedRegistry = new StudioCommandRegistry({
  projectRoot: project.root,
  kernelCliPath: resolve('target/debug/kernelctl.exe'),
});
try {
  assert.equal(readFileSync(durableAbsolute, 'utf8'), durableAfter);
  assert.equal(buildModelArtifact(durableAfter).triangleCount, 2);
  reopenedRegistry.execute('history.undo');
  assert.equal(
    readFileSync(durableAbsolute, 'utf8'),
    durableBefore,
    'undo survives service reconstruction',
  );
  reopenedRegistry.execute('history.redo');
  assert.equal(
    readFileSync(durableAbsolute, 'utf8'),
    durableAfter,
    'redo restores exact dragged source',
  );
  reopenedRegistry.execute('history.undo');
} finally {
  reopenedRegistry.dispose();
}
const artifact = buildModelArtifact(integratedSource);
assert.equal(artifact.triangleCount, 2);
assert.equal(artifact.adapterTuple.generator, 'forgepilot-static-2');
assert.equal(artifact.adapterTuple.adapter, 'forgepilot-static-ts/2');
assert.deepEqual(buildModelArtifact(integratedSource), artifact);
assert.throws(
  () =>
    parseModelRecipe(
      JSON.stringify({
        ...integrated,
        schemaVersion: '1.0.0',
        generatorVersion: 'forgepilot-static-1',
      }),
    ),
  ModelDocumentError,
);
const glb = exportModelGlb(integratedSource);
assert.equal(glb.bytes.readUInt32LE(0), 0x46546c67);
assert.equal(glb.bytes.readUInt32LE(8), glb.bytes.length);
const gltf = JSON.parse(
  glb.bytes
    .subarray(20, 20 + glb.bytes.readUInt32LE(12))
    .toString('utf8')
    .trim(),
);
assert.equal(gltf.meshes.length, 1);
assert.equal(gltf.accessors[gltf.meshes[0].primitives[0].indices].count, 6);
assert.equal(
  gltf.accessors[gltf.meshes[0].primitives[0].attributes.POSITION].count,
  6,
);
assert.deepEqual(parseControlMesh(before), mesh);
const reordered = structuredClone(mesh);
reordered.vertices.reverse();
reordered.edges.reverse();
reordered.faces.reverse();
assert.equal(serializeControlMesh(reordered), serializeControlMesh(mesh));
assert.equal(
  JSON.stringify(mesh),
  before,
  'validation/serialization must not mutate the caller',
);
const checkFailure = (code: string, mutate: (value: ControlMesh) => void) => {
  const copy = structuredClone(mesh);
  mutate(copy);
  const input = JSON.stringify(copy);
  assert.throws(
    () => validateControlMesh(copy),
    (error: unknown) =>
      error instanceof ModelDocumentError &&
      error.diagnostic.code === `CONTROL_MESH_${code}`,
  );
  assert.equal(JSON.stringify(copy), input, 'rejection must be read-only');
};
checkFailure('DUPLICATE_ID', (v) => {
  v.vertices[1].id = v.vertices[0].id;
});
checkFailure('REFERENCE', (v) => {
  v.edges[0].vertices[0] = 'vertex:missing';
});
checkFailure('DUPLICATE_EDGE', (v) => {
  v.edges[1].vertices = [...v.edges[0].vertices];
});
checkFailure('NUMBER', (v) => {
  v.vertices[0].position[0] = Infinity;
});
checkFailure('DEGENERATE', (v) => {
  v.faces[0].vertices[1] = v.faces[0].vertices[0];
});
checkFailure('LOOP', (v) => {
  v.faces[0].edges.reverse();
});
checkFailure('WINDING', (v) => {
  v.faces[1].vertices = ['vertex:c', 'vertex:a', 'vertex:d'];
  v.faces[1].edges = ['edge:ca', 'edge:da', 'edge:cd'];
});
checkFailure('NON_MANIFOLD', (v) => {
  v.faces.push({
    id: 'face:third',
    vertices: ['vertex:c', 'vertex:a', 'vertex:b'],
    edges: ['edge:ca', 'edge:ab', 'edge:bc'],
  });
});
checkFailure('LOOSE_VERTEX', (v) => {
  v.vertices.push({ id: 'vertex:loose', position: [2, 2, 2] });
});
assert.throws(() => parseControlMesh('{'), ModelDocumentError);
assert.throws(
  () => validateControlMesh({ ...mesh, schemaVersion: '2.0.0' }),
  ModelDocumentError,
);
assert.throws(
  () => validateControlMesh({ ...mesh, rendererHandle: 42 }),
  ModelDocumentError,
);
assert.equal(buildControlMesh(mesh).length, 2);
const binding = {
  modelId: 'model:surface',
  partId: 'part:surface',
  materialId: 'material:clay',
  color: [0.6, 0.6, 0.6, 1] as [number, number, number, number],
};
const geometry = controlMeshGeometry(mesh, binding);
assert.equal(geometry.triangleCount, 2);
assert.equal(geometry.meshes[0].positions.length, 18);
assert.equal(geometry.meshes[0].normals.length, 18);
assert.equal(geometry.meshes[0].uvs.length, 12);
assert.deepEqual(geometry.bounds, { min: [0, 0, 0], max: [1, 1, 0] });
assert.deepEqual(controlMeshGeometry(reordered, binding), geometry);
assert.throws(
  () => controlMeshGeometry(mesh, { ...binding, modelId: '0' }),
  ModelDocumentError,
);
assert.throws(
  () => controlMeshGeometry(mesh, { ...binding, color: [1, 1, NaN, 1] }),
  ModelDocumentError,
);
const schema = JSON.parse(
  readFileSync(
    new URL('../schemas/control-mesh.schema.json', import.meta.url),
    'utf8',
  ),
);
assert.equal(schema.properties.schemaVersion.const, mesh.schemaVersion);
assert.equal(schema.additionalProperties, false);
assert.deepEqual(schema.required, [
  'schemaVersion',
  'vertices',
  'edges',
  'faces',
]);
assert.equal(schema.properties.vertices.maxItems, 50000);
const polygon: ControlMesh = {
  schemaVersion: '1.0.0',
  vertices: [
    [0, 0, 0],
    [2, 0, 0],
    [2, 2, 0],
    [1, 1, 0],
    [0, 2, 0],
  ].map((position, i) => ({
    id: `vertex:p${i}`,
    position: position as [number, number, number],
  })),
  edges: Array.from({ length: 5 }, (_, i) => ({
    id: `edge:p${i}`,
    vertices: [`vertex:p${i}`, `vertex:p${(i + 1) % 5}`] as [string, string],
  })),
  faces: [
    {
      id: 'face:concave',
      vertices: Array.from({ length: 5 }, (_, i) => `vertex:p${i}`),
      edges: Array.from({ length: 5 }, (_, i) => `edge:p${i}`),
    },
  ],
};
const polygonTriangles = buildControlMesh(polygon);
assert.equal(polygonTriangles.length, 3);
const areaSum = polygonTriangles.reduce((sum, triangle) => {
  const [a, b, c] = triangle.positions;
  return (
    sum +
    Math.abs((b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0])) / 2
  );
}, 0);
assert.equal(
  areaSum,
  3,
  'concave polygon must not be filled with an invalid fan',
);
const translated = structuredClone(polygon);
translated.vertices.forEach((v) => {
  v.position[0] += 500_000;
});
assert.deepEqual(
  buildControlMesh(translated).map((t) => t.vertexIds),
  polygonTriangles.map((t) => t.vertexIds),
);
assert.deepEqual(buildControlMesh(mesh), buildControlMesh(reordered));
assert(buildControlMesh(mesh).every((triangle) => triangle.normal[2] === 1));
const reversed = structuredClone(mesh);
for (const face of reversed.faces) {
  face.vertices.reverse();
  face.edges = face.vertices.map(
    (v, i) =>
      reversed.edges.find(
        (edge) =>
          edge.vertices.includes(v) &&
          edge.vertices.includes(face.vertices[(i + 1) % face.vertices.length]),
      )!.id,
  );
}
assert(
  buildControlMesh(reversed).every((triangle) => triangle.normal[2] === -1),
);
assert.throws(
  () =>
    buildControlMesh(mesh, () => {
      throw new Error('cancelled');
    }),
  /cancelled/,
);
const flat = structuredClone(mesh);
flat.vertices.forEach((v) => {
  v.position[1] = 0;
});
assert.throws(() => buildControlMesh(flat), ModelDocumentError);
const bowtie = structuredClone(mesh);
bowtie.vertices.push(
  { id: 'vertex:e', position: [-1, 0, 0] },
  { id: 'vertex:f', position: [-1, -1, 0] },
);
bowtie.edges.push(
  { id: 'edge:ae', vertices: ['vertex:a', 'vertex:e'] },
  { id: 'edge:ef', vertices: ['vertex:e', 'vertex:f'] },
  { id: 'edge:fa', vertices: ['vertex:f', 'vertex:a'] },
);
bowtie.faces.push({
  id: 'face:bowtie',
  vertices: ['vertex:a', 'vertex:e', 'vertex:f'],
  edges: ['edge:ae', 'edge:ef', 'edge:fa'],
});
assert.throws(
  () => validateControlMesh(bowtie),
  (error: unknown) =>
    error instanceof ModelDocumentError &&
    error.diagnostic.code === 'CONTROL_MESH_VERTEX_FAN',
);
console.log(
  JSON.stringify({
    gate: 'P42 control mesh build and transactions',
    result: 'passed',
    scope:
      'topology, build/GLB, explicit migration, semantic vertex edits, preview, approval, human/AI byte parity and rollback',
    integratedEditor: false,
  }),
);

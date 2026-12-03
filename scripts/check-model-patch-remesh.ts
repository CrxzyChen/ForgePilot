import assert from 'node:assert/strict';
import { Ajv2020 } from 'ajv/dist/2020.js';
import { test } from 'node:test';
import type { Vector3 } from '../studio/contracts/model-geometry.ts';
import { validateControlMesh } from '../studio/model/control-mesh.ts';
import { validateControlUv } from '../studio/model/control-mesh-uv.ts';
import {
  controlFrameMeshHash,
  validateControlFrames,
} from '../studio/model/control-mesh-frames.ts';
import {
  remeshControlPatch,
  type RemeshGeometry,
} from '../studio/model/control-mesh-remesh.ts';
import { MODEL_OPERATION_SCHEMA } from '../studio/model/model-operation-schema.ts';
import { applyModelOperations } from '../studio/model/model-commands.ts';
import { remeshProjection } from '../studio/electron/renderer/remesh-picking.ts';
import { controlBustFixture } from './fixtures/control-bust.ts';
const positions: Vector3[] = [
  [0, 0, 0],
  [1, 0, 0],
  [1, 1, 0],
  [0, 1, 0],
  [2, 1, 0],
];
const vertices = positions.map((position, i) => ({
  id: 'vertex:' + i,
  position,
}));
const edges = [
  [0, 1],
  [1, 2],
  [2, 0],
  [2, 3],
  [3, 0],
  [1, 4],
  [4, 2],
].map(([a, b], i) => ({
  id: 'edge:' + i,
  vertices: [vertices[a].id, vertices[b].id],
}));
const faces = [
  [0, 1, 2],
  [0, 2, 3],
  [2, 1, 4],
].map((f, i) => ({
  id: 'face:' + i,
  vertices: f.map((j) => vertices[j].id),
  edges: [
    [0, 1, 2],
    [2, 3, 4],
    [1, 5, 6],
  ][i].map((e) => 'edge:' + e),
}));
const mesh = validateControlMesh({
  schemaVersion: '1.0.0',
  vertices,
  edges,
  faces,
});
const geometry: RemeshGeometry = {
  kind: 'controlMesh',
  mesh,
  uv: faces.map((f) => ({
    faceId: f.id,
    corners: f.vertices.map((id) => ({
      vertexId: id,
      uv: positions[Number(id.slice(7))].slice(0, 2) as [number, number],
    })),
  })),
};
const ids = ['face:0', 'face:1'],
  guide = [
    [
      [0, 1, 0],
      [1, 0, 0],
    ],
  ];
const run = (g = geometry) => remeshControlPatch(g, ids, guide);
await test('direction changes the diagonal, preserving the patch perimeter, exterior and corner attributes', () => {
  const original = structuredClone(geometry),
    result = run();
  assert.equal(result.flips.length, 1);
  assert.equal(result.geometry.mesh.vertices, geometry.mesh.vertices);
  assert.equal(result.geometry.mesh.faces[2], geometry.mesh.faces[2]);
  for (const edge of edges.filter((e) => e.id !== 'edge:2'))
    assert.deepEqual(
      result.geometry.mesh.edges.find((e) => e.id === edge.id),
      edge,
    );
  validateControlMesh(result.geometry.mesh);
  validateControlUv(result.geometry.mesh, result.geometry.uv);
  for (const row of result.geometry.uv!)
    for (const c of row.corners)
      assert.deepEqual(
        c.uv,
        positions[Number(c.vertexId.slice(7))].slice(0, 2),
      );
  assert.deepEqual(
    run(),
    remeshControlPatch(geometry, [...ids].reverse(), guide),
  );
  assert.deepEqual(geometry, original);
  assert.equal(
    remeshControlPatch(geometry, ids, [
      [
        [0, 0, 0],
        [1, 1, 0],
      ],
    ]).flips.length,
    0,
  );
});
await test('a selected boundary, UV discontinuity, reversed UV or material crease stays locked', () => {
  assert.equal(
    remeshControlPatch(geometry, ids.slice(0, 1), guide).flips.length,
    0,
  );
  assert.equal(run({ ...geometry, creaseEdges: ['edge:2'] }).flips.length, 0);
  for (const [index, uv] of [
    [0, [0.01, -0.01]],
    [2, [1.5, 0.5]],
  ] as const) {
    const g = structuredClone(geometry);
    g.uv![1].corners[index].uv = [...uv];
    assert.equal(run(g).flips.length, 0);
  }
  const fold = structuredClone(geometry);
  fold.mesh.vertices[3].position[2] = 1;
  assert.equal(run(fold).flips.length, 0);
});
await test('authored corner frames are re-keyed only on a continuous chart', () => {
  const g = structuredClone(geometry);
  g.frames = {
    schemaVersion: '1.0.0',
    meshHash: controlFrameMeshHash(mesh),
    faces: faces.map((f) => ({
      faceId: f.id,
      corners: f.vertices.map((id) => ({ vertexId: id, normal: [0, 0, 1] })),
    })),
  };
  const result = run(g);
  assert.equal(result.flips.length, 1);
  validateControlFrames(result.geometry.mesh, result.geometry.frames);
  g.frames.faces[1].corners[0].normal = [0, 1, 0];
  assert.equal(run(g).flips.length, 0);
});
await test('external command discovery and ordinary semantic editor produce the same candidate', () => {
  const model = controlBustFixture(),
    part = model.parts[0];
  part.geometry = geometry;
  const source = JSON.stringify(model),
    op = {
      kind: 'mesh.patch.remesh',
      partId: part.id,
      faceIds: ids,
      guides: guide,
    };
  const schema = new Ajv2020({ strict: false }).compile(MODEL_OPERATION_SCHEMA);
  assert(schema([op]));
  assert(!schema([{ ...op, guides: [[]] }]));
  assert.deepEqual(
    JSON.parse(applyModelOperations(source, [op])).parts[0].geometry,
    run().geometry,
  );
  assert.throws(
    () => applyModelOperations(source, [{ ...op, faceIds: ['face:0'] }]),
    /安全翻转/,
  );
  for (const guides of [
    [],
    [[]],
    [
      [
        [0, 0, 0],
        [0, 0, 0],
      ],
    ],
    [
      [
        [0, 0, Infinity],
        [0, 1, 2],
      ],
    ],
  ])
    assert.throws(() => remeshControlPatch(geometry, ids, guides));
  assert.throws(() =>
    remeshControlPatch(geometry, ['face:1', 'face:1'], guide),
  );
});
await test('box and guide hits choose the nearest overlapping patch and interpolate local coordinates', () => {
  const back = structuredClone(mesh);
  for (const v of back.vertices) {
    v.id += '-back';
    v.position[2] -= 0.5;
  }
  for (const f of back.faces) {
    f.id += '-back';
    f.vertices = f.vertices.map((id) => id + '-back');
  }
  const view = {
    camera: { target: [0.5, 0.5, 0] as Vector3, distance: 3, yaw: 0, pitch: 0 },
    width: 600,
    height: 400,
  };
  const pick = remeshProjection(
    {
      ...mesh,
      vertices: [...mesh.vertices, ...back.vertices],
      faces: [...mesh.faces, ...back.faces],
    },
    [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1],
    view,
    null,
    'part:test',
  );
  assert.deepEqual(
    pick.select([0, 0], [600, 400]).sort(),
    faces.map((f) => f.id),
  );
  const local: Vector3 = [0.8, 0.2, 0],
    s = pick.project(local)!,
    hit = pick.pick(s[0], s[1])!;
  assert.equal(hit.id, 'face:0');
  assert(hit.point.every((x, i) => Math.abs(x - local[i]) < 1e-8));
});

import assert from 'node:assert/strict';
import { pickControlFace, pickControlSurface, visibleControlVertices } from '../studio/electron/renderer/control-face-picking.ts';
import { validControlSelection } from '../studio/model/control-selection.ts';
import { buildControlMesh } from '../studio/model/control-mesh-build.ts';
import type { ControlMesh } from '../studio/model/control-mesh.ts';
const mesh: ControlMesh = {
  schemaVersion: '1.0.0',
  vertices: [
    { id: 'vertex:a', position: [-1, -1, 0] },
    { id: 'vertex:b', position: [1, -1, 0] },
    { id: 'vertex:c', position: [1, 1, 0] },
    { id: 'vertex:d', position: [-1, 1, 0] },
  ],
  edges: [
    { id: 'edge:ab', vertices: ['vertex:a', 'vertex:b'] },
    { id: 'edge:bc', vertices: ['vertex:b', 'vertex:c'] },
    { id: 'edge:cd', vertices: ['vertex:c', 'vertex:d'] },
    { id: 'edge:da', vertices: ['vertex:d', 'vertex:a'] },
  ],
  faces: [
    {
      id: 'face:quad',
      vertices: ['vertex:a', 'vertex:b', 'vertex:c', 'vertex:d'],
      edges: ['edge:ab', 'edge:bc', 'edge:cd', 'edge:da'],
    },
  ],
};
const triangles = buildControlMesh(mesh);
const camera = {
  target: [0, 0, 0] as [number, number, number],
  distance: 5,
  yaw: 0,
  pitch: 0,
};
const visibilityVertices = new Map<string, [number, number, number]>([
  ['vertex:front', [0, 0, 0]],
  ['vertex:hidden', [0, 0, -0.5]],
  ['vertex:outside', [100, 0, 0]],
  ['vertex:behind-camera', [0, 0, 6]],
]);
assert.deepEqual(
  visibleControlVertices(triangles, visibilityVertices, camera, 200, 200),
  ['vertex:front'],
);
assert.deepEqual(
  visibleControlVertices(
    [...triangles].reverse(),
    visibilityVertices,
    camera,
    200,
    200,
  ),
  ['vertex:front'],
);
assert.deepEqual(
  visibleControlVertices(triangles, visibilityVertices, camera, 0, 200),
  [],
);
assert.equal(
  pickControlFace(triangles, camera, 100, 100, 200, 200),
  'face:quad',
);
assert.equal(pickControlFace(triangles, camera, 0, 0, 200, 200), null);
assert.equal(pickControlFace(triangles, camera, NaN, 0, 200, 200), null);
assert.equal(
  pickControlFace(triangles, camera, 100, 100, 200, 200, (p) => [
    p[0] + 100,
    p[1],
    p[2],
  ]),
  null,
);
assert.equal(
  pickControlFace(triangles, camera, 100, 100, 200, 200, (p) => [
    p[0],
    p[1],
    p[2] + 10,
  ]),
  null,
);
const overlap = triangles.map((t) => ({
  ...t,
  faceId: 'face:near',
  positions: t.positions.map((p) => [
    p[0],
    p[1],
    p[2] + 1,
  ]) as typeof t.positions,
}));
for (const ordered of [
  [...triangles, ...overlap],
  [...overlap, ...triangles],
])
  assert.equal(
    pickControlFace(ordered, camera, 100, 100, 200, 200),
    'face:near',
  );
const equal = triangles.map((t) => ({ ...t, faceId: 'face:a' }));
const hit = pickControlSurface(triangles, camera, 100, 100, 200, 200)!;
assert.deepEqual(hit.localPoint, [0, 0, 0]);
assert.deepEqual(hit.worldPoint, [0, 0, 0]);
assert.equal(hit.depth, 5);
assert(Math.abs(hit.barycentric.reduce((a, b) => a + b, 0) - 1) < 1e-12);
assert(hit.vertexIds.every((id) => mesh.vertices.some((v) => v.id === id)));
const transformedHit = pickControlSurface(
  triangles,
  camera,
  110,
  90,
  200,
  200,
  (p) => [p[0] * 2, p[1] * 3, p[2] + 1],
)!;
assert(transformedHit);
assert(
  Math.abs(transformedHit.localPoint[0] * 2 - transformedHit.worldPoint[0]) <
    1e-12,
);
assert(
  Math.abs(transformedHit.localPoint[1] * 3 - transformedHit.worldPoint[1]) <
    1e-12,
);
assert.equal(transformedHit.localPoint[2], 0);
assert.equal(transformedHit.worldPoint[2], 1);
for (const ordered of [
  [...triangles, ...overlap],
  [...overlap, ...triangles],
]) {
  const front = pickControlSurface(ordered, camera, 100, 100, 200, 200)!;
  assert.equal(front.faceId, 'face:near');
  assert.equal(front.localPoint[2], 1);
  assert.equal(front.depth, 4);
}
assert.equal(
  pickControlFace([...triangles, ...equal], camera, 100, 100, 200, 200),
  'face:a',
);
assert.equal(
  validControlSelection(mesh, 'part:a', {
    partId: 'part:b',
    kind: 'face',
    id: 'face:quad',
  }),
  null,
);
assert.equal(
  validControlSelection(mesh, 'part:a', {
    partId: 'part:a',
    kind: 'edge',
    id: 'edge:missing',
  }),
  null,
);
assert.equal(
  validControlSelection(mesh, 'part:a', {
    partId: 'part:a',
    kind: 'face',
    id: 'face:quad',
  })?.id,
  'face:quad',
);
console.log(
  'P42 face picking: stable face IDs, depth, ties, frustum, transforms and stale selection passed',
);

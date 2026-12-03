import assert from 'node:assert/strict';
import { pickControlCage } from '../studio/electron/renderer/control-mesh-picking.ts';
import type { ControlMesh } from '../studio/model/control-mesh.ts';
import { MODEL_PROJECTION, type ModelCamera } from '../studio/electron/renderer/model-picking.ts';
const camera: ModelCamera = {
  target: [0, 0, 0],
  distance: 5,
  yaw: 0,
  pitch: 0,
};
const mesh: ControlMesh = {
  schemaVersion: '1.0.0',
  vertices: [
    { id: 'vertex:left', position: [-1, 0, 0] },
    { id: 'vertex:right', position: [1, 0, 0] },
    { id: 'vertex:top', position: [0, 1, 0] },
  ],
  edges: [{ id: 'edge:base', vertices: ['vertex:left', 'vertex:right'] }],
  faces: [],
};
const before = JSON.stringify(mesh);
const px = 100 + MODEL_PROJECTION * 20;
assert.equal(
  pickControlCage(mesh, camera, px, 100, 200, 200, 'vertex', 6)?.id,
  'vertex:right',
);
assert.equal(
  pickControlCage(mesh, camera, 100, 100, 200, 200, 'edge', 6)?.id,
  'edge:base',
);
assert.equal(
  pickControlCage(mesh, camera, 100, 108, 200, 200, 'edge', 6),
  null,
);
assert.equal(pickControlCage(mesh, camera, 100, 100, 0, 200, 'edge', 6), null);
assert.equal(
  pickControlCage(mesh, camera, 100, 100, 200, 200, 'edge', NaN),
  null,
);
assert.equal(
  pickControlCage(mesh, camera, 100, 100, 200, 200, 'vertex', 6, (p) => [
    p[0] - 1,
    p[1],
    p[2],
  ])?.id,
  'vertex:right',
);
const overlap = structuredClone(mesh);
overlap.vertices.push(
  { id: 'vertex:near', position: [0, 0, 1] },
  { id: 'vertex:far', position: [0, 0, -1] },
);
assert.equal(
  pickControlCage(overlap, camera, 100, 100, 200, 200, 'vertex', 6)?.id,
  'vertex:near',
);
overlap.vertices.reverse();
assert.equal(
  pickControlCage(overlap, camera, 100, 100, 200, 200, 'vertex', 6)?.id,
  'vertex:near',
);
const crossing = structuredClone(mesh);
crossing.vertices[0].position = [0, 0, 6];
crossing.vertices[1].position = [0, 0, 0];
assert.equal(
  pickControlCage(crossing, camera, 100, 100, 200, 200, 'edge', 6)?.id,
  'edge:base',
  'near-plane crossing is clipped, not dropped',
);
assert.equal(
  pickControlCage(mesh, camera, 100, 100, 200, 200, 'edge', 6, (p) => [
    p[0],
    p[1],
    6,
  ]),
  null,
);
assert.equal(JSON.stringify(mesh), before);
console.log(
  JSON.stringify({
    gate: 'P42 control-cage picking',
    result: 'passed',
    mode: 'x-ray',
    integratedViewport: false,
  }),
);

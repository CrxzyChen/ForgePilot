import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import type { Vector3 } from '../contracts/model-geometry.ts';
import {
  controlFrameMeshHash,
  type ControlFrames,
} from './control-mesh-frames.ts';
import {
  applyModelOperations,
  createModelOperationPreview,
} from './model-commands.ts';
import { buildModelGeometry } from './model-geometry.ts';
import { parseModelRecipe } from './model-recipe.ts';

const model = parseModelRecipe(
  readFileSync('tests/fixtures/animation/deformation-strip.model.json', 'utf8'),
);
const part = model.parts[0];
const geometry = part.geometry;
if (geometry.kind !== 'controlMesh') throw Error('Expected control mesh.');
const vertices = geometry.mesh.vertices;
const frames: ControlFrames = {
  schemaVersion: '1.0.0',
  meshHash: controlFrameMeshHash(geometry.mesh),
  faces: geometry.mesh.faces.map((face) => ({
    faceId: face.id,
    corners: face.vertices.map((vertexId) => ({
      vertexId,
      normal: [Math.SQRT1_2, 0, Math.SQRT1_2],
      tangent: [0, 1, 0, -1],
    })),
  })),
};
geometry.shading = 'flat';
geometry.frames = frames;
const source = JSON.stringify(model);
const edit = (updates: typeof vertices) => [
  { kind: 'mesh.vertices.set', partId: part.id, vertices: updates },
];
const update = (fn: (v: Vector3) => Vector3) =>
  vertices.map((v) => ({ id: v.id, position: fn(v.position) }));
function edited(updates: typeof vertices) {
  const ops = edit(updates);
  const saved = applyModelOperations(source, ops);
  const reopened = parseModelRecipe(saved);
  assert.deepEqual(createModelOperationPreview(source)(ops), reopened);
  assert.equal(buildModelGeometry(saved).triangleCount, 4);
  const result = reopened.parts[0].geometry;
  if (result.kind !== 'controlMesh' || !result.frames)
    throw Error('Missing authored frames.');
  assert.equal(result.frames.meshHash, controlFrameMeshHash(result.mesh));
  return result.frames;
}

await test('moving a framed cage transports its custom normals and signed tangents by the local rotation', () => {
  const rotated = edited(update(([x, y, z]) => [x + 2, -z, y]));
  for (const row of rotated.faces)
    for (const c of row.corners) {
      assert.ok(
        Math.hypot(
          c.normal[0] - Math.SQRT1_2,
          c.normal[1] + Math.SQRT1_2,
          c.normal[2],
        ) < 1e-12,
      );
      assert.deepEqual(c.tangent, [0, 0, 1, -1]);
    }
  assert.deepEqual(
    edited(update(([x, y, z]) => [x + 1, y + 2, z + 3])).faces,
    frames.faces,
  );
  assert.deepEqual(edited(vertices), frames);
});

await test('dragging one corner keeps a shared smooth vertex coherent and distant shading exact', () => {
  const changed = edited([
    { id: 'vertex:lower-left', position: [-0.2, 0.06, 0.17] },
  ]);
  const at = (id: string) =>
    changed.faces.flatMap((f) => f.corners.filter((c) => c.vertexId === id));
  const [a, b] = at('vertex:joint-left');
  assert.notDeepEqual(a.normal, frames.faces[0].corners[0].normal);
  assert.deepEqual(a, b);
  for (const original of frames.faces[1].corners.filter((c) =>
    c.vertexId.startsWith('vertex:upper'),
  ))
    assert.deepEqual(at(original.vertexId), [original]);
});

await test('stale sources, invalid coordinates, and collapsed surface rings remain inadmissible', () => {
  const stale = JSON.parse(source);
  stale.parts[0].geometry.mesh.vertices[0].position[0] += 1;
  assert.throws(
    () => applyModelOperations(JSON.stringify(stale), edit(vertices)),
    /stale geometry fingerprint/,
  );
  assert.throws(
    () => applyModelOperations(source, edit(update(() => [0, 0, 0]))),
    /no stable orientation/,
  );
  assert.throws(() =>
    applyModelOperations(source, edit(update(() => [Infinity, 0, 0]))),
  );
  assert.deepEqual(edited(vertices), frames);
});

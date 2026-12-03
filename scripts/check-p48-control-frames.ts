import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { modelContentHash } from '../studio/model/model-content-hash.ts';
import { readFileSync } from 'node:fs';
import { Ajv2020 } from 'ajv/dist/2020.js';
import schema from '../schemas/model-recipe.schema.json' with { type: 'json' };
import { parseModelRecipe } from '../studio/model/model-recipe.ts';
import { buildModelGeometry } from '../studio/model/model-geometry.ts';
import { controlFrameMeshHash, validateControlFrames, type ControlFrames } from '../studio/model/control-mesh-frames.ts';
for (const text of [
  '',
  'abc',
  '骨骼😀',
  ...[55, 56, 63, 64, 65, 1000, 1000000].map((length) => 'x'.repeat(length)),
])
  assert.equal(
    modelContentHash(text),
    createHash('sha256').update(text).digest('hex'),
  );
const model = parseModelRecipe(
  readFileSync('tests/fixtures/animation/deformation-strip.model.json', 'utf8'),
);
const geometry = model.parts[0].geometry;
assert.equal(geometry.kind, 'controlMesh');
if (geometry.kind !== 'controlMesh')
  throw new Error('Fixture must be editable.');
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
geometry.frames = frames;
geometry.shading = 'flat';
model.parts[0].transform.scale = [2, 3, 4];
assert.ok(new Ajv2020({ strict: false }).compile(schema)(model));
const source = JSON.stringify(model);
assert.deepEqual(parseModelRecipe(source), model);
const built = buildModelGeometry(source);
assert.equal(built.triangleCount, 4);
const meshes = built.meshes;
assert.ok(meshes.length > 0);
for (const mesh of meshes) {
  for (let i = 0; i < mesh.normals.length; i += 3) {
    assert.ok(Math.abs(mesh.normals[i] - 2 / Math.sqrt(5)) < 1e-12);
    assert.equal(mesh.normals[i + 1], 0);
    assert.ok(Math.abs(mesh.normals[i + 2] - 1 / Math.sqrt(5)) < 1e-12);
  }
  assert.equal(mesh.tangents!.length, (mesh.positions.length / 3) * 4);
  for (let i = 0; i < mesh.tangents!.length; i += 4)
    assert.deepEqual(mesh.tangents!.slice(i, i + 4), [0, 1, 0, -1]);
}
assert.deepEqual(
  buildModelGeometry(JSON.stringify(parseModelRecipe(source))),
  built,
);
const moved = structuredClone(geometry.mesh);
moved.vertices[0].position[0] += 0.1;
assert.throws(() => validateControlFrames(moved, frames));
const reordered = structuredClone(geometry.mesh);
reordered.vertices.reverse();
assert.equal(controlFrameMeshHash(reordered), frames.meshHash);
for (const mutate of [
  (value: ControlFrames) => {
    value.faces.pop();
  },
  (value: ControlFrames) => {
    value.faces[0].corners[0].normal = [0, 0, 0];
  },
  (value: ControlFrames) => {
    value.faces[0].corners[0].tangent = [1, 0, 0, 1];
  },
  (value: ControlFrames) => {
    delete value.faces[0].corners[0].tangent;
  },
]) {
  const invalid = structuredClone(frames);
  mutate(invalid);
  assert.throws(() => validateControlFrames(geometry.mesh, invalid));
}
geometry.subdivision = 1;
assert.throws(() => parseModelRecipe(JSON.stringify(model)));
console.log(
  'PASS authored corner frames: schema/source persistence, actual geometry, inverse-transpose normals, tangent handedness, reopen, stale geometry and malformed frame rejection.',
);

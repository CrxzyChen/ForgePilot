import assert from 'node:assert/strict';
import { readObjGeometry } from '../studio/model/model-obj-geometry.ts';
const parse = (text: string) =>
  readObjGeometry(new TextEncoder().encode(text), {
    missingNormals: 'generate-flat',
  });
const vertices = 'v 0 0 0\nv 2 0 0\nv 2 1 0\nv 1 1 0\nv 1 2 0\nv 0 2 0\n';
const concave = parse(
  vertices + 'g repeated\nf 1 2 3 4 5 6\ng repeated\nf -1 -2 -3\n',
);
assert.equal(concave.parts.length, 2);
assert.equal(concave.triangles, 5);
assert.equal(concave.parts[0].name, concave.parts[1].name);
assert.equal(concave.parts[0].normals[2], 1);
assert.equal(concave.parts[1].normals[2], -1);
const split = parse(
  'mtllib paint.mtl\nv 0 0 0\nv 1 0 0\nv 0 1 0\nvt 0 0\nvt 1 0\nvt 0 1\nvn 0 0 2\nusemtl Red\nf 1/3/1 2/1/1 3/2/1',
);
assert.deepEqual(split.libraries, ['paint.mtl']);
assert.equal(split.parts[0].material, 'Red');
assert.deepEqual(split.parts[0].uvs, [0, 1, 0, 0, 1, 0]);
assert.equal(split.generatedNormals, false);
assert.equal(concave.generatedNormals, true);
for (let attempt = 0; attempt < 20; attempt++)
  assert.deepEqual(
    parse(vertices + 'g repeated\nf 1 2 3 4 5 6\ng repeated\nf -1 -2 -3\n'),
    concave,
  );
assert.throws(() => parse(vertices + 'f 0 2 3'), /nonzero/);
assert.throws(() => parse(vertices + 'f 1 2 99'), /outside/);
assert.throws(
  () => parse('v 0 0 0\nv 1 0 0\nv 1 1 1\nv 0 1 0\nf 1 2 3 4'),
  /Non-planar/,
);
assert.throws(
  () => parse('v 0 0 0\nv 1 1 0\nv 0 1 0\nv 1 0 0\nf 1 2 3 4'),
  /Degenerate|intersect/,
);
assert.throws(() => parse(vertices + 'l 1 2'), /Unsupported/);
assert.throws(
  () =>
    readObjGeometry(new TextEncoder().encode(vertices + 'f 1 2 3'), {
      missingNormals: 'reject',
    }),
  /Missing normals/,
);
assert.throws(() => parse('v Infinity 0 0'), /numeric/);
console.log(
  'PASS bounded OBJ geometry, concave polygon tessellation, winding, split/negative indices, repeated groups and rejected malformed geometry. Import integration and MTL are not yet implemented.',
);

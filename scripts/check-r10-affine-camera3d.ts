import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { join, resolve } from 'node:path';
import { Ajv2020 } from 'ajv/dist/2020.js';
import { affineCamera3d } from '../studio/presentation/affine-camera3d.ts';

const paths = [
  'studio/presentation/affine-camera3d.ts',
  'studio/contracts/runtime-session-protocol.ts',
  'studio/electron/renderer/webgl3d-renderer.ts',
  'crates/player/src/affine_camera3d.rs',
  'crates/player/src/main.rs',
  'schemas/runtime-projection.schema.json',
  'scripts/check-r10-affine-camera3d.ts',
  'docs/testing/R10-AFFINE-CAMERA3D-v1.json',
];
const hash = (p: string) =>
  createHash('sha256').update(readFileSync(p)).digest('hex');
const hashes = Object.fromEntries(paths.map((p) => [p, hash(p)]));
const m = [-2, 0, 0, 0, 1, 3, 0, 0, 0.5, 0.25, 4, 0, 5, -2, 8, 1];
const result = affineCamera3d(m);
assert.deepEqual(result.position, [5, -2, 8]);
assert.equal(result.mirrored, true);
const transform = (matrix: ArrayLike<number>, p: number[]) =>
  [0, 1, 2].map(
    (i) =>
      matrix[i]! * p[0]! +
      matrix[i + 4]! * p[1]! +
      matrix[i + 8]! * p[2]! +
      matrix[i + 12]!,
  );
for (const p of [
  [0, 0, 0],
  [2, 3, -1],
  [-5, 1, 8],
]) {
  const [x, y, z] = p as [number, number, number];
  const world = [-2 * x + y + 0.5 * z + 5, 3 * y + 0.25 * z - 2, 4 * z + 8];
  transform(result.inverse, world).forEach((v, i) =>
    assert(Math.abs(v - p[i]!) < 1e-12),
  );
  transform(result.view, world).forEach((v, i) =>
    assert(Math.abs(v - p[i]!) < 1e-5),
  );
}
const navigation = affineCamera3d(m, {
  rotation: [0, 0, Math.SQRT1_2, Math.SQRT1_2],
  position: [10, 20, 30],
});
// Local camera X rotates to original local Y before affine world projection.
const local = transform(navigation.view, [11, 23, 30]);
local.forEach((v, i) => assert(Math.abs(v - [1, 0, 0][i]!) < 1e-5));
const invalid: unknown[] = [null, [], m.slice(1)];
for (const [index, value] of [
  [0, 0],
  [3, 0.5],
  [15, 0],
  [0, NaN],
  [12, 1e100],
  [0, 1e-100],
]) {
  const bad = [...m];
  bad[index!] = value!;
  invalid.push(bad);
}
const sparse: number[] = [];
sparse.length = 16;
invalid.push(sparse);
for (const value of invalid) assert.throws(() => affineCamera3d(value));
const schema = JSON.parse(
  readFileSync('schemas/runtime-projection.schema.json', 'utf8'),
);
const ajv = new Ajv2020({ strict: false });
ajv.addSchema(schema);
const validate = ajv.compile({ $ref: `${schema.$id}#/$defs/Camera` });
const camera = {
  id: 'fixture:camera',
  space: '3d',
  primary: true,
  worldMatrix: m,
};
assert(validate(camera), JSON.stringify(validate.errors));
assert(!validate({ ...camera, worldMatrix: m.slice(1) }));
assert(validate({ id: 'fixture:camera', space: '3d', primary: true }));
for (const p of paths) assert.equal(hash(p), hashes[p]);
const base = resolve('artifacts/r10-affine-camera3d-v1');
mkdirSync(base, { recursive: true });
const output = mkdtempSync(join(base, 'run-'));
writeFileSync(
  join(output, 'result.json'),
  JSON.stringify(
    {
      status: 'PASS',
      qualification: 'NOT_RUN',
      scope:
        'Studio camera math and schema; Player result reported separately; not pixel qualification',
      hashes,
      hashesVerified: true,
      negativeCases: invalid.length,
    },
    null,
    2,
  ),
);
console.log('PASS affine 3D camera', output);

import type { ModelGeometryResult } from '../studio/contracts/model-geometry.ts';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve, join } from 'node:path';
import { prepareNormalMappedGeometry } from '../studio/model/model-normal-preparation.ts';

assert(process.argv[2], 'Pass normal-preview fixture directory');
const cases = JSON.parse(
  readFileSync(join(resolve(process.argv[2]), 'cases.json'), 'utf8'),
) as { name: string; geometry: ModelGeometryResult }[];
const source = structuredClone(
  cases.find((c) => c.name === 'normal')!.geometry,
);
source.materials[0].normalTexture = { resourceId: 'image:normal' };
const authored = JSON.stringify(source),
  kept = prepareNormalMappedGeometry(source);
assert.deepEqual(kept.generated, []);
assert.deepEqual(kept.preserved, ['part:curved']);
assert.deepEqual(kept.geometry, source);
assert.equal(JSON.stringify(source), authored);
const missing = structuredClone(source);
delete missing.meshes[0].tangents;
const before = JSON.stringify(missing);
const generated = prepareNormalMappedGeometry(missing);
assert.deepEqual(generated.generated, ['part:curved']);
assert.equal(JSON.stringify(missing), before);
assert.deepEqual(
  generated.geometry.meshes[0].tangents,
  source.meshes[0].tangents,
);
assert.deepEqual(
  prepareNormalMappedGeometry(generated.geometry).geometry,
  generated.geometry,
);
const invalid = structuredClone(missing);
invalid.meshes[0].uvs.fill(0);
assert.throws(() => prepareNormalMappedGeometry(invalid), /Degenerate UV/);
assert.throws(
  () =>
    prepareNormalMappedGeometry(missing, () => {
      throw new Error('cancelled');
    }),
  /cancelled/,
);
const rotated = structuredClone(
  cases.find((c) => c.name === 'authored-rotated')!.geometry,
);
rotated.materials[0].normalTexture = { resourceId: 'image:normal' };
assert.deepEqual(
  prepareNormalMappedGeometry(rotated).geometry,
  rotated,
  'Custom authored frames must not be regenerated',
);
console.log(
  'PASS automatic tangent preparation, authored preservation, determinism, source immutability, invalid UV rejection and cancellation. Recipe authoring not enabled yet.',
);

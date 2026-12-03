import assert from 'node:assert/strict';
import { readFileSync, writeFileSync, mkdtempSync } from 'node:fs';
import { resolve, join } from 'node:path';
import { createHash } from 'node:crypto';
import { parseAnimationSource } from '../studio/resource-validation/animation-source.ts';
import { linkAnimationMesh } from '../studio/animation/animation-mesh-link.ts';
import { skinAnimationPositions } from '../studio/animation/animation-skinning.ts';
import { sampleAnimationClip } from '../studio/animation/animation-sampler.ts';
import { buildModelGeometry } from '../studio/model/model-geometry.ts';
const animation = readFileSync(
  'tests/fixtures/animation/deformation-strip.animation.json',
  'utf8',
);
const model = readFileSync(
  'tests/fixtures/animation/deformation-strip.model.json',
  'utf8',
);
const source = parseAnimationSource(animation);
const resource = { id: 'model:analytic-strip', source: model };
const vertices = linkAnimationMesh(source, 'skin:chain', resource);
assert.equal(vertices.size, 6);
const geometry = buildModelGeometry(model);
assert.equal(geometry.triangleCount, 4);
assert.deepEqual(
  [...skinAnimationPositions(source, 'skin:chain', vertices)],
  [...vertices],
);
const sample = sampleAnimationClip(source, 'clip:exercise', 30, 60);
const poses = new Map(sample.poses.map((p) => [p.id, p.pose]));
const deformed = skinAnimationPositions(source, 'skin:chain', vertices, poses);
const near = (a: number[], b: number[]) =>
  a.forEach((v, i) => assert.ok(Math.abs(v - b[i]) < 1e-9));
near(deformed.get('vertex:upper-left')!, [0, 0.8, 0]);
near(deformed.get('vertex:joint-right')!, [1.1, 1.1, 0]);
near(deformed.get('vertex:lower-left')!, [0.8, 0, 0]);
assert.throws(() =>
  linkAnimationMesh(source, 'skin:chain', { ...resource, id: 'model:other' }),
);
const missing = structuredClone(source);
missing.skins[0].meshPartId = 'part:absent';
assert.throws(() => linkAnimationMesh(missing, 'skin:chain', resource));
const unweighted = structuredClone(source);
unweighted.skins[0].vertices.pop();
assert.throws(() => linkAnimationMesh(unweighted, 'skin:chain', resource));
const stale = structuredClone(source);
stale.skins[0].vertices[0].vertexId = 'vertex:removed';
assert.throws(() => linkAnimationMesh(stale, 'skin:chain', resource));
const directory = mkdtempSync(resolve('artifacts/p47-mesh-'));
writeFileSync(
  join(directory, 'report.json'),
  JSON.stringify(
    {
      status: 'PASS',
      triangles: 4,
      vertices: 6,
      sourceSha256: createHash('sha256').update(animation).digest('hex'),
      modelSha256: createHash('sha256').update(model).digest('hex'),
      scope:
        'Control-mesh identity linking, actual model tessellation and CPU deformation; no GPU or project manifest closure',
    },
    null,
    2,
  ),
);
console.log(`PASS linked deformation strip: ${directory}`);

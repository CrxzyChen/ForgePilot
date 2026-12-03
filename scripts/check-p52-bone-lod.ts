import assert from 'node:assert/strict';
import { readFileSync, mkdtempSync, writeFileSync } from 'node:fs';
import { resolve, join } from 'node:path';
import { parseAnimationSource } from '../studio/resource-validation/animation-source.ts';
import { linkAnimationMesh } from '../studio/animation/animation-mesh-link.ts';
import { deriveAnimationBoneLod, measureAnimationBoneLod } from '../studio/animation/animation-bone-lod.ts';
import { skinAnimationPositions } from '../studio/animation/animation-skinning.ts';
import { animationWorldMatrices, invertAnimationMatrix, multiplyAnimationMatrices } from '../studio/engine-math/animation-math.ts';
const source = parseAnimationSource(
  readFileSync(
    'tests/fixtures/animation/deformation-strip.animation.json',
    'utf8',
  ),
);
const original = JSON.stringify(source),
  skeletonId = 'skeleton:chain',
  skinId = 'skin:chain',
  clipId = 'clip:exercise';
const vertices = linkAnimationMesh(source, skinId, {
  id: 'model:analytic-strip',
  source: readFileSync(
    'tests/fixtures/animation/deformation-strip.model.json',
    'utf8',
  ),
});
const full = deriveAnimationBoneLod(source, skeletonId, ['bone:arm']);
assert.deepEqual(full.source, source);
const reduced = deriveAnimationBoneLod(source, skeletonId, []);
assert.deepEqual(reduced.report.removedBoneIds, ['bone:arm']);
assert.equal(reduced.report.remap['bone:arm'], 'bone:root');
assert.equal(reduced.report.beforeBindings, 2);
assert.equal(reduced.report.afterBindings, 1);
assert.equal(reduced.source.skeletons[0].bones.length, 1);
for (const vertex of reduced.source.skins[0].vertices)
  assert.deepEqual(vertex.influences, [{ boneId: 'bone:root', weight: 1 }]);
assert.deepEqual(
  [...skinAnimationPositions(source, skinId, vertices)],
  [...skinAnimationPositions(reduced.source, skinId, vertices)],
);
const ticks = Array.from({ length: 241 }, (_, i) => i / 4);
const unchanged = measureAnimationBoneLod(
  source,
  full.source,
  skinId,
  clipId,
  vertices,
  ticks,
);
assert.equal(unchanged.maxError, 0);
const report = measureAnimationBoneLod(
  source,
  reduced.source,
  skinId,
  clipId,
  vertices,
  ticks,
);
assert(report.maxError > 1);
assert.equal(report.vertexSamples, 1446);
assert.equal(
  measureAnimationBoneLod(source, reduced.source, skinId, clipId, vertices, [0])
    .maxError,
  0,
);
assert.deepEqual(
  deriveAnimationBoneLod(JSON.parse(original), skeletonId, []),
  reduced,
);
assert.equal(JSON.stringify(source), original);
const nativeCases = [
  { source, skeletonId, keepBoneIds: [] as string[], expected: reduced },
  { source, skeletonId, keepBoneIds: ['bone:arm'], expected: full },
];
for (const mode of ['rest-pose', 'mesh-to-joint'] as const) {
  const variant = structuredClone(source);
  variant.schemaVersion = '1.1.0';
  const skin = variant.skins[0];
  skin.bindingMode = mode;
  skin.bindMatrix = [2, 0, 0, 0, 0, 3, 0, 0, 0, 0, 1, 0, 3, 2, 0, 1];
  const world = animationWorldMatrices(variant.skeletons[0].bones);
  const inverse = invertAnimationMatrix(world.get('bone:arm')!);
  skin.bindings = [
    {
      boneId: 'bone:arm',
      inverseBindMatrix:
        mode === 'mesh-to-joint'
          ? multiplyAnimationMatrices(inverse, skin.bindMatrix)
          : inverse,
    },
  ];
  for (const vertex of skin.vertices)
    vertex.influences = [{ boneId: 'bone:arm', weight: 1 }];
  const admitted = parseAnimationSource(JSON.stringify(variant));
  const reducedVariant = deriveAnimationBoneLod(admitted, skeletonId, []);
  nativeCases.push({
    source: admitted,
    skeletonId,
    keepBoneIds: [],
    expected: reducedVariant,
  });
  assert.equal(reducedVariant.source.skins[0].bindings[0].boneId, 'bone:root');
  const a = skinAnimationPositions(admitted, skinId, vertices),
    b = skinAnimationPositions(reducedVariant.source, skinId, vertices);
  for (const [id, p] of a)
    assert(Math.hypot(...p.map((v, i) => v - b.get(id)![i])) < 1e-12, mode);
  const transformed = structuredClone(admitted);
  transformed.skeletons[0].bones[0].pose = {
    translation: [2, -3, 1],
    rotation: [0, 0, Math.sin(0.2), Math.cos(0.2)],
    scale: [2, 1, 1],
  };
  const transformedWorld = animationWorldMatrices(
    transformed.skeletons[0].bones,
  );
  const transformedInverse = invertAnimationMatrix(
    transformedWorld.get('bone:arm')!,
  );
  transformed.skins[0].bindings[0].inverseBindMatrix =
    mode === 'mesh-to-joint'
      ? multiplyAnimationMatrices(
          transformedInverse,
          transformed.skins[0].bindMatrix,
        )
      : transformedInverse;
  const reducedTransformed = deriveAnimationBoneLod(
    transformed,
    skeletonId,
    [],
  );
  nativeCases.push({
    source: transformed,
    skeletonId,
    keepBoneIds: [],
    expected: reducedTransformed,
  });
  const originalRest = skinAnimationPositions(transformed, skinId, vertices);
  const reducedRest = skinAnimationPositions(
    reducedTransformed.source,
    skinId,
    vertices,
  );
  for (const [id, p] of originalRest)
    assert(
      Math.hypot(...p.map((v, i) => v - reducedRest.get(id)![i])) < 1e-12,
      mode,
    );
}
assert.throws(
  () => deriveAnimationBoneLod(source, skeletonId, ['bone:missing']),
  /REFERENCE/,
);
assert.throws(
  () => deriveAnimationBoneLod(source, skeletonId, ['bone:arm', 'bone:arm']),
  /ARGUMENT/,
);
assert.throws(
  () =>
    measureAnimationBoneLod(
      source,
      reduced.source,
      skinId,
      clipId,
      vertices,
      [-1],
    ),
  /BUDGET/,
);
const output = mkdtempSync(resolve('artifacts/p52-bone-lod-'));
writeFileSync(
  join(output, 'native-fixture.json'),
  JSON.stringify({ cases: nativeCases }, null, 2),
);
writeFileSync(join(output, 'source.json'), JSON.stringify(source, null, 2));
writeFileSync(
  join(output, 'reduced.json'),
  JSON.stringify(reduced.source, null, 2),
);
writeFileSync(
  join(output, 'result.json'),
  JSON.stringify(
    {
      passed: true,
      reduction: reduced.report,
      error: report,
      restExact: true,
      fullDetailExact: true,
      originalUnchanged: true,
    },
    null,
    2,
  ),
);
console.log(
  'PASS bone reduction, semantic remap, rest/identity preservation and 1446 deformed samples: ' +
    output,
);

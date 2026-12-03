import assert from 'node:assert/strict';
import { readFile, writeFile, mkdtemp } from 'node:fs/promises';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { animationIdentity, animationPoseMatrix, animationWorldMatrices, invertAnimationMatrix, multiplyAnimationMatrices, transformAnimationPoint } from '../studio/engine-math/animation-math.ts';
import { animationSkinPalette, skinAnimationPositions } from '../studio/animation/animation-skinning.ts';
import { parseAnimationSource } from '../studio/resource-validation/animation-source.ts';
import { AnimationSourceError, type AnimationSource } from '../studio/contracts/animation-source.ts';
import { type AnimationVector3 } from '../studio/contracts/animation-bindings.ts';

const fixture = await readFile(
  'tests/fixtures/animation/analytic-chain.animation.json',
  'utf8',
);
const source = parseAnimationSource(fixture);
const near = (actual: number[], expected: number[]) => {
  assert.equal(actual.length, expected.length);
  actual.forEach((v, i) =>
    assert.ok(Math.abs(v - expected[i]) < 1e-9, `${v} != ${expected[i]}`),
  );
};
source.skeletons[0].bones[1].pose.translation = [0, 1, 0];
source.skins[0].bindings[1].inverseBindMatrix[13] = -1;
source.skins[0].bindMatrix[12] = 5;
const original = JSON.stringify(source);
parseAnimationSource(original);
const vertices = new Map<string, AnimationVector3>([
  ['vertex:origin', [-3, 1, 0]],
]);
near(
  skinAnimationPositions(source, 'skin:chain', vertices).get('vertex:origin')!,
  [-3, 1, 0],
);
for (const matrix of animationSkinPalette(source, 'skin:chain').values())
  near(matrix, animationIdentity());
const poses = new Map(
  source.skeletons[0].bones.map((b) => [b.id, structuredClone(b.pose)]),
);
poses.get('bone:root')!.translation = [2, 0, 0];
poses.get('bone:arm')!.rotation = [0, 0, Math.SQRT1_2, Math.SQRT1_2];
near(
  skinAnimationPositions(source, 'skin:chain', vertices, poses).get(
    'vertex:origin',
  )!,
  [-2.5, 2.5, 0],
);
const reversed = structuredClone(source);
reversed.skeletons[0].bones.reverse();
near(
  skinAnimationPositions(reversed, 'skin:chain', vertices, poses).get(
    'vertex:origin',
  )!,
  [-2.5, 2.5, 0],
);
assert.equal(JSON.stringify(source), original);
assert.deepEqual(vertices.get('vertex:origin'), [-3, 1, 0]);
assert.throws(
  () => skinAnimationPositions(source, 'skin:chain', new Map()),
  AnimationSourceError,
);
assert.throws(
  () => animationSkinPalette(source, 'skin:missing'),
  AnimationSourceError,
);
// Analytic TRS: scale (1,0,0) by -2, rotate +90 Z, then translate (3,4,5).
const transformed = animationPoseMatrix({
  translation: [3, 4, 5],
  rotation: [0, 0, Math.SQRT1_2, Math.SQRT1_2],
  scale: [-2, 3, 4],
});
near(transformAnimationPoint(transformed, [1, 0, 0]), [3, 2, 5]);
near(
  multiplyAnimationMatrices(transformed, invertAnimationMatrix(transformed)),
  animationIdentity(),
);
near(
  multiplyAnimationMatrices(invertAnimationMatrix(transformed), transformed),
  animationIdentity(),
);
// Animated singular scale remains legal for positions; no inverse of animated bones is needed.
poses.get('bone:arm')!.scale = [0, 1, -1];
near(
  skinAnimationPositions(source, 'skin:chain', vertices, poses).get(
    'vertex:origin',
  )!,
  [-2.5, 1, 0],
);
const invalid: {
  name: string;
  code: string;
  mutate: (s: AnimationSource) => void;
}[] = [
  {
    name: 'projective-mesh',
    code: 'ANIMATION_MATRIX',
    mutate: (s) => {
      s.skins[0].bindMatrix[3] = 1;
    },
  },
  {
    name: 'singular-mesh',
    code: 'ANIMATION_MATRIX',
    mutate: (s) => {
      s.skins[0].bindMatrix[0] = 0;
    },
  },
  {
    name: 'singular-inverse-bind',
    code: 'ANIMATION_MATRIX',
    mutate: (s) => {
      s.skins[0].bindings[0].inverseBindMatrix[5] = 0;
    },
  },
  {
    name: 'wrong-bind-pose',
    code: 'ANIMATION_BIND_POSE',
    mutate: (s) => {
      s.skins[0].bindings[1].inverseBindMatrix[13] = 0;
    },
  },
];
for (const test of invalid) {
  const value = structuredClone(source);
  test.mutate(value);
  assert.throws(
    () => parseAnimationSource(JSON.stringify(value)),
    (e) =>
      e instanceof AnimationSourceError &&
      e.diagnostics[0].code === test.code &&
      e.diagnostics[0].path.startsWith('/skins/'),
    test.name,
  );
}
// Deep chains use an iterative traversal, including a child-first source order.
const chain = Array.from({ length: 4096 }, (_, i) => ({
  id: `node:${i}`,
  parentId: i === 0 ? null : `node:${i - 1}`,
  pose: {
    translation: [1, 0, 0] as AnimationVector3,
    rotation: [0, 0, 0, 1] as [number, number, number, number],
    scale: [1, 1, 1] as AnimationVector3,
  },
}));
near(
  transformAnimationPoint(
    animationWorldMatrices(chain.reverse()).get('node:4095')!,
    [0, 0, 0],
  ),
  [4096, 0, 0],
);
const directory = await mkdtemp(path.resolve('artifacts/p47-skinning-'));
await writeFile(path.join(directory, 'offset-bind.animation.json'), original);
const reopened = parseAnimationSource(
  await readFile(path.join(directory, 'offset-bind.animation.json'), 'utf8'),
);
assert.deepEqual(
  [...skinAnimationPositions(reopened, 'skin:chain', vertices, poses)],
  [...skinAnimationPositions(source, 'skin:chain', vertices, poses)],
);
const report = {
  status: 'PASS',
  scope: 'CPU reference skinning and bind-matrix validation only',
  sourceSha256: createHash('sha256').update(original).digest('hex'),
  invalidCases: invalid.map((t) => t.name),
  deepChainNodes: chain.length,
  node: process.version,
};
await writeFile(
  path.join(directory, 'report.json'),
  JSON.stringify(report, null, 2),
);
console.log(JSON.stringify({ ...report, evidence: directory }, null, 2));

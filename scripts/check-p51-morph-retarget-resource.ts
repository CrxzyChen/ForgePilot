import assert from 'node:assert/strict';
import {
  cpSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  writeFileSync,
} from 'node:fs';
import { createHash } from 'node:crypto';
import { join, resolve } from 'node:path';
import { callImportMcp } from './fixtures/check-import-mcp-preview.ts';
import { parseAnimationMorphRetargetBinding } from '../studio/resource-validation/animation-morph-retarget-binding.ts';
import { readAnimationMorphRetargetResource, sampleAnimationMorphRetargetResource } from '../studio/animation/animation-morph-retarget-resource.ts';
import { sampleAnimationMorphWeights } from '../studio/animation/animation-morph.ts';
const base = JSON.parse(readFileSync(process.argv[2], 'utf8'));
const output = mkdtempSync(resolve('artifacts/p51-morph-retarget-resource-')),
  root = join(output, 'project');
cpSync(base.root, root, {
  recursive: true,
  filter: (p) => !p.split(/[\\/]/).some((s) => s === '.aigame' || s === '.git'),
});
const read = (p: string) => readFileSync(join(root, p), 'utf8');
const hash = (s: string) => createHash('sha256').update(s).digest('hex');
const sourcePath =
  'animations/' +
  readdirSync(join(root, 'animations')).find(
    (p) => p.endsWith('.animation.json') && p !== 'receiver.animation.json',
  );
const targetPath = 'animations/receiver.animation.json';
const donorPath =
  'animations/morphs/' +
  readdirSync(join(root, 'animations/morphs')).find(
    (p) => p.endsWith('.morph.json') && p !== 'receiver.morph.json',
  );
const receiverPath = 'animations/morphs/receiver.morph.json';
const modelPath =
  'models/' +
  readdirSync(join(root, 'models')).find((p) => p.endsWith('.model.json'));
const source = JSON.parse(read(sourcePath)),
  target = JSON.parse(read(targetPath));
const donor = JSON.parse(read(donorPath)),
  receiver = JSON.parse(read(receiverPath));
const commit = (command: string, input: Record<string, unknown>) => {
  const preview = callImportMcp<{ operations: unknown[] }>(
    root,
    command,
    input,
  );
  const proposal = callImportMcp<{ id: string; proposalHash: string }>(
    root,
    'change.propose',
    {
      summary: 'Prepare expression retarget resource admission',
      operations: preview.operations,
    },
  );
  callImportMcp(root, 'change.apply', {
    id: proposal.id,
    proposalHash: proposal.proposalHash,
  });
};
const bonePath = 'animations/retarget/expression.retarget.json';
commit('animation.retarget.preview', {
  sourcePath,
  targetPath,
  profilePath: bonePath,
  expectedSourceHash: hash(read(sourcePath)),
  expectedTargetHash: hash(read(targetPath)),
  expectedProfileHash: null,
  profile: {
    schemaVersion: '1.0.0',
    id: 'retarget:expression',
    sourceAnimationId: source.animationId,
    targetAnimationId: target.animationId,
    sourceSkeletonId: source.skeletons[0].id,
    targetSkeletonId: target.skeletons[0].id,
    mapping: source.skeletons[0].bones.map((b: { id: string }) => ({
      sourceBoneId: b.id,
      targetBoneId: b.id,
      translationScale: 1,
    })),
  },
});
const profilePath = 'animations/morph-retarget/expression.morph-retarget.json';
const reference = (sourcePath: string, morphPath: string) => ({
  sourcePath,
  morphPath,
  modelPath,
  skinId: source.skins[0].id,
  expectedSourceHash: hash(read(sourcePath)),
  expectedMorphHash: hash(read(morphPath)),
  expectedModelHash: hash(read(modelPath)),
});
commit('animation.morph.retarget.preview', {
  source: reference(sourcePath, donorPath),
  target: reference(targetPath, receiverPath),
  profilePath,
  expectedProfileHash: null,
  profile: {
    schemaVersion: '1.0.0',
    id: 'morph-retarget:expression',
    sourceMorphId: donor.id,
    targetMorphId: receiver.id,
    mapping: [
      {
        sourceTargetId: donor.targets[0].id,
        targetTargetId: receiver.targets[0].id,
        scale: -0.5,
        bias: 0.25,
      },
    ],
  },
});
const animation = {
  schemaVersion: '1.4.0',
  descriptorPath: null,
  sourcePath: targetPath,
  skinId: target.skins[0].id,
  state: {
    schemaVersion: '1.0.0',
    instanceId: 'animation-instance:retarget',
    animationId: source.animationId,
    clipId: source.clips[0].id,
    simulationTicksPerSecond: 60,
    anchorTick: 0,
    positionTick: 0,
    speed: { numerator: 1, denominator: 1 },
    playing: true,
    loop: false,
  },
  retarget: {
    sourcePath,
    sourceHash: hash(read(sourcePath)),
    targetHash: hash(read(targetPath)),
    profilePath: bonePath,
    profileHash: hash(read(bonePath)),
  },
};
const binding = {
  schemaVersion: '1.1.0',
  morphPath: receiverPath,
  morphHash: hash(read(receiverPath)),
  sourceHash: hash(read(targetPath)),
  modelHash: hash(read(modelPath)),
  weights: {},
  retarget: {
    sourcePath,
    sourceHash: hash(read(sourcePath)),
    skinId: source.skins[0].id,
    modelPath,
    modelHash: hash(read(modelPath)),
    morphPath: donorPath,
    morphHash: hash(read(donorPath)),
    profilePath,
    profileHash: hash(read(profilePath)),
  },
};
const load = (value: unknown = binding) =>
  readAnimationMorphRetargetResource(
    root,
    animation,
    target.skins[0].meshResourceId,
    value,
  );
const admitted = load();
assert.deepEqual(
  admitted.guards.map((g) => g.path).sort(),
  [
    donorPath,
    receiverPath,
    profilePath,
    sourcePath,
    targetPath,
    modelPath,
    bonePath,
    'assets/asset-manifest.json',
  ].sort(),
);
const samples = [];
for (const tick of [0, 15, 30, 60, 75]) {
  const result = sampleAnimationMorphRetargetResource(admitted, tick);
  const donorSample = sampleAnimationMorphWeights(
    donor,
    admitted.skeletal.source,
    admitted.skeletal.binding.state,
    tick,
  );
  assert.equal(result.sourceTick, donorSample.sourceTick);
  assert.equal(
    result.weights[receiver.targets[0].id],
    donorSample.weights[donor.targets[0].id] * -0.5 + 0.25,
  );
  assert.deepEqual(
    sampleAnimationMorphRetargetResource(
      load(JSON.parse(JSON.stringify(binding))),
      tick,
    ),
    result,
  );
  samples.push(result);
}
const overridden = load({
  ...binding,
  weights: { [receiver.targets[0].id]: -0.8 },
});
assert.equal(
  sampleAnimationMorphRetargetResource(overridden, 30).weights[
    receiver.targets[0].id
  ],
  -0.8,
);
assert.throws(
  () =>
    load({
      ...binding,
      retarget: { ...binding.retarget, sourcePath: targetPath },
    }),
  /DRIVER/,
);
assert.throws(() =>
  parseAnimationMorphRetargetBinding({ ...binding, unexpected: true }),
);
assert.throws(() =>
  parseAnimationMorphRetargetBinding({
    ...binding,
    retarget: {
      ...binding.retarget,
      sourcePath: 'animations/../escape.animation.json',
    },
  }),
);
for (const path of [
  donorPath,
  receiverPath,
  profilePath,
  sourcePath,
  targetPath,
  modelPath,
  bonePath,
]) {
  const original = read(path);
  writeFileSync(join(root, path), original + '\n');
  assert.throws(() => load());
  writeFileSync(join(root, path), original);
}
writeFileSync(
  join(output, 'fixture.json'),
  JSON.stringify({ root, animation, binding, samples }, null, 2),
);
writeFileSync(
  join(output, 'result.json'),
  JSON.stringify(
    {
      root,
      passed: true,
      guardCount: admitted.guards.length,
      samples: samples.length,
      scope:
        'Binding/resource admission and shared sampling only. Scene schema, host capture and renderers remain pending.',
    },
    null,
    2,
  ),
);
console.log(`PASS expression retarget resource: ${output}`);

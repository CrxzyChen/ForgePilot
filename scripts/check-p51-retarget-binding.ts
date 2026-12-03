import assert from 'node:assert/strict';
import { parseRetargetBinding } from '../studio/animation/animation-retarget-binding-parser.ts';
import { readFileSync, writeFileSync, mkdirSync, mkdtempSync } from 'node:fs';
import { join, dirname, resolve } from 'node:path';
import { animationRetargetResources } from '../studio/animation/animation-retarget-resources.ts';
import { createHash } from 'node:crypto';
import { animationIdentity, animationWorldMatrices, invertAnimationMatrix } from '../studio/engine-math/animation-math.ts';
import { parseAnimationSource } from '../studio/resource-validation/animation-source.ts';
import { parseAnimationRetargetBinding, resolveAnimationRetargetBinding, sampleAnimationRetargetBinding } from '../studio/animation/animation-retarget-binding.ts';
import { type AnimationRetargetBinding } from '../studio/contracts/animation-bindings.ts';
const base = JSON.parse(readFileSync(process.argv[2], 'utf8'));
const source = parseAnimationSource(
  readFileSync(join(base.root, base.args.sourcePath), 'utf8'),
);
const target = parseAnimationSource(
  readFileSync(join(base.root, base.args.targetPath), 'utf8'),
);
const world = animationWorldMatrices(target.skeletons[0].bones);
target.skins.push({
  id: 'skin:tall',
  skeletonId: target.skeletons[0].id,
  meshResourceId: 'mesh:tall',
  meshPartId: 'part:body',
  bindMatrix: animationIdentity(),
  bindings: target.skeletons[0].bones.map((b) => ({
    boneId: b.id,
    inverseBindMatrix: invertAnimationMatrix(world.get(b.id)!),
  })),
  vertices: [
    {
      vertexId: 'vertex:tip',
      influences: [{ boneId: 'bone:hand', weight: 1 }],
    },
  ],
});
const targetText = JSON.stringify(target),
  sourceText = JSON.stringify(source);
const profileText = readFileSync(
  join(base.root, base.args.profilePath),
  'utf8',
);
const files = new Map<string, { source: string; hash: string }>();
for (const [path, text] of [
  [base.args.sourcePath, sourceText],
  [base.args.targetPath, targetText],
  [base.args.profilePath, profileText],
])
  files.set(path, {
    source: text,
    hash: createHash('sha256').update(text).digest('hex'),
  });
const read = (path: string) => files.get(path) ?? null;
const binding: AnimationRetargetBinding = {
  schemaVersion: '1.4.0',
  descriptorPath: null,
  sourcePath: base.args.targetPath,
  skinId: 'skin:tall',
  retarget: {
    sourcePath: base.args.sourcePath,
    sourceHash: files.get(base.args.sourcePath)!.hash,
    targetHash: files.get(base.args.targetPath)!.hash,
    profilePath: base.args.profilePath,
    profileHash: files.get(base.args.profilePath)!.hash,
  },
  state: {
    schemaVersion: '1.0.0',
    instanceId: 'animation-instance:tall',
    animationId: source.animationId,
    clipId: 'clip:reach',
    simulationTicksPerSecond: 60,
    anchorTick: 10,
    positionTick: 0,
    speed: { numerator: 3, denominator: 2 },
    playing: true,
    loop: false,
  },
};
const resource = resolveAnimationRetargetBinding(binding, 'mesh:tall', read);
assert.deepEqual(parseRetargetBinding(binding), parseAnimationRetargetBinding(binding));
for (const invalid of [
  { ...binding, extra: true },
  { ...binding, skinId: 'mesh:wrong' },
  { ...binding, sourcePath: 'animations/../bad.animation.json' },
  { ...binding, retarget: { ...binding.retarget, sourceHash: 'bad' } },
  { ...binding, state: { ...binding.state, simulationTicksPerSecond: 0 } },
]) {
  assert.throws(() => parseRetargetBinding(invalid));
  assert.throws(() => parseAnimationRetargetBinding(invalid));
}
const sample = sampleAnimationRetargetBinding(resource, 30);
assert.equal(sample.sourceTick, 15);
assert.equal(
  sample.poses.find((p) => p.id === 'bone:hips')!.pose.translation[0],
  1,
);
assert(!sample.poses.some((p) => p.id === 'bone:root'));
assert.deepEqual(
  sampleAnimationRetargetBinding(
    resolveAnimationRetargetBinding(
      JSON.parse(JSON.stringify(binding)),
      'mesh:tall',
      read,
    ),
    30,
  ),
  sample,
);
const paused = structuredClone(binding);
paused.state = {
  ...paused.state,
  anchorTick: 30,
  positionTick: 15,
  playing: false,
};
const pausedResource = resolveAnimationRetargetBinding(
  paused,
  'mesh:tall',
  read,
);
assert.deepEqual(sampleAnimationRetargetBinding(pausedResource, 1000), sample);
const resumed = structuredClone(paused);
resumed.state = {
  ...resumed.state,
  anchorTick: 1000,
  playing: true,
  speed: { numerator: 1, denominator: 1 },
};
const resumedResource = resolveAnimationRetargetBinding(
  resumed,
  'mesh:tall',
  read,
);
assert.equal(
  sampleAnimationRetargetBinding(resumedResource, 1030).sourceTick,
  30,
);
resumedResource.binding.state.loop = true;
assert.equal(
  sampleAnimationRetargetBinding(resumedResource, 1030).sourceTick,
  0,
);
assert.equal(binding.state.anchorTick, 10);
assert.throws(() => sampleAnimationRetargetBinding(resource, 9), /anchor/);
for (const name of ['sourceHash', 'targetHash', 'profileHash']) {
  const stale = structuredClone(binding);
  Object.assign(stale.retarget, { [name]: '0'.repeat(64) });
  assert.throws(
    () => resolveAnimationRetargetBinding(stale, 'mesh:tall', read),
    /STALE/,
  );
}
assert.throws(
  () => resolveAnimationRetargetBinding(binding, 'mesh:wrong', read),
  /SKIN/,
);
assert.throws(
  () =>
    resolveAnimationRetargetBinding(
      { ...binding, skinId: 'skin:missing' },
      'mesh:tall',
      read,
    ),
  /SKIN/,
);
assert.throws(
  () =>
    resolveAnimationRetargetBinding(
      {
        ...binding,
        state: { ...binding.state, animationId: target.animationId },
      },
      'mesh:tall',
      read,
    ),
  /ANIMATION/,
);
for (const sourcePath of [
  'animations/../target.animation.json',
  'animations//target.animation.json',
])
  assert.throws(
    () => parseAnimationRetargetBinding({ ...binding, sourcePath }),
    /PATH/,
  );
assert.throws(
  () => parseAnimationRetargetBinding({ ...binding, extra: true }),
  /INVALID/,
);
const root = mkdtempSync(resolve('artifacts/p51-retarget-binding-'));
for (const [path, file] of files) {
  mkdirSync(dirname(join(root, path)), { recursive: true });
  writeFileSync(join(root, path), file.source);
}
const component = {
  type: 'render:mesh3d',
  data: { mesh: 'mesh:tall', animation: binding },
};
const documents = [
  {
    objects: [
      {
        components: [
          component,
          { ...component, data: { ...component.data, animation: paused } },
        ],
      },
    ],
  },
];
const captured = animationRetargetResources(root, documents);
assert.equal(Object.keys(captured.resources).length, 1);
assert.equal(Object.keys(captured.revisions).length, 3);
assert(!('binding' in captured.resources[binding.retarget.profilePath]));
assert.deepEqual(
  sampleAnimationRetargetBinding(
    { ...captured.resources[binding.retarget.profilePath], binding },
    30,
  ),
  sample,
);
const wrongMesh = structuredClone(documents);
wrongMesh[0].objects[0].components[1].data.mesh = 'mesh:wrong';
assert.throws(() => animationRetargetResources(root, wrongMesh), /SKIN/);
const conflict = structuredClone(documents);
conflict[0].objects[0].components[1].data.animation.retarget.sourceHash =
  '0'.repeat(64);
assert.throws(() => animationRetargetResources(root, conflict), /STALE/);
assert.deepEqual(
  animationRetargetResources(root, [
    { objects: [{ enabled: false, components: [component] }] },
  ]),
  { resources: {}, revisions: {} },
);
writeFileSync(join(root, binding.sourcePath), targetText + '\n');
assert.throws(() => animationRetargetResources(root, documents), /STALE/);
assert.deepEqual(
  sampleAnimationRetargetBinding(
    { ...captured.resources[binding.retarget.profilePath], binding },
    30,
  ),
  sample,
);
writeFileSync(join(root, binding.sourcePath), targetText);
writeFileSync(
  join(root, binding.retarget.profilePath),
  ' '.repeat(256 * 1024 + 1),
);
assert.throws(() => animationRetargetResources(root, documents), /BUDGET/);
writeFileSync(join(root, binding.retarget.profilePath), profileText);
writeFileSync(
  join(root, 'result.json'),
  JSON.stringify(
    {
      status: 'passed',
      binding,
      revisions: captured.revisions,
      sample,
      checks: [
        'deduplicated-resource-capture',
        'per-instance-state',
        'stale-rejection',
        'wrong-mesh-rejection',
        'disabled-skip',
        'immutable-captured-bytes',
        'bounded-file-read',
      ],
    },
    null,
    2,
  ) + '\n',
);
console.log(root);
console.log(
  'PASS retarget binding: donor clock, target skin, pause/speed/seek/loop, JSON replay, independent state and revision/path rejection',
);

import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import {
  cpSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  writeFileSync,
} from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { callImportMcp } from './fixtures/check-import-mcp-preview.ts';
import { animationQueries } from '../studio/commands/domains/animation-queries.ts';
import { parseAnimationSource } from '../studio/resource-validation/animation-source.ts';
import { parseAnimationRetargetProfile } from '../studio/animation/animation-retarget-parser.ts';
import { sampleRetargetedAnimationClip, type AnimationRetargetProfile } from '../studio/animation/animation-retarget-profile.ts';
import { animationWorldMatrices } from '../studio/engine-math/animation-math.ts';
import type { AnimationPose, AnimationSource } from '../studio/contracts/animation-source.ts';
const pose = (y = 0): AnimationPose => ({
  translation: [0, y, 0],
  rotation: [0, 0, 0, 1],
  scale: [1, 1, 1],
});
const raw: AnimationSource = {
  schemaVersion: '1.0.0',
  animationId: 'animation:walk',
  ticksPerSecond: 30,
  nodes: [],
  skins: [],
  skeletons: [
    {
      id: 'skeleton:small',
      bones: [
        { id: 'bone:root', parentId: null, pose: pose() },
        { id: 'bone:arm', parentId: 'bone:root', pose: pose(1) },
        { id: 'bone:tip', parentId: 'bone:arm', pose: pose(1) },
      ],
    },
  ],
  clips: [
    {
      id: 'clip:reach',
      durationTicks: 30,
      tracks: [
        {
          id: 'track:root',
          target: { kind: 'bone', id: 'bone:root' },
          path: 'translation',
          interpolation: 'LINEAR',
          keys: [
            { id: 'key:root-start', tick: 0, value: [0, 0, 0] },
            { id: 'key:root-end', tick: 30, value: [1, 0, 0] },
          ],
        },
        {
          id: 'track:arm',
          target: { kind: 'bone', id: 'bone:arm' },
          path: 'rotation',
          interpolation: 'LINEAR',
          keys: [
            { id: 'key:arm-start', tick: 0, value: [0, 0, 0, 1] },
            {
              id: 'key:arm-end',
              tick: 30,
              value: [0, 0, Math.SQRT1_2, Math.SQRT1_2],
            },
          ],
        },
      ],
    },
  ],
};
const source = parseAnimationSource(JSON.stringify(raw));
const target = parseAnimationSource(
  JSON.stringify({
    ...raw,
    animationId: 'animation:tall',
    clips: [],
    skeletons: [
      {
        id: 'skeleton:tall',
        bones: [
          { id: 'bone:hips', parentId: null, pose: pose() },
          { id: 'bone:upper', parentId: 'bone:hips', pose: pose(2) },
          { id: 'bone:hand', parentId: 'bone:upper', pose: pose(3) },
        ],
      },
    ],
  }),
);
const definition: AnimationRetargetProfile = {
  schemaVersion: '1.0.0',
  id: 'retarget:reach-tall',
  sourceAnimationId: source.animationId,
  targetAnimationId: target.animationId,
  sourceSkeletonId: 'skeleton:small',
  targetSkeletonId: 'skeleton:tall',
  mapping: source.skeletons[0].bones.map((b, i) => ({
    sourceBoneId: b.id,
    targetBoneId: target.skeletons[0].bones[i].id,
    translationScale: i === 0 ? 2 : 0,
  })),
};
const profile = parseAnimationRetargetProfile(
  JSON.stringify(definition),
  source,
  target,
);
const initial = JSON.stringify({ source, target, profile });
const sample = (tick: number, frequency = 60, loop = false) =>
  sampleRetargetedAnimationClip(
    source,
    target,
    profile,
    'clip:reach',
    tick,
    frequency,
    loop,
  );
// Independent analytic expectations across the clip, including fractional source ticks.
for (let tick = 0; tick <= 60; tick++) {
  const output = sample(tick);
  const world = animationWorldMatrices(
    target.skeletons[0].bones,
    new Map(output.poses.map((p) => [p.id, p.pose])),
  );
  const angle = ((tick / 60) * Math.PI) / 2;
  const expected = [
    tick / 30 - 3 * Math.sin(angle),
    2 + 3 * Math.cos(angle),
    0,
  ];
  world
    .get('bone:hand')!
    .slice(12, 15)
    .forEach((v, i) => assert(Math.abs(v - expected[i]) < 1e-8));
  assert.deepEqual(
    output.poses.find((p) => p.id === 'bone:upper')!.pose.translation,
    [0, 2, 0],
  );
}
assert.deepEqual(sample(60, 60, true), sample(0));
assert.deepEqual(sample(90, 60, true), sample(30));
assert.deepEqual(sample(999), sample(60));
assert.deepEqual(sample(15, 30), sample(30, 60));
const reopened = JSON.parse(initial);
assert.deepEqual(
  sampleRetargetedAnimationClip(
    parseAnimationSource(JSON.stringify(reopened.source)),
    parseAnimationSource(JSON.stringify(reopened.target)),
    parseAnimationRetargetProfile(
      JSON.stringify(reopened.profile),
      reopened.source,
      reopened.target,
    ),
    'clip:reach',
    17,
    60,
  ),
  sample(17),
);
assert.equal(JSON.stringify({ source, target, profile }), initial);
// Preserve source discontinuities instead of interpolating baked poses across them.
const stepped = structuredClone(source);
stepped.clips[0].tracks[1].interpolation = 'STEP';
const stepSample = (tick: number) =>
  sampleRetargetedAnimationClip(
    stepped,
    target,
    profile,
    'clip:reach',
    tick,
    60,
  );
assert.deepEqual(
  stepSample(59).poses.find((p) => p.id === 'bone:upper')!.pose.rotation,
  [0, 0, 0, 1],
);
assert(
  Math.abs(
    stepSample(60).poses.find((p) => p.id === 'bone:upper')!.pose.rotation[2] -
      Math.SQRT1_2,
  ) < 1e-8,
);
// Source cubic translation with zero tangents has an analytic smoothstep trajectory.
const cubic = structuredClone(source);
const track = cubic.clips[0].tracks[0];
track.interpolation = 'CUBICSPLINE';
track.keys.forEach((k) => {
  k.inTangent = [0, 0, 0];
  k.outTangent = [0, 0, 0];
});
const cubicPose = sampleRetargetedAnimationClip(
  cubic,
  target,
  profile,
  'clip:reach',
  15,
  60,
);
assert.equal(
  cubicPose.poses.find((p) => p.id === 'bone:hips')!.pose.translation[0],
  0.3125,
);
for (const patch of [
  { schemaVersion: '9.0.0' },
  { extra: true },
  { sourceAnimationId: 'animation:other' },
  { targetSkeletonId: 'skeleton:missing' },
  { mapping: [] },
  { mapping: [definition.mapping[0], definition.mapping[0]] },
  { mapping: [{ ...definition.mapping[0], targetBoneId: 'bone:missing' }] },
  { mapping: [{ ...definition.mapping[0], translationScale: -1 }] },
])
  assert.throws(
    () =>
      parseAnimationRetargetProfile(
        JSON.stringify({ ...definition, ...patch }),
        source,
        target,
      ),
    /ANIMATION_RETARGET/,
  );
assert.throws(() => sample(-1), /tick/i);
assert.throws(() => sample(1, 0), /frequency/i);
assert.throws(
  () =>
    parseAnimationRetargetProfile(' '.repeat(256 * 1024 + 1), source, target),
  /256 KiB/,
);
const files = new Map<string, { path: string; source: string; hash: string }>(
  (
    [
      ['animations/source.animation.json', source],
      ['animations/target.animation.json', target],
      ['animations/retarget/tall.retarget.json', profile],
    ] as const
  ).map(([path, value]) => {
    const text = JSON.stringify(value);
    return [
      path,
      {
        path,
        source: text,
        hash: createHash('sha256').update(text).digest('hex'),
      },
    ] as const;
  }),
);
const args = {
  sourcePath: 'animations/source.animation.json',
  targetPath: 'animations/target.animation.json',
  profilePath: 'animations/retarget/tall.retarget.json',
  expectedSourceHash: files.get('animations/source.animation.json')!.hash,
  expectedTargetHash: files.get('animations/target.animation.json')!.hash,
  expectedProfileHash: files.get('animations/retarget/tall.retarget.json')!
    .hash,
  clipId: 'clip:reach',
  simulationTick: 17,
  simulationTicksPerSecond: 60,
  loop: false,
};
const read = (path: string) => files.get(path) ?? null;
const commandResult = animationQueries.execute(
  'animation.retarget.sample',
  args,
  { read: read },
) as { sample: unknown };
assert.deepEqual(commandResult.sample, sample(17));
for (const field of [
  'expectedSourceHash',
  'expectedTargetHash',
  'expectedProfileHash',
])
  assert.throws(
    () =>
      animationQueries.execute(
        'animation.retarget.sample',
        { ...args, [field]: '0'.repeat(64) },
        { read: read },
      ),
    /ANIMATION_RETARGET_STALE/,
  );
assert.throws(
  () =>
    animationQueries.execute(
      'animation.retarget.sample',
      { ...args, profilePath: 'animations/retarget/../tall.retarget.json' },
      { read: read },
    ),
  /ANIMATION_ARGUMENT/,
);
assert.throws(
  () =>
    animationQueries.execute(
      'animation.retarget.sample',
      { ...args, extra: true },
      { read: read },
    ),
  /ANIMATION_ARGUMENT/,
);
assert.throws(
  () =>
    animationQueries.execute('animation.retarget.sample', args, {
      read: () => null,
    }),
  /ANIMATION_RETARGET_STALE/,
);
if (process.argv[2]) {
  const base = JSON.parse(readFileSync(process.argv[2], 'utf8')) as {
    root: string;
  };
  const evidence = mkdtempSync(resolve('artifacts/p51-retarget-profile-'));
  const root = join(evidence, 'project');
  cpSync(base.root, root, {
    recursive: true,
    filter: (p) =>
      !p.split(/[\\/]/).some((s) => s === '.aigame' || s === '.git'),
  });
  // Synthetic test resources only; application writes will use ChangeSet authoring.
  for (const file of files.values()) {
    const path = join(root, file.path);
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, file.source);
  }
  const response = callImportMcp(root, 'animation.retarget.sample', args);
  assert.deepEqual(response, commandResult);
  for (const field of [
    'expectedSourceHash',
    'expectedTargetHash',
    'expectedProfileHash',
  ]) {
    const failure = callImportMcp(
      root,
      'animation.retarget.sample',
      { ...args, [field]: '0'.repeat(64) },
      { expectError: true },
    );
    assert.match(JSON.stringify(failure), /ANIMATION_RETARGET_STALE/);
  }
  for (const file of files.values())
    assert.equal(readFileSync(join(root, file.path), 'utf8'), file.source);
  writeFileSync(
    join(evidence, 'result.json'),
    JSON.stringify(
      {
        status: 'passed',
        root,
        args,
        response,
        checks: [
          'analytic-61-frames',
          'step-cubic',
          'json-replay',
          'real-mcp-parity',
          'three-resource-stale-rejection',
          'read-only',
        ],
      },
      null,
      2,
    ) + '\n',
  );
  console.log(evidence);
}
console.log(
  'PASS retarget profile: analytic 61-frame different-proportion motion, fractional ticks, loop/clamp, STEP/cubic preservation, JSON replay, strict references and budgets',
);

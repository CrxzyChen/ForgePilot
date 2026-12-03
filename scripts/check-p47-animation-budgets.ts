import assert from 'node:assert/strict';
import { readFileSync, mkdtempSync, writeFileSync } from 'node:fs';
import { resolve, join } from 'node:path';
import { cpus, totalmem, platform, release } from 'node:os';
import { parseAnimationSource, ANIMATION_SOURCE_LIMITS } from '../studio/resource-validation/animation-source.ts';
import { AnimationSourceError, type AnimationSource } from '../studio/contracts/animation-source.ts';
import { parseAnimationInstance, sampleAnimationInstance } from '../studio/animation/animation-instance.ts';
const source = parseAnimationSource(
  readFileSync(
    'tests/fixtures/animation/analytic-chain.animation.json',
    'utf8',
  ),
);
const cases: { name: string; mutate: (s: AnimationSource) => void }[] = [
  {
    name: 'unsupported-channel',
    mutate: (s) => Reflect.set(s.clips[0].tracks[0], 'path', 'weights'),
  },
  {
    name: 'unsupported-interpolation',
    mutate: (s) => Reflect.set(s.clips[0].tracks[0], 'interpolation', 'BEZIER'),
  },
  {
    name: 'nine-influences',
    mutate: (s) => {
      s.skins[0].vertices[0].influences = Array.from({ length: 9 }, () => ({
        boneId: 'bone:root',
        weight: 1 / 9,
      }));
    },
  },
  {
    name: 'too-many-keys',
    mutate: (s) => {
      s.clips[0].tracks[0].keys = Array.from(
        { length: 65537 },
        () => s.clips[0].tracks[0].keys[0],
      );
    },
  },
  {
    name: 'too-many-nodes',
    mutate: (s) => {
      s.nodes = Array.from({ length: 4097 }, () => s.nodes[0]);
    },
  },
  {
    name: 'too-many-bones',
    mutate: (s) => {
      s.skeletons[0].bones = Array.from(
        { length: 1025 },
        () => s.skeletons[0].bones[0],
      );
    },
  },
  {
    name: 'invalid-frequency',
    mutate: (s) => {
      s.ticksPerSecond = 48001;
    },
  },
  {
    name: 'nonfinite-number',
    mutate: (s) => {
      s.nodes[0].pose.translation[0] = Infinity;
    },
  },
  {
    name: 'out-of-range-number',
    mutate: (s) => {
      s.nodes[0].pose.translation[0] = 1e13;
    },
  },
];
for (const test of cases) {
  const value = structuredClone(source);
  test.mutate(value);
  assert.throws(
    () => parseAnimationSource(JSON.stringify(value)),
    (e) =>
      e instanceof AnimationSourceError &&
      e.diagnostics[0].code === 'ANIMATION_SHAPE' &&
      e.diagnostics[0].path !== '/',
    test.name,
  );
}
assert.throws(
  () => parseAnimationSource(' '.repeat(ANIMATION_SOURCE_LIMITS.bytes + 1)),
  (e) =>
    e instanceof AnimationSourceError &&
    e.diagnostics[0].code === 'ANIMATION_BUDGET',
);
const paused = parseAnimationInstance(
  JSON.stringify({
    schemaVersion: '1.0.0',
    instanceId: 'animation-instance:paused',
    animationId: source.animationId,
    clipId: 'clip:exercise',
    simulationTicksPerSecond: 60,
    anchorTick: 0,
    positionTick: 30,
    speed: { numerator: 16, denominator: 1 },
    playing: false,
    loop: true,
  }),
  source,
);
assert.deepEqual(
  sampleAnimationInstance(source, paused, Number.MAX_SAFE_INTEGER),
  sampleAnimationInstance(source, paused, 0),
);
const zero = {
  ...paused,
  playing: true,
  speed: { numerator: 0, denominator: 1 },
};
assert.deepEqual(
  sampleAnimationInstance(source, zero, Number.MAX_SAFE_INTEGER),
  sampleAnimationInstance(source, zero, 0),
);
const directory = mkdtempSync(resolve('artifacts/p47-budgets-'));
const expectBudget = (value: AnimationSource, path: string) =>
  assert.throws(
    () => parseAnimationSource(JSON.stringify(value)),
    (error) =>
      error instanceof AnimationSourceError &&
      error.diagnostics[0].code === 'ANIMATION_BUDGET' &&
      error.diagnostics[0].path === path,
  );
{
  const value = structuredClone(source);
  const bones = Array.from({ length: 1024 }, () => value.skeletons[0].bones[0]);
  value.skeletons = Array.from({ length: 17 }, () => ({
    id: 'skeleton:budget',
    bones,
  }));
  expectBudget(value, '/skeletons');
}
{
  const value = structuredClone(source);
  const keys = Array.from({ length: 62501 }, () => ({
    id: 'k:a',
    tick: 0,
    value: [0, 0, 0] as [number, number, number],
  }));
  value.clips[0].tracks = Array.from({ length: 16 }, () => ({
    ...value.clips[0].tracks[0],
    keys,
  }));
  expectBudget(value, '/clips');
}
{
  const value = structuredClone(source);
  const vertices = Array.from({ length: 62501 }, () => ({
    vertexId: 'v:a',
    influences: [{ boneId: 'b:a', weight: 1 }],
  }));
  value.skins = Array.from({ length: 16 }, () => ({
    ...value.skins[0],
    vertices,
  }));
  expectBudget(value, '/skins');
}
const deep = structuredClone(source);
deep.skins = [];
deep.clips = [];
deep.skeletons = [];
deep.nodes = Array.from({ length: 4096 }, (_, index) => ({
  id: `node:n${index}`,
  parentId: index === 0 ? null : `node:n${index - 1}`,
  pose: structuredClone(source.nodes[0].pose),
}));
deep.nodes.reverse();
assert.equal(parseAnimationSource(JSON.stringify(deep)).nodes.length, 4096);
deep.nodes[deep.nodes.length - 1].parentId = deep.nodes[0].id;
assert.throws(
  () => parseAnimationSource(JSON.stringify(deep)),
  (e) =>
    e instanceof AnimationSourceError &&
    e.diagnostics[0].code === 'ANIMATION_CYCLE',
);
writeFileSync(
  join(directory, 'report.json'),
  JSON.stringify(
    {
      status: 'PASS',
      cases: cases.map((t) => t.name),
      sourceBytes: ANIMATION_SOURCE_LIMITS.bytes,
      pausedSafeIntegerBoundary: true,
      aggregateBudgets: ['bones', 'keys', 'vertices'],
      reversedHierarchyNodes: 4096,
      environment: {
        node: process.version,
        platform: platform(),
        release: release(),
        cpu: cpus()[0]?.model,
        logicalCpus: cpus().length,
        totalMemoryBytes: totalmem(),
      },
      scope:
        'Protocol admission and paused-time correctness; not GPU performance',
    },
    null,
    2,
  ),
);
console.log(`PASS animation budgets and paused time boundary: ${directory}`);

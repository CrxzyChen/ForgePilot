import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { createHash } from 'node:crypto';
import { sampleAnimationLod, animationLodSchedule, selectAnimationLod, type AnimationLodPolicy } from '../studio/animation/animation-lod.ts';
import { controlAnimationInstance, sampleAnimationInstance } from '../studio/animation/animation-instance.ts';
import { callImportMcp } from './fixtures/check-import-mcp-preview.ts';
const f = JSON.parse(readFileSync(process.argv[2], 'utf8'));
const policy: AnimationLodPolicy = {
  schemaVersion: '1.0.0',
  id: 'animation-lod:distance',
  levels: [
    { id: 'lod-level:near', minimumDistance: 0, sampleEveryTicks: 1 },
    { id: 'lod-level:mid', minimumDistance: 10, sampleEveryTicks: 4 },
    { id: 'lod-level:far', minimumDistance: 30, sampleEveryTicks: 8 },
  ],
};
const before = JSON.stringify(f),
  state = f.states[0];
const nativeCases: unknown[] = [];
for (const [distance, interval] of [
  [0, 1],
  [9.999, 1],
  [10, 4],
  [29.99, 4],
  [30, 8],
  [1000, 8],
])
  assert.equal(selectAnimationLod(policy, distance).sampleEveryTicks, interval);
for (let tick = 0; tick <= 121; tick++)
  for (const distance of [0, 10, 30]) {
    const result = sampleAnimationLod(f.source, state, tick, policy, distance),
      interval = selectAnimationLod(policy, distance).sampleEveryTicks;
    assert.equal(
      result.sampledSimulationTick,
      Math.floor(tick / interval) * interval,
    );
    assert.deepEqual(
      result.sample,
      sampleAnimationInstance(f.source, state, result.sampledSimulationTick),
    );
    assert.equal(
      result.exactSourceTick,
      sampleAnimationInstance(f.source, state, tick).sourceTick,
    );
    assert(result.heldTicks >= 0 && result.heldTicks < interval);
    nativeCases.push({
      state,
      tick,
      distance,
      schedule: animationLodSchedule(state, tick, policy, distance),
      poses: result.sample.poses,
    });
    assert.deepEqual(
      sampleAnimationLod(
        f.source,
        JSON.parse(JSON.stringify(state)),
        tick,
        JSON.parse(JSON.stringify(policy)),
        distance,
      ),
      result,
    );
  }
const delayed = sampleAnimationLod(f.source, state, 7, policy, 10);
assert(Math.abs(delayed.errorReport.translation.error - 3 / 60) < 1e-10);
assert(delayed.errorReport.worldOrigin.error > 0);
assert.equal(sampleAnimationLod(f.source, state, 7, policy, 0).heldTicks, 0);
for (const control of [
  { kind: 'pause' },
  { kind: 'seek', positionTick: 13 },
  { kind: 'speed', numerator: 0, denominator: 1 },
] as const) {
  const changed = controlAnimationInstance(f.source, state, 7, control);
  const result = sampleAnimationLod(f.source, changed, 7, policy, 30);
  for (const tick of [7, 8, 11, 15, 31, 67]) {
    nativeCases.push({
      state: changed,
      tick,
      distance: 30,
      schedule: animationLodSchedule(changed, tick, policy, 30),
      poses: sampleAnimationLod(f.source, changed, tick, policy, 30).sample
        .poses,
    });
  }
  assert.deepEqual(
    result.sample,
    sampleAnimationInstance(f.source, changed, 7),
  );
  if (control.kind !== 'seek')
    assert.equal(
      sampleAnimationLod(f.source, changed, 11, policy, 30).heldTicks,
      0,
    );
}
assert.throws(
  () =>
    sampleAnimationLod(f.source, { ...state, anchorTick: 10 }, 9, policy, 30),
  /anchor/,
);
const invalidPolicies = [
  { ...policy, id: 'animation-lod:INVALID' },
  { ...policy, levels: [...policy.levels].reverse() },
  {
    ...policy,
    levels: [
      policy.levels[0],
      { ...policy.levels[1], id: policy.levels[0].id },
    ],
  },
  {
    ...policy,
    levels: [policy.levels[0], { ...policy.levels[1], sampleEveryTicks: 0 }],
  },
];
for (const invalid of invalidPolicies)
  assert.throws(() => selectAnimationLod(invalid, 10), /POLICY/);
assert.equal(JSON.stringify(f), before);
const evidence = mkdtempSync(resolve('artifacts/p52-animation-lod-'));
writeFileSync(
  join(evidence, 'native-fixture.json'),
  JSON.stringify({
    source: f.source,
    policy,
    cases: nativeCases,
    invalidPolicies,
  }),
);
const batchResult = JSON.parse(
  readFileSync(join(resolve(process.argv[2], '..'), 'result.json'), 'utf8'),
);
const root = batchResult.root;
const { readdirSync } = await import('node:fs');
const candidates = readdirSync(join(root, 'animations')).filter(
  (name) =>
    name.endsWith('.animation.json') &&
    JSON.parse(readFileSync(join(root, 'animations', name), 'utf8'))
      .animationId === f.source.animationId,
);
assert.equal(candidates.length, 1);
const sourcePath = 'animations/' + candidates[0];
const sourceText = readFileSync(join(root, sourcePath), 'utf8');
const args = {
  path: sourcePath,
  expectedSourceHash: createHash('sha256').update(sourceText).digest('hex'),
  state,
  tick: 7,
  policy,
  distance: 10,
};
const actual = callImportMcp<Record<string, unknown>>(
  root,
  'animation.lod.sample',
  args,
);
assert.deepEqual(actual.sample, delayed.sample);
assert.deepEqual(actual.errorReport, delayed.errorReport);
callImportMcp(
  root,
  'animation.lod.sample',
  { ...args, expectedSourceHash: '0'.repeat(64) },
  { expectError: true },
);
callImportMcp(
  root,
  'animation.lod.sample',
  {
    ...args,
    policy: { ...policy, levels: [policy.levels[0], policy.levels[0]] },
  },
  { expectError: true },
);
assert.equal(readFileSync(join(root, sourcePath), 'utf8'), sourceText);
writeFileSync(
  join(evidence, 'result.json'),
  JSON.stringify(
    {
      passed: true,
      cases: 366,
      policy,
      delayed,
      boundaries: true,
      controls: true,
      serialization: true,
      mcpParity: true,
      staleAndInvalidRejected: true,
    },
    null,
    2,
  ),
);
console.log(
  'PASS visual LOD tiers, anchored clocks, controls, error report and real MCP: ' +
    evidence,
);

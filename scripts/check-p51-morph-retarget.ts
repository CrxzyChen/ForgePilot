import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { resolve, join } from 'node:path';
import { retargetAnimationMorphWeights, type AnimationMorphRetargetProfile } from '../studio/animation/animation-morph-retarget.ts';
const target = (id: string, weight: number) => ({
  id: `morph-target:${id}`,
  name: id,
  defaultWeight: weight,
  deltas: [],
});
const source = {
  id: 'morph-set:donor',
  targets: [target('smile', 0.2), target('blink', 0.1)],
};
const destination = {
  id: 'morph-set:receiver',
  targets: [
    target('left', 0.3),
    target('right', 0.4),
    target('lid', 0),
    target('jaw', -0.15),
  ],
};
const profile: AnimationMorphRetargetProfile = {
  schemaVersion: '1.0.0',
  id: 'morph-retarget:expression',
  sourceMorphId: source.id,
  targetMorphId: destination.id,
  mapping: [
    {
      sourceTargetId: 'morph-target:smile',
      targetTargetId: 'morph-target:left',
      scale: 1,
      bias: 0,
    },
    {
      sourceTargetId: 'morph-target:smile',
      targetTargetId: 'morph-target:right',
      scale: 0.75,
      bias: 0.1,
    },
    {
      sourceTargetId: 'morph-target:blink',
      targetTargetId: 'morph-target:lid',
      scale: -1,
      bias: 1,
    },
  ],
};
const inputs: Record<string, number>[] = [{}, { 'morph-target:blink': 0.7 }];
for (let i = 0; i <= 64; i++)
  inputs.push({
    'morph-target:smile': (i - 32) / 16,
    'morph-target:blink': i / 32,
  });
const before = JSON.stringify({ source, destination, profile, inputs });
const samples = inputs.map((weights) => {
  const smile = weights['morph-target:smile'] ?? 0.2,
    blink = weights['morph-target:blink'] ?? 0.1;
  const expected = {
    'morph-target:left': smile,
    'morph-target:right': smile * 0.75 + 0.1,
    'morph-target:lid': 1 - blink,
    'morph-target:jaw': -0.15,
  };
  assert.deepEqual(
    retargetAnimationMorphWeights(source, destination, weights, profile),
    expected,
  );
  // Serialization and table order cannot alter semantic mapping.
  const reversed = { ...profile, mapping: [...profile.mapping].reverse() };
  assert.deepEqual(
    retargetAnimationMorphWeights(
      { ...source, targets: [...source.targets].reverse() },
      { ...destination, targets: [...destination.targets].reverse() },
      weights,
      JSON.parse(JSON.stringify(reversed)),
    ),
    expected,
  );
  return { weights, expected };
});
assert.equal(JSON.stringify({ source, destination, profile, inputs }), before);
const invalid: AnimationMorphRetargetProfile[] = [
  { ...profile, sourceMorphId: 'morph-set:missing' },
  { ...profile, targetMorphId: 'morph-set:missing' },
  { ...profile, mapping: [] },
  { ...profile, mapping: [...profile.mapping, profile.mapping[0]] },
  {
    ...profile,
    mapping: [
      { ...profile.mapping[0], sourceTargetId: 'morph-target:unknown' },
    ],
  },
  {
    ...profile,
    mapping: [
      { ...profile.mapping[0], targetTargetId: 'morph-target:unknown' },
    ],
  },
  { ...profile, mapping: [{ ...profile.mapping[0], scale: 1e6, bias: 1e6 }] },
];
for (const p of invalid)
  assert.throws(() =>
    retargetAnimationMorphWeights(source, destination, {}, p),
  );
const invalidWeights: Record<string, number>[] = [
  { 'morph-target:unknown': 1 },
  { 'morph-target:smile': NaN },
  { 'morph-target:blink': 1e6 + 1 },
];
for (const weights of invalidWeights)
  assert.throws(() =>
    retargetAnimationMorphWeights(source, destination, weights, profile),
  );
assert.throws(() =>
  retargetAnimationMorphWeights(
    source,
    {
      ...destination,
      targets: [destination.targets[0], destination.targets[0]],
    },
    {},
    profile,
  ),
);
const output = mkdtempSync(resolve('artifacts/p51-morph-retarget-'));
writeFileSync(
  join(output, 'fixture.json'),
  JSON.stringify(
    { source, target: destination, profile, samples, invalid },
    null,
    2,
  ),
);
writeFileSync(
  join(output, 'result.json'),
  JSON.stringify(
    {
      passed: true,
      samples: samples.length,
      invalidProfiles: invalid.length,
      scope:
        'Pure expression mapping; scene bindings, donor resource capture, native playback and rendered integration remain pending.',
    },
    null,
    2,
  ),
);
console.log(`PASS expression retarget core: ${output}`);

import assert from 'node:assert/strict';
import { parseAnimationSource } from '../studio/resource-validation/animation-source.ts';
import { sampleAnimationInstance } from '../studio/animation/animation-instance-sampling.ts';
import { migrateAnimationSourceTo11 } from '../studio/animation/animation-migrate.ts';
import { parseAnimationInstance } from '../studio/animation/animation-instance.ts';
import { parseAnimationMorph } from '../studio/animation/animation-morph-parser.ts';
import { sampleAnimationMorphWeights } from '../studio/animation/animation-morph.ts';
const source = parseAnimationSource(
  JSON.stringify({
    schemaVersion: '1.2.0',
    animationId: 'animation:face',
    ticksPerSecond: 60,
    nodes: [
      {
        id: 'node:face',
        parentId: null,
        pose: {
          translation: [1, 2, 3],
          rotation: [0, 0, 0, 1],
          scale: [1, 1, 1],
        },
      },
    ],
    skeletons: [],
    skins: [],
    clips: [{ id: 'clip:expression', durationTicks: 60, tracks: [] }],
  }),
);
const state = parseAnimationInstance(
  JSON.stringify({
    schemaVersion: '1.0.0',
    instanceId: 'animation-instance:face',
    animationId: source.animationId,
    clipId: 'clip:expression',
    simulationTicksPerSecond: 60,
    anchorTick: 0,
    positionTick: 0,
    speed: { numerator: 1, denominator: 2 },
    playing: true,
    loop: true,
  }),
  source,
);
const mesh = {
  resourceId: 'resource:face',
  partId: 'part:face',
  sourceHash: 'a'.repeat(64),
  vertexIds: ['vertex:a'],
};
const morph = parseAnimationMorph(
  JSON.stringify({
    schemaVersion: '1.0.0',
    id: 'morph-set:face',
    animationId: source.animationId,
    meshResourceId: mesh.resourceId,
    meshPartId: mesh.partId,
    meshSourceHash: mesh.sourceHash,
    targets: [
      {
        id: 'morph-target:smile',
        name: 'Smile',
        defaultWeight: 0,
        deltas: [{ vertexId: 'vertex:a', position: [0, 1, 0] }],
      },
    ],
    tracks: [
      {
        id: 'track:smile',
        clipId: 'clip:expression',
        targetId: 'morph-target:smile',
        interpolation: 'LINEAR',
        keys: [
          { id: 'key:a', tick: 0, value: 0 },
          { id: 'key:b', tick: 60, value: 1 },
        ],
      },
    ],
  }),
  source,
  mesh,
);
for (const tick of [0, 1, 30, 60, 120, 121]) {
  const sample = sampleAnimationInstance(source, state, tick);
  assert.deepEqual(sample.poses[0].pose, source.nodes[0].pose);
  assert.equal(sample.sourceTick, (tick / 2) % 60);
  assert.equal(
    sampleAnimationMorphWeights(morph, source, state, tick).weights[
      'morph-target:smile'
    ],
    ((tick / 2) % 60) / 60,
  );
}
for (const version of ['1.0.0', '1.1.0', '9.0.0'])
  assert.throws(
    () =>
      parseAnimationSource(
        JSON.stringify({ ...source, schemaVersion: version }),
      ),
    /ANIMATION_SHAPE/,
  );
for (const durationTicks of [0, -1, 1e9 + 1])
  assert.throws(
    () =>
      parseAnimationSource(
        JSON.stringify({
          ...source,
          clips: [{ ...source.clips[0], durationTicks }],
        }),
      ),
    /ANIMATION_SHAPE/,
  );
assert.throws(
  () => migrateAnimationSourceTo11(JSON.stringify(source)),
  /DOWNGRADE/,
);
assert.deepEqual(parseAnimationSource(JSON.stringify(source)), source);
console.log(
  'PASS source 1.2 morph-only clock: fractional loop/rest pose, expression weights, JSON restore, old-version rejection and no implicit downgrade.',
);

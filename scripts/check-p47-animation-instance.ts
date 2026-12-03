import assert from 'node:assert/strict';
import { readFileSync, writeFileSync, mkdtempSync } from 'node:fs';
import { resolve, join } from 'node:path';
import { parseAnimationSource } from '../studio/resource-validation/animation-source.ts';
import { parseAnimationInstance, sampleAnimationInstance, controlAnimationInstance, ANIMATION_INSTANCE_SCHEMA } from '../studio/animation/animation-instance.ts';
const source = parseAnimationSource(
  readFileSync(
    'tests/fixtures/animation/analytic-chain.animation.json',
    'utf8',
  ),
);
const state = parseAnimationInstance(
  JSON.stringify({
    schemaVersion: '1.0.0',
    instanceId: 'animation-instance:first',
    animationId: source.animationId,
    clipId: 'clip:exercise',
    simulationTicksPerSecond: 60,
    anchorTick: 0,
    positionTick: 0,
    speed: { numerator: 1, denominator: 1 },
    playing: true,
    loop: true,
  }),
  source,
);
const x = (s: typeof state, tick: number) =>
  sampleAnimationInstance(source, s, tick).poses.find(
    (p) => p.id === 'bone:root',
  )!.pose.translation[0];
assert.equal(x(state, 30), 1);
const paused = controlAnimationInstance(source, state, 30, { kind: 'pause' });
assert.equal(x(paused, 300), 1);
const resumed = controlAnimationInstance(source, paused, 300, { kind: 'play' });
assert.equal(x(resumed, 315), 1.5);
const slow = controlAnimationInstance(source, resumed, 315, {
  kind: 'speed',
  numerator: 1,
  denominator: 2,
});
assert.equal(x(slow, 345), 0);
const seek = controlAnimationInstance(source, slow, 345, {
  kind: 'seek',
  positionTick: 15,
});
assert.equal(x(seek, 345), 0.5);
assert.equal(x(state, 345), 1.5);
assert.throws(() =>
  controlAnimationInstance(source, state, 1, {
    kind: 'seek',
    positionTick: -1,
  }),
);
assert.throws(() =>
  controlAnimationInstance(source, state, 1, {
    kind: 'speed',
    numerator: 17,
    denominator: 1,
  }),
);
assert.throws(() => sampleAnimationInstance(source, seek, 344));
assert.throws(() =>
  parseAnimationInstance(
    JSON.stringify({ ...state, clipId: 'clip:absent' }),
    source,
  ),
);
assert.throws(() =>
  parseAnimationInstance(
    JSON.stringify({ ...state, unexpected: true }),
    source,
  ),
);
const directory = mkdtempSync(resolve('artifacts/p47-instance-'));
writeFileSync(join(directory, 'instance.json'), JSON.stringify(seek));
const reopened = parseAnimationInstance(
  readFileSync(join(directory, 'instance.json'), 'utf8'),
  source,
);
for (let tick = 345; tick < 600; tick++)
  assert.deepEqual(
    sampleAnimationInstance(source, reopened, tick),
    sampleAnimationInstance(source, seek, tick),
  );
writeFileSync(
  join(directory, 'schema.json'),
  JSON.stringify(ANIMATION_INSTANCE_SCHEMA, null, 2),
);
writeFileSync(
  join(directory, 'report.json'),
  JSON.stringify(
    {
      status: 'PASS',
      scope:
        'Pure instance protocol and CPU controls; not scene/component/Player integration',
      reopenedSamples: 255,
    },
    null,
    2,
  ),
);
console.log(
  `PASS animation instance controls and 255 reopened samples: ${directory}`,
);

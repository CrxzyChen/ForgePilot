import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import contract from '../schemas/animation-contract-v1.json' with { type: 'json' };
import { ANIMATION_INSTANCE_SCHEMA, parseAnimationInstance } from '../studio/animation/animation-instance.ts';
import { parseAnimationSource } from '../studio/resource-validation/animation-source.ts';
import { animationQueries } from '../studio/commands/domains/animation-queries.ts';
assert.equal(contract.contractVersion, '1.0.0');
for (const entry of contract.schemas)
  assert.equal(
    createHash('sha256').update(readFileSync(entry.path)).digest('hex'),
    entry.sha256,
    `Frozen schema changed: ${entry.path}; introduce an explicit version and migration.`,
  );
const describe = animationQueries.execute(
  'animation.describe',
  {},
  {
    read: () => {
      throw new Error('Describe must not read a project.');
    },
  },
) as { instanceSchema: unknown };
assert.deepEqual(describe.instanceSchema, ANIMATION_INSTANCE_SCHEMA);
const source = parseAnimationSource(
  readFileSync(
    'tests/fixtures/animation/deformation-strip.animation.json',
    'utf8',
  ),
);
const value = {
  schemaVersion: '1.0.0',
  instanceId: 'animation-instance:test',
  animationId: source.animationId,
  clipId: source.clips[0].id,
  simulationTicksPerSecond: 60,
  anchorTick: 0,
  positionTick: 0,
  speed: { numerator: 1, denominator: 1 },
  playing: true,
  loop: true,
};
assert.deepEqual(parseAnimationInstance(JSON.stringify(value), source), value);
assert.throws(() =>
  parseAnimationInstance(
    JSON.stringify({ ...value, schemaVersion: '1.1.0' }),
    source,
  ),
);
assert.throws(() =>
  parseAnimationSource(JSON.stringify({ ...source, schemaVersion: '1.1.0' })),
);
assert.throws(() =>
  parseAnimationInstance(
    JSON.stringify({
      ...value,
      instanceId: 'animation-instance:' + 'x'.repeat(161),
    }),
    source,
  ),
);
console.log(
  'PASS frozen animation v1 schema hashes, discovery and explicit version rejection.',
);

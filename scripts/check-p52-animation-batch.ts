import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync, mkdtempSync, cpSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { AnimationRuntime } from '../studio/animation/animation-runtime.ts';
import { parseAnimationSource } from '../studio/resource-validation/animation-source.ts';
import { sampleAnimationInstanceBatch } from '../studio/animation/animation-batch.ts';
import { sampleAnimationInstance } from '../studio/animation/animation-instance.ts';
import { type AnimationInstance } from '../studio/contracts/animation-bindings.ts';
import { callImportMcp } from './fixtures/check-import-mcp-preview.ts';
const fixture = JSON.parse(readFileSync(process.argv[2], 'utf8'));
const evidence = mkdtempSync(resolve('artifacts/p52-animation-batch-'));
const root = join(evidence, 'project'),
  path = fixture.snapshot.payload.drawables[0].animation.sourcePath;
cpSync(fixture.root, root, {
  recursive: true,
  filter: (p) => !p.split(/[\\/]/).some((s) => s === '.aigame' || s === '.git'),
});
const source = parseAnimationSource(readFileSync(join(root, path), 'utf8'));
const bone = source.skeletons[0].bones[0],
  clip = source.clips[0];
clip.tracks = clip.tracks.filter(
  (t) => t.target.id !== bone.id || t.path !== 'translation',
);
clip.tracks.push({
  id: 'track:batch-motion',
  target: { kind: 'bone', id: bone.id },
  path: 'translation',
  interpolation: 'LINEAR',
  keys: [
    { id: 'key:batch-start', tick: 0, value: [...bone.pose.translation] },
    {
      id: 'key:batch-end',
      tick: clip.durationTicks,
      value: [
        bone.pose.translation[0] + 1,
        bone.pose.translation[1],
        bone.pose.translation[2],
      ],
    },
  ],
});
const text = JSON.stringify(
  parseAnimationSource(JSON.stringify(source)),
  null,
  2,
);
writeFileSync(join(root, path), text);
const models = new Map(
  source.skins.map((s) => [
    s.meshResourceId,
    readFileSync(
      join(
        root,
        `models/animation-${createHash('sha256').update(s.meshResourceId).digest('hex')}.model.json`,
      ),
      'utf8',
    ),
  ]),
);
const runtime = new AnimationRuntime(null, { source, models });
const states: AnimationInstance[] = Array.from({ length: 256 }, (_, i) => ({
  schemaVersion: '1.0.0',
  instanceId: `animation-instance:batch-${i}`,
  animationId: source.animationId,
  clipId: source.clips[0].id,
  simulationTicksPerSecond: source.ticksPerSecond,
  anchorTick: 0,
  positionTick: i >= 192 ? 15 : 0,
  speed: { numerator: 1, denominator: i >= 192 ? 2 : 1 },
  playing: i < 128 || i >= 192,
  loop: true,
}));
states.forEach((s) => runtime.add(s));
const before = runtime.snapshot(),
  tick = source.clips[0].durationTicks * 2;
const ids = states.map((s) => s.instanceId),
  batch = runtime.sampleBatch(ids, tick);
assert.equal(batch.stats.uniqueSamples, 2);
assert.equal(batch.stats.uniquePalettes, 2);
assert.equal(batch.stats.reusedSamples, 254);
assert.notDeepEqual(
  batch.samples[0].skins[0].paletteBytes,
  batch.samples[192].skins[0].paletteBytes,
);
for (let i = 0; i < states.length; i++)
  assert.deepEqual(batch.samples[i], runtime.sample(ids[i], tick));
assert.deepEqual(runtime.snapshot(), before);
assert.deepEqual(
  runtime.sampleBatch([...ids].reverse(), tick).samples.reverse(),
  batch.samples,
);
batch.samples[0].skins[0].paletteBytes.fill(0);
batch.samples[0].skins[0].vertexBytes.fill(0);
assert.deepEqual(batch.samples[1], runtime.sample(ids[1], tick));
assert.deepEqual(
  runtime.sampleBatch(ids, tick).samples[0],
  runtime.sample(ids[0], tick),
);
runtime.control(ids[0], tick, { kind: 'seek', positionTick: 30 });
assert.equal(runtime.sampleBatch(ids, tick).stats.uniqueSamples, 3);
assert.throws(() => runtime.sampleBatch([ids[0], ids[0]], tick), /duplicate/);
assert.throws(
  () => runtime.sampleBatch([ids[1], 'animation-instance:unknown'], tick),
  /Unknown/,
);
const core = sampleAnimationInstanceBatch(source, states, tick);
for (let i = 0; i < states.length; i++)
  assert.deepEqual(core.samples[i], {
    instanceId: ids[i],
    ...sampleAnimationInstance(source, states[i], tick),
  });
core.samples[0].poses[0].pose.translation[0] = 999;
assert.notEqual(core.samples[1].poses[0].pose.translation[0], 999);
assert.throws(
  () => sampleAnimationInstanceBatch(source, Array(4097).fill(states[0]), tick),
  /BUDGET/,
);
assert.throws(() => sampleAnimationInstanceBatch(source, [], NaN), /TICK/);
const args = {
  path,
  expectedSourceHash: createHash('sha256').update(text).digest('hex'),
  instances: states,
  tick,
};
const readOnly = callImportMcp<{ samples: unknown[]; stats: unknown }>(
  root,
  'animation.sample_batch',
  args,
);
const expected = sampleAnimationInstanceBatch(source, states, tick);
writeFileSync(join(evidence, 'native-fixture.json'), JSON.stringify({ source, states, tick, expected }));
assert.deepEqual(readOnly.samples, expected.samples);
assert.deepEqual(readOnly.stats, expected.stats);
callImportMcp(
  root,
  'animation.sample_batch',
  { ...args, expectedSourceHash: '0'.repeat(64) },
  { expectError: true },
);
callImportMcp(
  root,
  'animation.sample_batch',
  { ...args, instances: [{ ...states[0], unexpected: true }] },
  { expectError: true },
);
callImportMcp(
  root,
  'animation.sample_batch',
  { ...args, instances: [states[0], states[0]] },
  { expectError: true },
);
assert.equal(readFileSync(join(root, path), 'utf8'), text);
runtime.clear();
assert.deepEqual(runtime.sampleBatch([], tick).samples, []);
writeFileSync(
  join(evidence, 'result.json'),
  JSON.stringify(
    {
      passed: true,
      instances: 256,
      stats: batch.stats,
      standaloneParity: true,
      distinctMovingPalettes: true,
      root,
      mutationIsolation: true,
      controlChangesGrouping: true,
      mcpParity: true,
      staleAndMalformedRejected: true,
    },
    null,
    2,
  ),
);
console.log(
  'PASS batch clip poses/palettes, single-instance parity, control, isolation and real MCP: ' +
    evidence,
);

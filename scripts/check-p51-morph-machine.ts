import assert from 'node:assert/strict';
import { readFileSync, writeFileSync, mkdtempSync } from 'node:fs';
import { resolve, join } from 'node:path';
import { sampleAnimationMachineMorphWeights, type AnimationMorphSet } from '../studio/animation/animation-morph.ts';
import { parseAnimationMorph } from '../studio/animation/animation-morph-parser.ts';
import type { AnimationMachineState } from '../studio/contracts/animation-bindings.ts';
import type { AnimationSource } from '../studio/contracts/animation-source.ts';
const base = JSON.parse(readFileSync(process.argv[2], 'utf8'));
const source: AnimationSource = base.source;
const extra = structuredClone(source.clips[0]);
extra.id = 'clip:second';
for (const track of extra.tracks) {
  track.id += '-second';
  for (const key of track.keys) key.id += '-second';
}
source.clips.push(extra);
const morph: AnimationMorphSet = base.morph;
morph.targets[0].defaultWeight = -0.25;
const track = structuredClone(morph.tracks[0]);
track.id += '-second';
track.clipId = extra.id;
track.interpolation = 'CUBICSPLINE';
track.keys = [
  { id: 'key:second-start', tick: 0, value: 0, inTangent: 0, outTangent: 0.2 },
  { id: 'key:second-end', tick: 60, value: 0, inTangent: -0.2, outTangent: 0 },
];
morph.tracks.push(track);
parseAnimationMorph(JSON.stringify(morph), source, base.mesh);
const from = { ...base.samples[0].state, loop: true };
const to = {
  ...from,
  clipId: extra.id,
  instanceId: 'animation-instance:incoming',
  anchorTick: 10,
  speed: { numerator: 1, denominator: 2 },
};
const samples = [];
for (let tick = 10; tick <= 100; tick++) {
  for (const durationTicks of [0, 30, 90]) {
    const state: AnimationMachineState = {
      schemaVersion: '1.0.0',
      machineId: 'machine:expression',
      instanceId: from.instanceId,
      tick,
      stateId: 'state:second',
      parameters: {},
      playback: to,
      transition: {
        id: 'transition:expression',
        blend: {
          schemaVersion: '1.0.0',
          from,
          to,
          startTick: 10,
          durationTicks,
        },
      },
    };
    const expected = sampleAnimationMachineMorphWeights(morph, source, state);
    const blend =
      durationTicks === 0 ? 1 : Math.min(1, (tick - 10) / durationTicks);
    const u = (tick - 10) / 120;
    const cubic = 12 * u * (1 - u);
    const linear = (tick % 60) / 60;
    assert(
      Math.abs(
        expected[morph.targets[0].id] - (linear + (cubic - linear) * blend),
      ) < 1e-10,
    );
    assert.deepEqual(
      sampleAnimationMachineMorphWeights(
        morph,
        source,
        JSON.parse(JSON.stringify(state)),
      ),
      expected,
    );
    samples.push({ state, expected });
  }
}
// A clip without an expression channel contributes the target default.
const defaults = structuredClone(morph);
defaults.tracks = defaults.tracks.filter((t) => t.clipId !== extra.id);
const state = samples[0].state;
assert(
  Math.abs(
    sampleAnimationMachineMorphWeights(defaults, source, state)[
      morph.targets[0].id
    ] + 0.25,
  ) < 1e-12,
);
const steady = { ...samples.at(-1)!.state, transition: null };
samples.push({
  state: steady,
  expected: sampleAnimationMachineMorphWeights(morph, source, steady),
});
const invalid = structuredClone(state);
invalid.transition!.blend.startTick = invalid.tick + 1;
assert.throws(() => sampleAnimationMachineMorphWeights(morph, source, invalid));
const output = mkdtempSync(resolve('artifacts/p51-morph-machine-'));
writeFileSync(
  join(output, 'fixture.json'),
  JSON.stringify({
    source,
    mesh: base.mesh,
    morph,
    samples,
    defaults,
    state,
    invalid,
  }),
);
writeFileSync(
  join(output, 'result.json'),
  JSON.stringify(
    {
      passed: true,
      samples: samples.length,
      checks: [
        'independent clocks',
        'cubic overshoot',
        'zero duration',
        'looping outgoing',
        'default target contribution',
        'JSON restore',
        'invalid transition clock',
      ],
    },
    null,
    2,
  ),
);
console.log('PASS morph machine sampling: ' + output);

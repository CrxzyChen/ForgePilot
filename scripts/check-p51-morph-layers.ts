import assert from 'node:assert/strict';
import { readFileSync, writeFileSync, mkdtempSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { sampleAnimationLayerMorphWeights } from '../studio/animation/animation-morph-layers.ts';
import { createAnimationLayerInstance } from '../studio/animation/animation-layer-instance.ts';
import type { AnimationLayerStack } from '../studio/animation/animation-layer-stack.ts';
import type { AnimationBlendTree } from '../studio/animation/animation-blend-tree.ts';
const fixture = JSON.parse(readFileSync(process.argv[2], 'utf8'));
const { source, mesh, morph } = fixture;
const playback = fixture.samples[0].state.transition.blend.from;
const tree = (id: string, clip: string, speed: number): AnimationBlendTree => ({
  schemaVersion: '1.0.0',
  id: 'tree:' + id,
  rootId: 'leaf:' + id,
  nodes: [
    {
      id: 'leaf:' + id,
      kind: 'clip',
      playback: {
        ...playback,
        clipId: clip,
        instanceId: 'animation-instance:' + id,
        speed: { numerator: speed, denominator: 2 },
      },
    },
  ],
});
const a = tree('a', source.clips[0].id, 2),
  b = tree('b', source.clips[1].id, 1),
  ref = tree('ref', source.clips[0].id, 1);
const base: AnimationBlendTree = {
  schemaVersion: '1.0.0',
  id: 'tree:base',
  rootId: 'blend:base',
  nodes: [
    {
      ...a.nodes[0],
      id: 'leaf:base-a',
      playback: { ...playback, instanceId: 'animation-instance:base-a' },
    } as never,
    {
      ...b.nodes[0],
      id: 'leaf:base-b',
      playback: {
        ...playback,
        clipId: source.clips[1].id,
        instanceId: 'animation-instance:base-b',
        speed: { numerator: 1, denominator: 2 },
      },
    } as never,
    {
      id: 'blend:base',
      kind: 'blend1d',
      parameterId: 'blend',
      children: [
        { threshold: 1, nodeId: 'leaf:base-b' },
        { threshold: 0, nodeId: 'leaf:base-a' },
      ],
    },
  ],
};
const cases = [];
for (const mode of ['override', 'additive'] as const)
  for (const reference of [null, ref.id])
    for (const mask of [
      null,
      [],
      [{ id: source.nodes[0].id, kind: 'node' as const, weight: 1 }],
    ]) {
      const stack: AnimationLayerStack = {
        schemaVersion: '1.0.0',
        id: 'stack:morph',
        baseTreeId: base.id,
        trees: [base, b, ref],
        layers: [
          {
            id: 'layer:expression',
            treeId: b.id,
            weight: { parameterId: 'weight' },
            mask,
            ...(mode === 'override'
              ? { mode }
              : { mode, referenceTreeId: reference }),
          },
        ],
      };
      for (const tick of [0, 15, 30, 59, 60, 75])
        for (const weight of [0, 0.5, 1]) {
          const state = createAnimationLayerInstance(
            source,
            stack,
            'animation-instance:layers',
            { blend: 0.25, weight },
            tick,
          );
          const expected = sampleAnimationLayerMorphWeights(
            morph,
            source,
            stack,
            state,
          );
          const u = ((tick / 2) % 60) / 60,
            expression = 12 * u * (1 - u),
            linear = (tick % 60) / 60,
            baseValue = linear + (expression - linear) * 0.25;
          const referenceValue =
            reference === null
              ? morph.targets[0].defaultWeight
              : ((tick / 2) % 60) / 60;
          const value =
            mask !== null
              ? baseValue
              : mode === 'override'
                ? baseValue + (expression - baseValue) * weight
                : baseValue + (expression - referenceValue) * weight;
          assert(Math.abs(expected[morph.targets[0].id] - value) < 1e-10);
          assert.deepEqual(
            sampleAnimationLayerMorphWeights(
              morph,
              source,
              stack,
              JSON.parse(JSON.stringify(state)),
            ),
            expected,
          );
          cases.push({ stack, state, expected });
        }
    }
const invalid = structuredClone(cases[0]);
invalid.state.parameters.weight = 2;
assert.throws(() =>
  sampleAnimationLayerMorphWeights(morph, source, invalid.stack, invalid.state),
);
const output = mkdtempSync(resolve('artifacts/p51-morph-layers-'));
writeFileSync(
  join(output, 'fixture.json'),
  JSON.stringify({ source, mesh, morph, cases, invalid }),
);
writeFileSync(
  join(output, 'result.json'),
  JSON.stringify(
    {
      passed: true,
      cases: cases.length,
      checks: [
        'independent leaf clocks',
        'unordered thresholds',
        'override/additive',
        'rest/reference baseline',
        'null/empty/skeletal masks',
        'JSON restore',
        'invalid weight',
      ],
    },
    null,
    2,
  ),
);
console.log('PASS morph layer sampling: ' + output);

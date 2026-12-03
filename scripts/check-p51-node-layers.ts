import assert from 'node:assert/strict';
import { readFileSync, mkdtempSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { sampleAnimationNodeLayers } from '../studio/animation/animation-node-layers.ts';
import { createAnimationLayerInstance, advanceAnimationLayerInstance } from '../studio/animation/animation-layer-instance.ts';
import type { AnimationLayerStack } from '../studio/animation/animation-layer-stack.ts';
import type { AnimationInstance } from '../studio/contracts/animation-bindings.ts';
import { deformAnimationMorph } from '../studio/animation/animation-morph.ts';
import { transformAnimationPoint } from '../studio/engine-math/animation-math.ts';
const fixture = JSON.parse(readFileSync(process.argv[2], 'utf8'));
const { source, morph, vertices } = fixture;
const output = mkdtempSync(resolve('artifacts/p51-node-layers-'));
const playback: AnimationInstance = { ...fixture.cases[0].state, loop: false };
const leaf = (name: string, paused: boolean) => ({
  schemaVersion: '1.0.0' as const,
  id: 'tree:' + name,
  rootId: 'blend:' + name,
  nodes: [
    {
      id: 'blend:' + name,
      kind: 'clip' as const,
      playback: {
        ...playback,
        instanceId: 'animation-instance:' + name,
        playing: !paused,
        positionTick: paused ? 30 : 0,
      },
    },
  ],
});
const results = [];
for (const mode of ['override', 'additive'] as const)
  for (const masked of [false, true]) {
    const stack: AnimationLayerStack = {
      schemaVersion: '1.0.0',
      id: 'layer-stack:node',
      baseTreeId: 'tree:base',
      trees: [leaf('base', true), leaf('overlay', false)],
      layers: [
        {
          id: 'layer:overlay',
          treeId: 'tree:overlay',
          weight: { parameterId: 'amount' },
          mask: masked
            ? [{ id: 'node:parent', kind: 'node', weight: 1 }]
            : null,
          ...(mode === 'additive' ? { mode, referenceTreeId: null } : { mode }),
        },
      ],
    };
    let state = createAnimationLayerInstance(
      source,
      stack,
      'animation-instance:layer',
      { amount: 0.5 },
    );
    const sample = (s: typeof state) =>
      sampleAnimationNodeLayers(
        source,
        'mesh-binding:face',
        'mesh:face',
        'part:face',
        stack,
        s,
        morph,
      );
    const original = JSON.stringify({ source, stack, morph });
    for (let tick = 0; tick <= 60; tick++) {
      state = advanceAnimationLayerInstance(source, stack, state, tick);
      const sampled = sample(state),
        t = tick / 60;
      const f = mode === 'override' ? 0.25 + 0.5 * t : 0.5 + 0.5 * t;
      const scale = masked
        ? 1.5
        : mode === 'additive'
          ? 1.5 * (1 + 0.5 * t)
          : 1 + f;
      const weight = masked ? 0.5 : f;
      const point = deformAnimationMorph(morph, vertices, sampled.weights).find(
        (v) => v.id === 'vertex:b',
      )!;
      const position = transformAnimationPoint(sampled.matrix, point.position);
      const expected = [2 + 2 * f + scale, weight, 0];
      position.forEach((n, i) =>
        assert(
          Math.abs(n - expected[i]) < 1e-10,
          JSON.stringify({ mode, masked, tick, position, expected }),
        ),
      );
      assert.deepEqual(sample(JSON.parse(JSON.stringify(state))), sampled);
      if (tick === 60) {
        const batch = advanceAnimationLayerInstance(
          source,
          stack,
          createAnimationLayerInstance(
            source,
            stack,
            'animation-instance:layer',
            { amount: 0.5 },
          ),
          60,
        );
        assert.deepEqual(sample(batch), sampled);
      }
    }
    assert.equal(JSON.stringify({ source, stack, morph }), original);
    assert.throws(
      () =>
        sampleAnimationNodeLayers(
          source,
          'mesh-binding:face',
          'mesh:wrong',
          'part:face',
          stack,
          state,
          morph,
        ),
      /REFERENCE/,
    );
    results.push({
      mode,
      masked,
      ticks: 61,
      analyticPositions: true,
      jsonRestoreExact: true,
      batchEqualsSingle: true,
    });
  }
writeFileSync(
  join(output, 'result.json'),
  JSON.stringify({ passed: true, results }, null, 2),
);
console.log('PASS node layer/morph analytical composition: ' + output);

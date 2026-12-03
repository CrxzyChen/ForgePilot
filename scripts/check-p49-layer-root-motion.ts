import assert from 'node:assert/strict';
import { readFileSync, mkdtempSync, writeFileSync } from 'node:fs';
import { resolve, join } from 'node:path';
import { consumeAnimationLayerRootMotion } from '../studio/animation/animation-layer-root-motion.ts';
import { createAnimationLayerInstance } from '../studio/animation/animation-layer-instance.ts';
import type { AnimationLayerStack } from '../studio/animation/animation-layer-stack.ts';
import type { AnimationRootMotionDelta } from '../studio/animation/animation-root-motion.ts';
const f = JSON.parse(readFileSync(process.argv[2], 'utf8')),
  source = f.source;
const rotationMode = process.argv.includes('--rotation');
const rotation = (degrees: number) => [
  0,
  Math.sin((degrees * Math.PI) / 360),
  0,
  Math.cos((degrees * Math.PI) / 360),
];
if (rotationMode) {
  source.nodes.find(
    (n: { id: string }) => n.id === f.target.id,
  ).pose.translation = [0, 0, 0];
  source.clips.forEach(
    (
      clip: {
        durationTicks: number;
        tracks: { path: string; keys: { tick: number; value: number[] }[] }[];
      },
      index: number,
    ) => {
      const track = clip.tracks[0];
      track.path = 'rotation';
      track.keys.forEach((key) => {
        key.value = rotation((index ? 120 : 20) + key.tick * (index ? 3 : 1));
      });
    },
  );
}
source.nodes.push({
  id: 'node:child',
  parentId: f.target.id,
  pose: { translation: [0, 1, 0], rotation: [0, 0, 0, 1], scale: [1, 1, 1] },
});
const playback = (id: string, fast = false) => ({
  ...f.transition.from,
  instanceId: 'animation-instance:' + id,
  clipId: source.clips[fast ? 1 : 0].id,
});
const stack: AnimationLayerStack = {
  schemaVersion: '1.0.0',
  id: 'stack:motion',
  baseTreeId: 'tree:base',
  trees: [
    {
      schemaVersion: '1.0.0',
      id: 'tree:base',
      rootId: 'blend:base',
      nodes: [
        { id: 'leaf:slow', kind: 'clip', playback: playback('slow') },
        { id: 'leaf:fast', kind: 'clip', playback: playback('fast', true) },
        {
          id: 'blend:base',
          kind: 'blend1d',
          parameterId: 'speed',
          children: [
            { nodeId: 'leaf:slow', threshold: 0 },
            { nodeId: 'leaf:fast', threshold: 1 },
          ],
        },
      ],
    },
    {
      schemaVersion: '1.0.0',
      id: 'tree:upper',
      rootId: 'leaf:upper',
      nodes: [
        { id: 'leaf:upper', kind: 'clip', playback: playback('upper', true) },
      ],
    },
    {
      schemaVersion: '1.0.0',
      id: 'tree:reference',
      rootId: 'leaf:reference',
      nodes: [
        { id: 'leaf:reference', kind: 'clip', playback: playback('reference') },
      ],
    },
  ],
  layers: [],
};
const identity: AnimationRootMotionDelta = {
  translation: [0, 0, 0],
  rotation: [0, 0, 0, 1],
};
const cases = [];
for (const [mode, mask, reference, expected] of [
  ['override', null, null, 2.25],
  ['override', [{ ...f.target, weight: 0.5 }], null, 1.875],
  ['override', [{ id: 'node:child', kind: 'node', weight: 1 }], null, 1.5],
  ['additive', null, 'tree:reference', 2.5],
  ['additive', null, null, 3],
] as const) {
  const definition = structuredClone(stack);
  definition.layers = [
    {
      id: 'layer:upper',
      treeId: 'tree:upper',
      mode,
      mask: mask as never,
      weight: 0.5,
      ...(mode === 'additive' ? { referenceTreeId: reference } : {}),
    } as AnimationLayerStack['layers'][number],
  ];
  const state = createAnimationLayerInstance(
    source,
    definition,
    'animation-instance:layers',
    { speed: 0.25 },
  );
  const before = JSON.stringify({ definition, state });
  const result = consumeAnimationLayerRootMotion(
    source,
    definition,
    state,
    f.target,
    identity,
    1,
  );
  // Near-angle quaternion interpolation uses normalized lerp; bound its analytic error.
  if (rotationMode)
    rotation(expected).forEach((v, i) =>
      assert(
        Math.abs(v - result.actor.rotation[i]) < 1e-7,
        JSON.stringify({
          expected,
          actual: result.actor.rotation,
          want: rotation(expected),
        }),
      ),
    );
  else assert.equal(result.actor.translation[0], expected);
  assert.deepEqual(
    result.sample.poses.find((p) => p.id === f.target.id)!.pose.translation,
    rotationMode ? [0, 0, 0] : [2, 0, 0],
  );
  let actor = identity,
    restored = identity;
  for (let tick = 1; tick <= 35; tick++) {
    actor = consumeAnimationLayerRootMotion(
      source,
      definition,
      { ...state, tick: tick - 1 },
      f.target,
      actor,
      tick,
    ).actor;
    if (tick === 17) restored = JSON.parse(JSON.stringify(actor));
    else if (tick > 17)
      restored = consumeAnimationLayerRootMotion(
        source,
        definition,
        { ...state, tick: tick - 1 },
        f.target,
        restored,
        tick,
      ).actor;
  }
  assert.deepEqual(actor, restored);
  assert.equal(JSON.stringify({ definition, state }), before);
  assert.throws(
    () =>
      consumeAnimationLayerRootMotion(
        source,
        definition,
        state,
        f.target,
        identity,
        3,
      ),
    /next fixed tick/,
  );
  if (rotationMode)
    rotation(expected * 35).forEach((v, i) =>
      assert(Math.abs(v - actor.rotation[i]) < 5e-6),
    );
  cases.push({
    stack: definition,
    state,
    expected,
    result,
    expectedActor35: actor,
  });
}
const output = mkdtempSync(resolve('artifacts/p49-layer-root-motion-'));
writeFileSync(
  join(output, 'result.json'),
  JSON.stringify({ status: 'PASS', source, target: f.target, cases }, null, 2),
);
console.log(
  'PASS layer root blend, override, root/child masks, additive reference/rest, loops and restore: ' +
    output,
);

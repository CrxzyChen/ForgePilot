import assert from 'node:assert/strict';
import { animationLayerEventPlaybacks } from '../studio/animation/animation-layer-event-step.js';
import { readFileSync } from 'node:fs';
import type { AnimationLayerStack } from '../studio/animation/animation-layer-stack.ts';
import type { AnimationLayerInstance } from '../studio/contracts/animation-bindings.ts';
const fixture = JSON.parse(readFileSync(process.argv[2], 'utf8'));
const stack = fixture.stack as AnimationLayerStack;
const state = fixture.state as AnimationLayerInstance;
const base = stack.trees.find((t) => t.id === stack.baseTreeId)!;
const original = base.nodes.find((n) => n.kind === 'clip')!;
assert(original.kind === 'clip');
const playback = original.playback;
const leaf = (id: string) => ({
  id,
  kind: 'clip' as const,
  playback: { ...playback, instanceId: `animation-instance:${id}` },
});
const a = leaf('a'),
  b = leaf('b'),
  c = leaf('c');
for (const n of [a, b, c]) state.playbacks[n.playback.instanceId] = n.playback;
base.rootId = 'root';
base.nodes = [
  a,
  b,
  c,
  {
    id: 'root',
    kind: 'blend1d',
    parameterId: 'blend',
    children: [
      { threshold: 0, nodeId: 'a' },
      { threshold: 1, nodeId: 'b' },
    ],
  },
];
stack.layers = [];
const ids = () =>
  animationLayerEventPlaybacks(stack, state).map((p) => p.instanceId);
for (const [value, expected] of [
  [-1, 'a'],
  [0.49, 'a'],
  [0.5, 'a'],
  [0.51, 'b'],
  [2, 'b'],
] as const) {
  state.parameters.blend = value;
  assert.deepEqual(ids(), [`animation-instance:${expected}`]);
  base.nodes.reverse();
  assert.deepEqual(ids(), [`animation-instance:${expected}`]);
}
// Aggregate contributions over repeated graph edges before selecting a leaf.
base.nodes.push({
  id: 'inner',
  kind: 'blend1d',
  parameterId: 'inner',
  children: [
    { threshold: 0, nodeId: 'a' },
    { threshold: 1, nodeId: 'b' },
  ],
});
const root = base.nodes.find((n) => n.id === 'root')!;
assert(root.kind === 'blend1d');
root.children = [
  { threshold: 0, nodeId: 'inner' },
  { threshold: 1, nodeId: 'a' },
];
state.parameters.blend = 0.4;
state.parameters.inner = 0.6;
assert.deepEqual(ids(), ['animation-instance:a']); // a=.64, b=.36
const extra = structuredClone(base);
extra.id = 'extra';
extra.rootId = 'c';
stack.trees.push(extra);
stack.layers = [
  {
    id: 'upper',
    treeId: 'extra',
    mode: 'additive',
    referenceTreeId: base.id,
    weight: 0,
    mask: null,
  },
];
assert.deepEqual(ids(), ['animation-instance:a']);
stack.layers[0].weight = 1;
stack.layers[0].mask = [];
assert.deepEqual(ids(), ['animation-instance:a']);
stack.layers[0].mask = null;
assert.deepEqual(ids(), ['animation-instance:a', 'animation-instance:c']);
stack.layers.push({ ...stack.layers[0], id: 'duplicate' });
assert.deepEqual(ids(), ['animation-instance:a', 'animation-instance:c']);
state.parameters.blend = NaN;
assert.throws(ids, /PARAMETER/);
console.log(
  'PASS layer event weights, ties, DAG aggregation, masks, references and deduplication',
);

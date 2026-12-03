import type { AnimationLayerInstance } from '../contracts/animation-bindings.ts';
import { controlAnimationInstance, type AnimationInstanceControl } from './animation-instance.ts';
import { type AnimationInstance } from '../contracts/animation-bindings.ts';
import { parseAnimationLayerStack } from './animation-layer-stack-parser.ts';
import type { AnimationLayerStack } from './animation-layer-stack.ts';
import { sampleAnimationLayerInstance } from './animation-layer-instance-sampling.ts';
export { sampleAnimationLayerInstance } from './animation-layer-instance-sampling.ts';
import type { AnimationSource } from '../contracts/animation-source.ts';
export function parseAnimationLayerInstance(
  text: string,
  source: AnimationSource,
  stack: AnimationLayerStack,
): AnimationLayerInstance {
  if (new TextEncoder().encode(text).length > 1024 * 1024)
    throw new RangeError('Layer instance exceeds 1 MiB.');
  parseAnimationLayerStack(JSON.stringify(stack), source);
  const state = JSON.parse(text) as AnimationLayerInstance;
  sampleAnimationLayerInstance(source, stack, state);
  return state;
}
export function createAnimationLayerInstance(
  source: AnimationSource,
  stack: AnimationLayerStack,
  instanceId: string,
  parameters: Record<string, number>,
  tick = 0,
): AnimationLayerInstance {
  const playbacks: Record<string, AnimationInstance> = {};
  for (const tree of stack.trees)
    for (const node of tree.nodes)
      if (node.kind === 'clip')
        playbacks[node.playback.instanceId] = structuredClone(node.playback);
  return parseAnimationLayerInstance(
    JSON.stringify({
      schemaVersion: '1.0.0',
      instanceId,
      stackId: stack.id,
      tick,
      parameters,
      playbacks,
    }),
    source,
    stack,
  );
}
export function advanceAnimationLayerInstance(
  source: AnimationSource,
  stack: AnimationLayerStack,
  state: AnimationLayerInstance,
  tick: number,
  parameters: Record<string, number> = {},
): AnimationLayerInstance {
  sampleAnimationLayerInstance(source, stack, state);
  if (!Number.isSafeInteger(tick) || tick < state.tick)
    throw new RangeError('Layer instance tick cannot move backwards.');
  const next = structuredClone(state);
  next.tick = tick;
  next.parameters = { ...next.parameters, ...parameters };
  sampleAnimationLayerInstance(source, stack, next);
  return next;
}
export function controlAnimationLayerInstance(
  source: AnimationSource,
  stack: AnimationLayerStack,
  state: AnimationLayerInstance,
  tick: number,
  control: AnimationInstanceControl,
  leafInstanceId?: string,
): AnimationLayerInstance {
  const next = advanceAnimationLayerInstance(source, stack, state, tick);
  if (
    leafInstanceId !== undefined &&
    !Object.hasOwn(next.playbacks, leafInstanceId)
  )
    throw new RangeError('Unknown layer leaf control target.');
  for (const [id, playback] of Object.entries(next.playbacks))
    if (leafInstanceId === undefined || id === leafInstanceId)
      next.playbacks[id] = controlAnimationInstance(
        source,
        playback,
        tick,
        control,
      );
  sampleAnimationLayerInstance(source, stack, next);
  return next;
}

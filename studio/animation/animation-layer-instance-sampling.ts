import type { AnimationLayerInstance } from '../contracts/animation-bindings.ts';
import type { AnimationSource } from '../contracts/animation-source.ts';
import type { AnimationInstance } from '../contracts/animation-bindings.ts';
import { sampleAnimationLayerStack, type AnimationLayerStack, type AnimationLayerChannels } from './animation-layer-stack.ts';
function validatePlayback(
  p: AnimationInstance,
  source: AnimationSource,
): AnimationInstance {
  const integer = (v: number, min: number, max: number) =>
    Number.isSafeInteger(v) && v >= min && v <= max;
  if (
    !p ||
    Object.keys(p).sort().join(',') !==
      'anchorTick,animationId,clipId,instanceId,loop,playing,positionTick,schemaVersion,simulationTicksPerSecond,speed' ||
    p.schemaVersion !== '1.0.0' ||
    p.animationId !== source.animationId ||
    !source.clips.some((c) => c.id === p.clipId) ||
    typeof p.instanceId !== 'string' ||
    p.instanceId.length > 160 ||
    !/^animation-instance:[a-z0-9][a-z0-9_./-]*$/.test(p.instanceId) ||
    !integer(p.anchorTick, 0, Number.MAX_SAFE_INTEGER) ||
    !integer(p.simulationTicksPerSecond, 1, 48000) ||
    !Number.isFinite(p.positionTick) ||
    p.positionTick < 0 ||
    p.positionTick > Number.MAX_SAFE_INTEGER ||
    typeof p.playing !== 'boolean' ||
    typeof p.loop !== 'boolean' ||
    !p.speed ||
    Object.keys(p.speed).sort().join(',') !== 'denominator,numerator' ||
    !integer(p.speed.numerator, 0, 16000) ||
    !integer(p.speed.denominator, 1, 1000) ||
    p.speed.numerator > 16 * p.speed.denominator
  )
    throw new RangeError('Invalid layer leaf playback.');
  return structuredClone(p);
}
function materialize(
  source: AnimationSource,
  definition: AnimationLayerStack,
  state: AnimationLayerInstance,
) {
  const stack = structuredClone(definition);
  if (
    !state ||
    Object.keys(state).sort().join(',') !==
      'instanceId,parameters,playbacks,schemaVersion,stackId,tick' ||
    state.schemaVersion !== '1.0.0' ||
    typeof state.instanceId !== 'string' ||
    state.instanceId.length > 160 ||
    !/^animation-instance:[a-z0-9][a-z0-9_./-]*$/.test(state.instanceId) ||
    state.stackId !== stack.id ||
    !Number.isSafeInteger(state.tick) ||
    state.tick < 0
  )
    throw new RangeError('Invalid layer instance identity or tick.');
  const record = (value: unknown): value is Record<string, unknown> =>
    !!value && typeof value === 'object' && !Array.isArray(value);
  if (
    !record(state.parameters) ||
    Object.keys(state.parameters).length > 128 ||
    Object.entries(state.parameters).some(
      ([key, value]) =>
        key.length > 80 ||
        !/^[a-z][a-z0-9_-]*$/.test(key) ||
        typeof value !== 'number' ||
        !Number.isFinite(value),
    ) ||
    !record(state.playbacks)
  )
    throw new RangeError('Invalid layer instance parameters or playbacks.');
  const expected = new Set<string>();
  for (const tree of stack.trees)
    for (const node of tree.nodes)
      if (node.kind === 'clip') {
        const original = node.playback;
        expected.add(original.instanceId);
        if (!Object.hasOwn(state.playbacks, original.instanceId))
          throw new RangeError('Missing layer leaf playback.');
        const playback = validatePlayback(
          state.playbacks[original.instanceId],
          source,
        );
        if (
          playback.instanceId !== original.instanceId ||
          playback.clipId !== original.clipId ||
          playback.simulationTicksPerSecond !==
            original.simulationTicksPerSecond ||
          playback.loop !== original.loop ||
          playback.anchorTick > state.tick
        )
          throw new RangeError('Layer leaf definition or clock mismatch.');
        node.playback = playback;
      }
  if (Object.keys(state.playbacks).length !== expected.size)
    throw new RangeError('Unexpected layer leaf playback.');
  return stack;
}
export function sampleAnimationLayerInstance(
  source: AnimationSource,
  stack: AnimationLayerStack,
  state: AnimationLayerInstance,
  channels?: AnimationLayerChannels,
) {
  return sampleAnimationLayerStack(
    source,
    materialize(source, stack, state),
    state.tick,
    state.parameters,
    channels,
  );
}

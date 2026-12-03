import type { AnimationSource } from '../contracts/animation-source.ts';
import type { AnimationLayerStack } from './animation-layer-stack.ts';
import type { AnimationLayerInstance } from '../contracts/animation-bindings.ts';
import { sampleAnimationLayerInstance } from './animation-layer-instance-sampling.ts';
import { composeAnimationPoseLayers } from './animation-pose-layers.ts';
import { consumeAnimationRootMotion, composeAnimationRootMotion, inverseAnimationRootMotion, type AnimationRootMotionDelta } from './animation-root-motion.ts';
import { type AnimationRootMotionTarget } from '../contracts/animation-bindings.ts';
/** Rebase a saved layer checkpoint between its visible pose and extracted rest
 * frame. Root motion may be toggled after loops without replaying past motion. */
export function rebaseAnimationLayerRootMotion(
  source: AnimationSource,
  stack: AnimationLayerStack,
  state: AnimationLayerInstance,
  target: AnimationRootMotionTarget,
  actor: AnimationRootMotionDelta,
  enabled: boolean,
) {
  const extracted = consumeAnimationLayerRootMotion(
    source,
    stack,
    state,
    target,
    { translation: [0, 0, 0], rotation: [0, 0, 0, 1] },
    state.tick,
  ).sample.poses;
  const current = sampleAnimationLayerInstance(source, stack, state).poses;
  const find = (poses: typeof current) =>
    poses.find((p) => p.id === target.id && p.kind === target.kind)!.pose;
  const visible = find(current),
    rest = find(extracted);
  return composeAnimationRootMotion(
    actor,
    enabled
      ? composeAnimationRootMotion(visible, inverseAnimationRootMotion(rest))
      : composeAnimationRootMotion(rest, inverseAnimationRootMotion(visible)),
  );
}
/** Fixed-checkpoint layer motion. Blend leaf increments in authored tree order,
 * then apply the same override/additive masks as pose composition. An additive
 * rest reference means zero motion; a reference tree contributes its velocity. */
export function consumeAnimationLayerRootMotion(
  source: AnimationSource,
  stack: AnimationLayerStack,
  state: AnimationLayerInstance,
  target: AnimationRootMotionTarget,
  actor: AnimationRootMotionDelta,
  toTick: number,
) {
  if (
    !Number.isSafeInteger(toTick) ||
    (toTick !== state.tick && toTick !== state.tick + 1)
  )
    throw new RangeError(
      'Layer root motion requires checkpoint or next fixed tick.',
    );
  sampleAnimationLayerInstance(source, stack, state);
  const identity: AnimationRootMotionDelta = {
    translation: [0, 0, 0],
    rotation: [0, 0, 0, 1],
  };
  const poses = (delta: AnimationRootMotionDelta) => [
    {
      id: target.id,
      kind: target.kind,
      pose: { ...delta, scale: [1, 1, 1] as [number, number, number] },
    },
  ];
  const trees = new Map<string, ReturnType<typeof poses>>();
  for (const tree of stack.trees) {
    const nodes = new Map(tree.nodes.map((n) => [n.id, n]));
    const cache = new Map<string, ReturnType<typeof poses>>();
    const evaluate = (id: string): ReturnType<typeof poses> => {
      const prior = cache.get(id);
      if (prior) return prior;
      const node = nodes.get(id)!;
      let result: ReturnType<typeof poses>;
      if (node.kind === 'clip')
        result = poses(
          consumeAnimationRootMotion(
            source,
            state.playbacks[node.playback.instanceId],
            target,
            identity,
            state.tick,
            toTick,
          ).actorDelta,
        );
      else {
        const children = [...node.children].sort(
            (a, b) => a.threshold - b.threshold,
          ),
          value = state.parameters[node.parameterId];
        if (value <= children[0].threshold)
          result = evaluate(children[0].nodeId);
        else if (value >= children.at(-1)!.threshold)
          result = evaluate(children.at(-1)!.nodeId);
        else {
          const right = children.findIndex((c) => c.threshold >= value),
            a = children[right - 1],
            b = children[right];
          result = composeAnimationPoseLayers(evaluate(a.nodeId), [
            {
              id: node.id,
              mode: 'override',
              mask: null,
              weight: (value - a.threshold) / (b.threshold - a.threshold),
              poses: evaluate(b.nodeId),
            },
          ]);
        }
      }
      cache.set(id, result);
      return result;
    };
    trees.set(tree.id, evaluate(tree.rootId));
  }
  const get = (id: string) => trees.get(id)!;
  const combined = composeAnimationPoseLayers(
    get(stack.baseTreeId),
    stack.layers.map((layer) => {
      const common = {
        id: layer.id,
        weight:
          typeof layer.weight === 'number'
            ? layer.weight
            : state.parameters[layer.weight.parameterId],
        mask:
          layer.mask === null
            ? null
            : layer.mask.filter(
                (m) => m.id === target.id && m.kind === target.kind,
              ),
        poses: get(layer.treeId),
      };
      return layer.mode === 'override'
        ? { ...common, mode: 'override' as const }
        : {
            ...common,
            mode: 'additive' as const,
            reference:
              layer.referenceTreeId === null
                ? poses(identity)
                : get(layer.referenceTreeId),
          };
    }),
  )[0].pose;
  const actorDelta = {
    translation: combined.translation,
    rotation: combined.rotation,
  };
  const sample = sampleAnimationLayerInstance(source, stack, {
    ...state,
    tick: toTick,
  });
  const rest = (
    target.kind === 'node'
      ? source.nodes
      : source.skeletons.flatMap((s) => s.bones)
  ).find((n) => n.id === target.id)!;
  const root = sample.poses.find(
    (p) => p.id === target.id && p.kind === target.kind,
  )!;
  root.pose = {
    ...root.pose,
    translation: [...rest.pose.translation],
    rotation: [...rest.pose.rotation],
  };
  // Palettes from the pre-extraction sample are deliberately not returned.
  return {
    actor: composeAnimationRootMotion(actor, actorDelta),
    actorDelta,
    sample: { poses: sample.poses },
  };
}

import type { AnimationSource } from '../contracts/animation-source.ts';
import type { AnimationInstance } from '../contracts/animation-bindings.ts';
import { sampleAnimationInstance } from './animation-instance-sampling.ts';
import type { AnimationSample } from './animation-sampler.ts';
import { composeAnimationPoseLayers } from './animation-pose-layers.ts';

export type AnimationBlendTree = {
  schemaVersion: '1.0.0';
  id: string;
  rootId: string;
  nodes: (
    | { id: string; kind: 'clip'; playback: AnimationInstance }
    | {
        id: string;
        kind: 'blend1d';
        parameterId: string;
        children: { threshold: number; nodeId: string }[];
      }
  )[];
};
/** Internal typed tree evaluator. Leaves keep their independent playback clocks.
 * 1D nodes linearly blend the two bracketing children, clamping outside the
 * authored range. Declaration order never determines thresholds or graph edges. */
export function sampleAnimationBlendTree(
  source: AnimationSource,
  tree: AnimationBlendTree,
  tick: number,
  parameters: Readonly<Record<string, number>>,
  extraChannels?: (playback: AnimationInstance) => AnimationSample['poses'],
) {
  const id = (value: string) =>
    typeof value === 'string' &&
    value.length <= 160 &&
    /^[a-z][a-z0-9_-]*:[a-z0-9][a-z0-9_./-]*$/.test(value);
  if (
    tree.schemaVersion !== '1.0.0' ||
    !id(tree.id) ||
    tree.nodes.length < 1 ||
    tree.nodes.length > 256 ||
    !Number.isSafeInteger(tick) ||
    tick < 0
  )
    throw new RangeError('Invalid blend tree identity, clock or budget.');
  const nodes = new Map(tree.nodes.map((node) => [node.id, node]));
  if (nodes.size !== tree.nodes.length || !nodes.has(tree.rootId))
    throw new RangeError('Duplicate tree node or unknown root.');
  const poses = new Map<string, AnimationSample['poses']>();
  let clock: number | undefined;
  for (const node of tree.nodes) {
    if (!id(node.id)) throw new RangeError('Invalid tree node identity.');
    if (node.kind === 'clip') {
      if (
        node.playback.animationId !== source.animationId ||
        (clock !== undefined &&
          clock !== node.playback.simulationTicksPerSecond)
      )
        throw new RangeError(
          'Tree leaves must share source and simulation clock.',
        );
      clock = node.playback.simulationTicksPerSecond;
      poses.set(node.id, [
        ...sampleAnimationInstance(source, node.playback, tick).poses,
        ...(extraChannels?.(node.playback) ?? []),
      ]);
    } else if (node.kind === 'blend1d') {
      if (
        !/^[a-z][a-z0-9_-]*$/.test(node.parameterId) ||
        node.parameterId.length > 80 ||
        !Object.hasOwn(parameters, node.parameterId) ||
        !Number.isFinite(parameters[node.parameterId])
      )
        throw new RangeError('Missing or invalid blend parameter.');
      if (
        node.children.length < 2 ||
        node.children.length > 64 ||
        new Set(node.children.map((c) => c.threshold)).size !==
          node.children.length
      )
        throw new RangeError('Invalid blend thresholds or child budget.');
      for (const child of node.children)
        if (!Number.isFinite(child.threshold) || !nodes.has(child.nodeId))
          throw new RangeError('Invalid blend child reference.');
    } else throw new RangeError('Unsupported blend node kind.');
  }
  const checked = new Map<string, number>(),
    visiting = new Set<string>();
  const depth = (nodeId: string): number => {
    if (visiting.has(nodeId)) throw new RangeError('Blend tree cycle.');
    if (checked.has(nodeId)) return checked.get(nodeId)!;
    visiting.add(nodeId);
    const node = nodes.get(nodeId)!;
    const value =
      node.kind === 'clip'
        ? 1
        : 1 + Math.max(...node.children.map((c) => depth(c.nodeId)));
    visiting.delete(nodeId);
    if (value > 16) throw new RangeError('Blend tree depth budget exceeded.');
    checked.set(nodeId, value);
    return value;
  };
  for (const node of tree.nodes) depth(node.id);
  const evaluate = (nodeId: string): AnimationSample['poses'] => {
    if (poses.has(nodeId)) return poses.get(nodeId)!;
    const node = nodes.get(nodeId)!;
    if (node.kind !== 'blend1d') throw new RangeError('Invalid blend node.');
    const children = [...node.children].sort(
        (a, b) => a.threshold - b.threshold,
      ),
      value = parameters[node.parameterId];
    let result: AnimationSample['poses'];
    if (value <= children[0].threshold) result = evaluate(children[0].nodeId);
    else if (value >= children.at(-1)!.threshold)
      result = evaluate(children.at(-1)!.nodeId);
    else {
      const right = children.findIndex((child) => child.threshold >= value),
        a = children[right - 1],
        b = children[right];
      const range = b.threshold - a.threshold;
      if (!Number.isFinite(range))
        throw new RangeError('Blend threshold range overflow.');
      result = composeAnimationPoseLayers(evaluate(a.nodeId), [
        {
          id: node.id,
          mode: 'override',
          mask: null,
          weight: (value - a.threshold) / range,
          poses: evaluate(b.nodeId),
        },
      ]);
    }
    poses.set(nodeId, result);
    return result;
  };
  return structuredClone(evaluate(tree.rootId));
}

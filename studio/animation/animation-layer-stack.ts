import { sampleAnimationBlendTree, type AnimationBlendTree } from './animation-blend-tree.ts';
import { composeAnimationPoseLayers, type AnimationPoseLayer, type AnimationPoseMask } from './animation-pose-layers.ts';
import type { AnimationSource } from '../contracts/animation-source.ts';
import type { AnimationSample } from './animation-sampler.ts';
import { animationSkinPalette } from './animation-skinning.ts';
import type { AnimationInstance } from '../contracts/animation-bindings.ts';
export type AnimationLayerChannels = {
  rest: AnimationSample['poses'];
  sample: (playback: AnimationInstance) => AnimationSample['poses'];
};

export type AnimationLayerStack = {
  schemaVersion: '1.0.0';
  id: string;
  baseTreeId: string;
  trees: AnimationBlendTree[];
  layers: ({
    id: string;
    treeId: string;
    weight: number | { parameterId: string };
    mask: AnimationPoseMask;
  } & (
    { mode: 'override' } | { mode: 'additive'; referenceTreeId: string | null }
  ))[];
};
/** Compose sampled trees in authored layer order, then compute the existing skin
 * palette. Rest or independently sampled reference trees define additive deltas. */
export function sampleAnimationLayerStack(
  source: AnimationSource,
  stack: AnimationLayerStack,
  tick: number,
  parameters: Readonly<Record<string, number>>,
  channels?: AnimationLayerChannels,
) {
  if (
    stack.schemaVersion !== '1.0.0' ||
    !/^[a-z][a-z0-9_-]*:[a-z0-9][a-z0-9_./-]*$/.test(stack.id) ||
    stack.id.length > 160 ||
    stack.trees.length < 1 ||
    stack.trees.length > 32 ||
    stack.layers.length > 32 ||
    stack.trees.reduce((n, t) => n + t.nodes.length, 0) > 256
  )
    throw new RangeError('Invalid layer stack identity or budget.');
  const trees = new Map<string, AnimationSample['poses']>(),
    instances = new Set<string>();
  let clock: number | undefined;
  for (const tree of stack.trees) {
    if (trees.has(tree.id)) throw new RangeError('Duplicate stack tree.');
    for (const node of tree.nodes)
      if (node.kind === 'clip') {
        if (instances.has(node.playback.instanceId))
          throw new RangeError('Duplicate stack leaf instance.');
        instances.add(node.playback.instanceId);
        if (
          clock !== undefined &&
          clock !== node.playback.simulationTicksPerSecond
        )
          throw new RangeError('Stack leaf clock mismatch.');
        clock = node.playback.simulationTicksPerSecond;
      }
    trees.set(
      tree.id,
      sampleAnimationBlendTree(
        source,
        tree,
        tick,
        parameters,
        channels?.sample,
      ),
    );
  }
  const get = (id: string) => {
    const poses = trees.get(id);
    if (!poses) throw new RangeError('Unknown layer tree reference.');
    return poses;
  };
  const rest: AnimationSample['poses'] = [
    ...(channels?.rest ?? []),
    ...source.nodes.map((node) => ({
      id: node.id,
      kind: 'node' as const,
      pose: node.pose,
    })),
    ...source.skeletons.flatMap((s) =>
      s.bones.map((b) => ({ id: b.id, kind: 'bone' as const, pose: b.pose })),
    ),
  ];
  const layers: AnimationPoseLayer[] = stack.layers.map((layer) => {
    const weight =
      typeof layer.weight === 'number'
        ? layer.weight
        : parameters[layer.weight.parameterId];
    if (
      typeof layer.weight !== 'number' &&
      (!/^[a-z][a-z0-9_-]*$/.test(layer.weight.parameterId) ||
        layer.weight.parameterId.length > 80 ||
        !Object.hasOwn(parameters, layer.weight.parameterId))
    )
      throw new RangeError('Missing layer weight parameter.');
    const common = {
      id: layer.id,
      weight,
      mask: layer.mask,
      poses: get(layer.treeId),
    };
    if (layer.mode === 'override') return { ...common, mode: 'override' };
    if (layer.mode !== 'additive')
      throw new RangeError('Unsupported layer mode.');
    return {
      ...common,
      mode: 'additive',
      reference:
        layer.referenceTreeId === null ? rest : get(layer.referenceTreeId),
    };
  });
  const poses = composeAnimationPoseLayers(get(stack.baseTreeId), layers);
  const local = new Map(poses.map((p) => [p.id, p.pose]));
  return {
    poses,
    palettes: source.skins.map((s) => ({
      skinId: s.id,
      bones: [...animationSkinPalette(source, s.id, local)].map(
        ([boneId, matrix]) => ({ boneId, matrix }),
      ),
    })),
  };
}

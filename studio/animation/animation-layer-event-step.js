/** Select event clocks from admitted layer definitions/checkpoints.
 * Each active tree contributes its greatest-weight leaf. Equal contributions
 * resolve by semantic instance ID. References never produce events; repeated
 * trees contribute once. Layers do not suppress the base gameplay clock.
 * @param {import('./animation-layer-stack.ts').AnimationLayerStack} stack
 * @param {import('../contracts/animation-bindings.ts').AnimationLayerInstance} state
 */
export function animationLayerEventPlaybacks(stack, state) {
  const active = new Set([stack.baseTreeId]);
  for (const layer of stack.layers) {
    const weight =
      typeof layer.weight === 'number'
        ? layer.weight
        : state.parameters[layer.weight.parameterId];
    if (!Number.isFinite(weight) || weight < 0 || weight > 1)
      throw Error('ANIMATION_EVENT_LAYER_WEIGHT');
    if (
      weight > 0 &&
      (layer.mask === null || layer.mask.some((m) => m.weight > 0))
    )
      active.add(layer.treeId);
  }
  const selected = new Map();
  for (const treeId of active) {
    const tree = stack.trees.find((t) => t.id === treeId);
    if (!tree) throw Error('ANIMATION_EVENT_TREE');
    const nodes = new Map(tree.nodes.map((n) => [n.id, n]));
    const cache = new Map();
    const visiting = new Set();
    const evaluate = (id, depth = 0) => {
      if (depth > 16 || visiting.has(id))
        throw Error('ANIMATION_EVENT_TREE_DEPTH');
      if (cache.has(id)) return cache.get(id);
      const node = nodes.get(id);
      if (!node) throw Error('ANIMATION_EVENT_TREE_NODE');
      visiting.add(id);
      const weights = new Map();
      if (node.kind === 'clip') weights.set(node.playback.instanceId, 1);
      else {
        const children = [...node.children].sort(
          (a, b) => a.threshold - b.threshold,
        );
        const value = state.parameters[node.parameterId];
        if (!Number.isFinite(value) || children.length < 2)
          throw Error('ANIMATION_EVENT_TREE_PARAMETER');
        let branches;
        if (value <= children[0].threshold)
          branches = [[children[0].nodeId, 1]];
        else if (value >= children.at(-1).threshold)
          branches = [[children.at(-1).nodeId, 1]];
        else {
          const right = children.findIndex((c) => c.threshold >= value);
          const a = children[right - 1],
            b = children[right];
          const ratio = (value - a.threshold) / (b.threshold - a.threshold);
          branches = [
            [a.nodeId, 1 - ratio],
            [b.nodeId, ratio],
          ];
        }
        for (const [child, contribution] of branches)
          if (contribution > 0)
            for (const [leaf, weight] of evaluate(child, depth + 1))
              weights.set(
                leaf,
                (weights.get(leaf) || 0) + contribution * weight,
              );
      }
      visiting.delete(id);
      cache.set(id, weights);
      return weights;
    };
    const ranked = [...evaluate(tree.rootId)].sort(
      (a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0),
    );
    const playback = state.playbacks[ranked[0]?.[0]];
    if (!playback) throw Error('ANIMATION_EVENT_LEAF');
    selected.set(playback.instanceId, playback);
  }
  return [...selected.values()].sort((a, b) =>
    a.instanceId < b.instanceId ? -1 : a.instanceId > b.instanceId ? 1 : 0,
  );
}

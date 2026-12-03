/** Shared with QuickJS. Resources and original definitions are admitted by the host.
 * @param {import('./animation-layer-stack.ts').AnimationLayerStack} definition
 * @param {import('../contracts/animation-bindings.ts').AnimationLayerInstance} previous
 * @param {number} tick
 * @param {Record<string, number>} updates
 * @param {(state: import('../contracts/animation-bindings.ts').AnimationInstance) => import('../contracts/animation-bindings.ts').AnimationInstance} validateLeaf
 * @returns {import('../contracts/animation-bindings.ts').AnimationLayerInstance}
 */
export function stepAnimationLayer(
  definition,
  previous,
  tick,
  updates,
  validateLeaf,
) {
  const record = (value) =>
    value && typeof value === 'object' && !Array.isArray(value);
  if (
    !record(previous) ||
    Object.keys(previous).sort().join(',') !==
      'instanceId,parameters,playbacks,schemaVersion,stackId,tick' ||
    previous.schemaVersion !== '1.0.0' ||
    previous.stackId !== definition.id ||
    typeof previous.instanceId !== 'string' ||
    previous.instanceId.length > 160 ||
    !/^animation-instance:[a-z0-9][a-z0-9_./-]*$/.test(previous.instanceId) ||
    !Number.isSafeInteger(previous.tick) ||
    previous.tick < 0 ||
    !Number.isSafeInteger(tick) ||
    (tick !== previous.tick && tick !== previous.tick + 1) ||
    !record(previous.parameters) ||
    !record(previous.playbacks) ||
    !record(updates)
  )
    throw new RangeError(
      'Layer requires its current or next fixed simulation tick.',
    );
  const next = JSON.parse(JSON.stringify(previous));
  const required = new Set(),
    weights = new Set(),
    instances = new Set();
  for (const tree of definition.trees)
    for (const node of tree.nodes) {
      if (node.kind === 'blend1d') required.add(node.parameterId);
      else if (node.kind === 'clip') {
        const original = node.playback,
          id = original.instanceId;
        if (instances.has(id) || !Object.hasOwn(previous.playbacks, id))
          throw new RangeError('Missing or duplicate layer leaf.');
        instances.add(id);
        const state = validateLeaf(previous.playbacks[id]);
        if (
          state.instanceId !== id ||
          state.clipId !== original.clipId ||
          state.animationId !== original.animationId ||
          state.simulationTicksPerSecond !==
            original.simulationTicksPerSecond ||
          state.loop !== original.loop ||
          state.anchorTick > previous.tick
        )
          throw new RangeError('Layer leaf definition or clock mismatch.');
        next.playbacks[id] = state;
      }
    }
  if (instances.size !== Object.keys(previous.playbacks).length)
    throw new RangeError('Unexpected layer leaf.');
  for (const layer of definition.layers)
    if (typeof layer.weight !== 'number') {
      required.add(layer.weight.parameterId);
      weights.add(layer.weight.parameterId);
    }
  for (const [id, value] of Object.entries(updates)) {
    if (
      !required.has(id) ||
      typeof value !== 'number' ||
      !Number.isFinite(value)
    )
      throw new RangeError('Invalid layer parameter update.');
    next.parameters[id] = value;
  }
  if (
    Object.keys(next.parameters).length > 128 ||
    Object.entries(next.parameters).some(
      ([id, value]) =>
        id.length > 80 ||
        !/^[a-z][a-z0-9_-]*$/.test(id) ||
        typeof value !== 'number' ||
        !Number.isFinite(value),
    )
  )
    throw new RangeError('Invalid layer parameters.');
  for (const id of required)
    if (!Object.hasOwn(next.parameters, id))
      throw new RangeError('Missing layer parameter.');
  for (const id of weights)
    if (next.parameters[id] < 0 || next.parameters[id] > 1)
      throw new RangeError('Layer weight is out of range.');
  next.tick = tick;
  return next;
}

/** Pure wire admission; source-dependent validation belongs to the resource loader.
 * @param {unknown} value
 * @returns {import('../contracts/animation-bindings.ts').AnimationNodeLayerBinding}
 */
export function parseAnimationNodeLayerBinding(value) {
  const object = (v, keys) =>
    !!v &&
    typeof v === 'object' &&
    !Array.isArray(v) &&
    Object.keys(v).length === keys.length &&
    keys.every((k) => Object.hasOwn(v, k));
  const path = (v, pattern) =>
    typeof v === 'string' &&
    v.length <= 240 &&
    pattern.test(v) &&
    v.split('/').every((p) => p && p !== '../animation' && p !== '..');
  const id = (v, prefix) =>
    typeof v === 'string' &&
    v.length <= 160 &&
    v.startsWith(prefix) &&
    /^[a-z][a-z0-9_-]*:[a-z0-9][a-z0-9_./-]*$/.test(v);
  if (
    !object(value, [
      'schemaVersion',
      'descriptorPath',
      'sourcePath',
      'meshBindingId',
      'layerStack',
    ]) ||
    value.schemaVersion !== '1.6.0' ||
    value.descriptorPath !== null ||
    !path(
      value.sourcePath,
      /^animations\/[a-zA-Z0-9_./-]+\.animation\.json$/,
    ) ||
    !id(value.meshBindingId, 'mesh-binding:') ||
    !object(value.layerStack, ['path', 'sourceHash', 'stackHash', 'state']) ||
    !path(
      value.layerStack.path,
      /^animations\/layers\/[a-z0-9][a-z0-9_-]*\.layers\.json$/,
    ) ||
    ![value.layerStack.sourceHash, value.layerStack.stackHash].every(
      (h) => typeof h === 'string' && /^[a-f0-9]{64}$/.test(h),
    ) ||
    !object(value.layerStack.state, [
      'schemaVersion',
      'instanceId',
      'stackId',
      'tick',
      'parameters',
      'playbacks',
    ])
  )
    throw Error('ANIMATION_NODE_LAYER_BINDING_INVALID');
  const state = value.layerStack.state;
  if (
    state.schemaVersion !== '1.0.0' ||
    !id(state.instanceId, 'animation-instance:') ||
    !id(state.stackId, '') ||
    !Number.isSafeInteger(state.tick) ||
    state.tick < 0 ||
    !state.parameters ||
    typeof state.parameters !== 'object' ||
    Array.isArray(state.parameters) ||
    !state.playbacks ||
    typeof state.playbacks !== 'object' ||
    Array.isArray(state.playbacks) ||
    Object.keys(state.parameters).length > 128 ||
    Object.keys(state.playbacks).length > 256
  )
    throw Error('ANIMATION_NODE_LAYER_BINDING_INVALID');
  return JSON.parse(JSON.stringify(value));
}

/** @param {unknown} value @param {unknown} mesh
 * @param {Record<string,{animationId:string,sourceHash:string,clipIds:string[],nodeMeshes?:Record<string,{resourceId:string}>}>} resources
 */
export function validateCapturedNodeLayerBinding(value, mesh, resources) {
  const binding = parseAnimationNodeLayerBinding(value),
    resource = resources?.[binding.sourcePath];
  if (
    !resource ||
    resource.sourceHash !== binding.layerStack.sourceHash ||
    resource.nodeMeshes?.[binding.meshBindingId]?.resourceId !== mesh ||
    !Object.keys(binding.layerStack.state.playbacks).length ||
    Object.values(binding.layerStack.state.playbacks).some(
      (p) =>
        p.animationId !== resource.animationId ||
        !resource.clipIds.includes(p.clipId),
    )
  )
    throw Error('ANIMATION_NODE_LAYER_CAPTURE_MISMATCH');
  return binding;
}

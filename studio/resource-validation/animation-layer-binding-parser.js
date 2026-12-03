/** @param {unknown} value @returns {import("../contracts/animation-bindings.ts").AnimationLayerBinding} */
export function parseAnimationLayerBinding(value) {
  const object = (v, keys) =>
    !!v &&
    typeof v === 'object' &&
    !Array.isArray(v) &&
    Object.keys(v).length === keys.length &&
    keys.every((key) => Object.hasOwn(v, key));
  const path = (v, regex, maximum = 512) =>
    typeof v === 'string' &&
    v.length <= maximum &&
    regex.test(v) &&
    v
      .split('/')
      .every((part) => part && part !== '../animation' && part !== '..');
  if (
    !object(value, [
      'schemaVersion',
      'descriptorPath',
      'sourcePath',
      'skinId',
      'layerStack',
    ]) ||
    value.schemaVersion !== '1.2.0' ||
    !path(
      value.descriptorPath,
      /^models\/imports\/animation-[a-f0-9]{32}\/animation\.import\.json$/,
    ) ||
    !path(
      value.sourcePath,
      /^animations\/[a-zA-Z0-9_./-]+\.animation\.json$/,
    ) ||
    typeof value.skinId !== 'string' ||
    value.skinId.length > 160 ||
    !/^[a-z][a-z0-9_-]*:[a-z0-9][a-z0-9_./-]*$/.test(value.skinId) ||
    !object(value.layerStack, ['path', 'sourceHash', 'stackHash', 'state']) ||
    !path(
      value.layerStack.path,
      /^animations\/layers\/[a-z0-9][a-z0-9_-]*\.layers\.json$/,
      240,
    ) ||
    ![value.layerStack.sourceHash, value.layerStack.stackHash].every(
      (hash) => typeof hash === 'string' && /^[a-f0-9]{64}$/.test(hash),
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
    throw new RangeError('ANIMATION_LAYER_BINDING_INVALID');
  return /** @type {import("../contracts/animation-bindings.ts").AnimationLayerBinding} */ (
    JSON.parse(JSON.stringify(value))
  );
}

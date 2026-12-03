import { parseAnimationNodeBinding } from './animation-node-binding-parser.js';
/** Pure structural admission; machine-dependent checkpoint validation runs at load.
 * @param {unknown} value
 * @returns {import('../contracts/animation-bindings.ts').AnimationNodeMachineBinding}
 */
export function parseAnimationNodeMachineBinding(value) {
  const object = (v, keys) =>
    v &&
    typeof v === 'object' &&
    !Array.isArray(v) &&
    Object.keys(v).length === keys.length &&
    keys.every((k) => Object.hasOwn(v, k));
  const fail = () => {
    throw Error('ANIMATION_NODE_MACHINE_BINDING_INVALID');
  };
  if (
    !object(value, [
      'schemaVersion',
      'descriptorPath',
      'sourcePath',
      'meshBindingId',
      'machine',
    ]) ||
    value.schemaVersion !== '1.7.0' ||
    !object(value.machine, ['path', 'sourceHash', 'machineHash', 'state'])
  )
    return fail();
  const m = value.machine;
  if (
    typeof m.path !== 'string' ||
    m.path.length > 240 ||
    !/^animations\/machines\/[a-z0-9][a-z0-9_-]*\.machine\.json$/.test(
      m.path,
    ) ||
    ![m.sourceHash, m.machineHash].every(
      (h) => typeof h === 'string' && /^[a-f0-9]{64}$/.test(h),
    ) ||
    !object(m.state, [
      'schemaVersion',
      'machineId',
      'instanceId',
      'tick',
      'stateId',
      'parameters',
      'playback',
      'transition',
    ]) ||
    m.state.schemaVersion !== '1.0.0' ||
    !Number.isSafeInteger(m.state.tick) ||
    m.state.tick < 0 ||
    !m.state.parameters ||
    typeof m.state.parameters !== 'object' ||
    Array.isArray(m.state.parameters) ||
    Object.keys(m.state.parameters).length > 128
  )
    return fail();
  parseAnimationNodeBinding({
    schemaVersion: '1.5.0',
    descriptorPath: value.descriptorPath,
    sourcePath: value.sourcePath,
    meshBindingId: value.meshBindingId,
    state: m.state.playback,
  });
  return JSON.parse(JSON.stringify(value));
}

/** @param {unknown} value @param {unknown} mesh
 * @param {Record<string,{animationId:string,sourceHash:string,clipIds:string[],nodeMeshes?:Record<string,{resourceId:string}>}>} resources
 */
export function validateCapturedNodeMachineBinding(value, mesh, resources) {
  const binding = parseAnimationNodeMachineBinding(value);
  const resource = resources?.[binding.sourcePath];
  const state = binding.machine.state;
  const playbacks = [
    state.playback,
    ...(state.transition
      ? [state.transition.blend.from, state.transition.blend.to]
      : []),
  ];
  if (
    !resource ||
    resource.sourceHash !== binding.machine.sourceHash ||
    resource.nodeMeshes?.[binding.meshBindingId]?.resourceId !== mesh ||
    playbacks.some(
      (p) =>
        p.animationId !== resource.animationId ||
        !resource.clipIds.includes(p.clipId),
    )
  )
    throw Error('ANIMATION_NODE_MACHINE_CAPTURE_MISMATCH');
  return binding;
}

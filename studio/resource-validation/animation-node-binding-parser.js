/** Pure protocol admission, suitable for both Studio and the native script host.
 * @param {unknown} value
 * @returns {import('../contracts/animation-bindings.ts').AnimationNodeBinding}
 */
export function parseAnimationNodeBinding(value) {
  const fail = () => {
    throw Error('ANIMATION_NODE_BINDING_INVALID');
  };
  const object = (v, keys) =>
    v &&
    typeof v === 'object' &&
    !Array.isArray(v) &&
    Object.keys(v).length === keys.length &&
    keys.every((k) => Object.hasOwn(v, k));
  const id = (v, prefix) =>
    typeof v === 'string' &&
    v.length <= 160 &&
    /^[a-z][a-z0-9_-]*:[a-z0-9][a-z0-9_./-]*$/.test(v) &&
    (!prefix || v.startsWith(prefix));
  const integer = (v, min, max) =>
    Number.isSafeInteger(v) && v >= min && v <= max;
  if (
    !object(value, [
      'schemaVersion',
      'descriptorPath',
      'sourcePath',
      'meshBindingId',
      'state',
    ])
  )
    return fail();
  const v =
    /** @type {import('../contracts/animation-bindings.ts').AnimationNodeBinding} */ (
      value
    );
  if (
    v.schemaVersion !== '1.5.0' ||
    v.descriptorPath !== null ||
    !id(v.meshBindingId, 'mesh-binding:') ||
    typeof v.sourcePath !== 'string' ||
    v.sourcePath.length > 240 ||
    !/^animations\/[a-zA-Z0-9_./-]+\.animation\.json$/.test(v.sourcePath) ||
    v.sourcePath
      .split('/')
      .some((p) => !p || p === '../animation' || p === '..')
  )
    return fail();
  const s = v.state;
  if (
    !object(s, [
      'schemaVersion',
      'instanceId',
      'animationId',
      'clipId',
      'simulationTicksPerSecond',
      'anchorTick',
      'positionTick',
      'speed',
      'playing',
      'loop',
    ]) ||
    s.schemaVersion !== '1.0.0' ||
    !id(s.instanceId, 'animation-instance:') ||
    !id(s.animationId) ||
    !id(s.clipId) ||
    !integer(s.simulationTicksPerSecond, 1, 48000) ||
    !integer(s.anchorTick, 0, Number.MAX_SAFE_INTEGER) ||
    typeof s.positionTick !== 'number' ||
    !Number.isFinite(s.positionTick) ||
    s.positionTick < 0 ||
    s.positionTick > Number.MAX_SAFE_INTEGER ||
    !object(s.speed, ['numerator', 'denominator']) ||
    !integer(s.speed.numerator, 0, 16000) ||
    !integer(s.speed.denominator, 1, 1000) ||
    s.speed.numerator > 16 * s.speed.denominator ||
    typeof s.playing !== 'boolean' ||
    typeof s.loop !== 'boolean'
  )
    return fail();
  return JSON.parse(JSON.stringify(v));
}

/** Fixed-tick control using captured source metadata, without IO.
 * @param {unknown} value
 * @param {{animationId:string,ticksPerSecond:number,clipIds:string[]}} resource
 * @param {number} tick
 * @param {import('../animation/animation-instance.ts').AnimationInstanceControl} control
 */
export function controlAnimationNodeBinding(value, resource, tick, control) {
  const binding = parseAnimationNodeBinding(value),
    state = binding.state;
  if (
    !resource ||
    resource.animationId !== state.animationId ||
    !Array.isArray(resource.clipIds) ||
    !resource.clipIds.includes(state.clipId) ||
    !Number.isSafeInteger(resource.ticksPerSecond) ||
    resource.ticksPerSecond < 1 ||
    resource.ticksPerSecond > 48000
  )
    throw Error('ANIMATION_RUNTIME_RESOURCE_MISSING');
  if (!Number.isSafeInteger(tick) || tick < state.anchorTick)
    throw Error('ANIMATION_RUNTIME_TICK_INVALID');
  const keys =
    control &&
    (control.kind === 'play' || control.kind === 'pause'
      ? ['kind']
      : control.kind === 'seek'
        ? ['kind', 'positionTick']
        : control.kind === 'speed'
          ? ['kind', 'numerator', 'denominator']
          : []);
  if (
    !keys?.length ||
    Object.keys(control).length !== keys.length ||
    keys.some((k) => !Object.hasOwn(control, k))
  )
    throw Error('ANIMATION_RUNTIME_CONTROL_INVALID');
  if (state.playing && state.speed.numerator !== 0) {
    const numerator =
      (tick - state.anchorTick) *
      resource.ticksPerSecond *
      state.speed.numerator;
    if (!Number.isSafeInteger(numerator))
      throw Error('ANIMATION_RUNTIME_TIME_OVERFLOW');
    state.positionTick +=
      numerator / (state.simulationTicksPerSecond * state.speed.denominator);
  }
  state.anchorTick = tick;
  if (control.kind === 'play') state.playing = true;
  else if (control.kind === 'pause') state.playing = false;
  else if (control.kind === 'seek') state.positionTick = control.positionTick;
  else
    state.speed = {
      numerator: control.numerator,
      denominator: control.denominator,
    };
  return parseAnimationNodeBinding(binding);
}

/** Validate mutable instance identity against the immutable captured mesh catalog.
 * @param {unknown} value @param {unknown} mesh @param {Record<string, any>} resources
 */
export function validateCapturedNodeBinding(value, mesh, resources) {
  const binding = parseAnimationNodeBinding(value),
    resource = resources?.[binding.sourcePath];
  const entry = resource?.nodeMeshes?.[binding.meshBindingId];
  if (
    !entry ||
    entry.resourceId !== mesh ||
    resource.animationId !== binding.state.animationId ||
    !resource.clipIds?.includes(binding.state.clipId)
  )
    throw Error('ANIMATION_NODE_CAPTURE_MISMATCH');
  return binding;
}

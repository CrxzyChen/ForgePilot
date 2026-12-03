/** Shared verbatim with the native script host; no filesystem or renderer state.
 * @param {unknown} value
 * @returns {import('../contracts/animation-bindings.ts').AnimationSceneBinding | undefined}
 */
export function parseAnimationSceneBinding(value) {
  if (value === undefined) return undefined;
  const fail = () => {
    throw new Error('ANIMATION_SCENE_BINDING_INVALID');
  };
  const object = (v, keys) =>
    v &&
    typeof v === 'object' &&
    !Array.isArray(v) &&
    Object.keys(v).length === keys.length &&
    keys.every((k) => Object.hasOwn(v, k));
  const id = (v) =>
    typeof v === 'string' &&
    v.length <= 160 &&
    /^[a-z][a-z0-9_-]*:[a-z0-9][a-z0-9_./-]*$/.test(v);
  const integer = (v, min, max) =>
    Number.isSafeInteger(v) && v >= min && v <= max;
  const path = (v, pattern) =>
    typeof v === 'string' &&
    v.length <= 512 &&
    pattern.test(v) &&
    v
      .split('/')
      .every((p) => p !== '../animation' && p !== '..' && p.length > 0);
  if (
    !object(value, [
      'schemaVersion',
      'descriptorPath',
      'sourcePath',
      'skinId',
      'state',
      ...(value?.schemaVersion === '1.1.0' ? ['machine'] : []),
      ...(value?.schemaVersion === '1.4.0' ? ['retarget'] : []),
      ...(['1.8.0', '1.9.0'].includes(value?.schemaVersion) ? ['sourceHash'] : []),
    ])
  )
    return fail();
  const v =
    /** @type {import('../contracts/animation-bindings.ts').AnimationSceneBinding} */ (
      value
    );
  if (
    !['1.0.0', '1.1.0', '1.3.0', '1.4.0', '1.8.0', '1.9.0'].includes(v.schemaVersion) ||
    !id(v.skinId) ||
    !(v.schemaVersion === '1.3.0' ||
    v.schemaVersion === '1.4.0' ||
    v.schemaVersion === '1.8.0' || v.schemaVersion === '1.9.0'
      ? v.descriptorPath === null
      : path(
          v.descriptorPath,
          /^models\/imports\/animation-[a-f0-9]{32}\/animation\.import\.json$/,
        )) ||
    !path(v.sourcePath, /^animations\/[a-zA-Z0-9_./-]+\.animation\.json$/)
  )
    return fail();
  if (
    (v.schemaVersion === '1.8.0' || v.schemaVersion === '1.9.0') &&
    (typeof v.sourceHash !== 'string' || !/^[a-f0-9]{64}$/.test(v.sourceHash))
  )
    return fail();
  const s = v.state;
  if (v.schemaVersion === '1.4.0') {
    const r = v.retarget;
    const hash = (h) => typeof h === 'string' && /^[a-f0-9]{64}$/.test(h);
    if (
      !object(r, [
        'sourcePath',
        'sourceHash',
        'targetHash',
        'profilePath',
        'profileHash',
      ]) ||
      !path(r.sourcePath, /^animations\/[a-zA-Z0-9_./-]+\.animation\.json$/) ||
      !path(
        r.profilePath,
        /^animations\/retarget\/[a-z0-9][a-z0-9_-]*\.retarget\.json$/,
      ) ||
      [v.sourcePath, r.sourcePath, r.profilePath].some((p) => p.length > 240) ||
      !hash(r.sourceHash) ||
      !hash(r.targetHash) ||
      !hash(r.profileHash) ||
      !v.skinId.startsWith('skin:')
    )
      return fail();
  }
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
    !id(s.instanceId) ||
    !s.instanceId.startsWith('animation-instance:') ||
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
  if (v.schemaVersion === '1.1.0') {
    const m = v.machine,
      c = m?.checkpoint,
      q = c?.state;
    if (
      !object(m, ['path', 'checkpoint']) ||
      !path(
        m.path,
        /^animations\/machines\/[a-z0-9][a-z0-9_-]*\.machine\.json$/,
      ) ||
      !object(c, ['sourceHash', 'machineHash', 'state']) ||
      ![c.sourceHash, c.machineHash].every(
        (h) => typeof h === 'string' && /^[a-f0-9]{64}$/.test(h),
      ) ||
      !object(q, [
        'schemaVersion',
        'machineId',
        'instanceId',
        'tick',
        'stateId',
        'parameters',
        'playback',
        'transition',
      ]) ||
      q.schemaVersion !== '1.0.0' ||
      !id(q.machineId) ||
      !id(q.stateId) ||
      q.instanceId !== s.instanceId ||
      !integer(q.tick, 0, Number.MAX_SAFE_INTEGER)
    )
      return fail();
    const equal = (a, b) =>
      a === b ||
      (a &&
        b &&
        typeof a === 'object' &&
        typeof b === 'object' &&
        Object.keys(a).length === Object.keys(b).length &&
        Object.keys(a).every((k) => Object.hasOwn(b, k) && equal(a[k], b[k])));
    if (!equal(q.playback, s)) return fail();
  }
  return JSON.parse(JSON.stringify(v));
}

/** Pure fixed-tick runtime control; resource metadata is supplied by the host.
 * @param {unknown} value
 * @param {{animationId:string,ticksPerSecond:number,clipIds:string[]}} resource
 * @param {number} tick
 * @param {import('../animation/animation-instance.ts').AnimationInstanceControl} control
 */
export function controlAnimationSceneBinding(value, resource, tick, control) {
  const binding = parseAnimationSceneBinding(value);
  if (
    !binding ||
    !resource ||
    resource.animationId !== binding.state.animationId ||
    !Array.isArray(resource.clipIds) ||
    !resource.clipIds.includes(binding.state.clipId) ||
    !Number.isSafeInteger(resource.ticksPerSecond) ||
    resource.ticksPerSecond < 1 ||
    resource.ticksPerSecond > 48000
  )
    throw new Error('ANIMATION_RUNTIME_RESOURCE_MISSING');
  if (binding.machine)
    throw new Error('ANIMATION_MACHINE_REQUIRES_PARAMETER_CONTROL');
  const state = binding.state;
  if (!Number.isSafeInteger(tick) || tick < state.anchorTick)
    throw new Error('ANIMATION_RUNTIME_TICK_INVALID');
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
    keys.some((key) => !Object.hasOwn(control, key))
  )
    throw new Error('ANIMATION_RUNTIME_CONTROL_INVALID');
  if (state.playing && state.speed.numerator !== 0) {
    const numerator =
      (tick - state.anchorTick) *
      resource.ticksPerSecond *
      state.speed.numerator;
    if (!Number.isSafeInteger(numerator))
      throw new Error('ANIMATION_RUNTIME_TIME_OVERFLOW');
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
  return parseAnimationSceneBinding(binding);
}

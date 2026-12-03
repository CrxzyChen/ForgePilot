/** Validate a script's derived binding against immutable admitted resources.
 * @param {any} animation @param {unknown} mesh @param {any} value
 * @param {Record<string, import('./animation-morph-resources.ts').AnimationMorphResource>} resources
 */
export function validateCapturedMorphHost(animation, mesh, value, resources) {
  const fail = () => {
    throw Error('ANIMATION_MORPH_STALE: captured resource mismatch');
  };
  const fields = [
    'schemaVersion',
    'sourceHash',
    'modelHash',
    'morphPath',
    'morphHash',
    'weights',
  ];
  const retargeted = value?.schemaVersion === '1.1.0';
  if (retargeted) fields.push('retarget');
  if (
    !value ||
    typeof value !== 'object' ||
    Array.isArray(value) ||
    Object.keys(value).length !== fields.length ||
    !fields.every((k) => Object.hasOwn(value, k)) ||
    (!retargeted && value.schemaVersion !== '1.0.0') ||
    typeof value.morphPath !== 'string' ||
    value.morphPath.length > 240 ||
    !/^animations\/morphs\/[a-z0-9][a-z0-9_-]*\.morph\.json$/.test(
      value.morphPath,
    ) ||
    ![value.sourceHash, value.modelHash, value.morphHash].every(
      (h) => typeof h === 'string' && /^[a-f0-9]{64}$/.test(h),
    ) ||
    !value.weights ||
    typeof value.weights !== 'object' ||
    Array.isArray(value.weights) ||
    Object.keys(value.weights).length > 64
  )
    return fail();
  const resource = resources?.[value.morphPath];
  if (
    !animation ||
    !(retargeted
      ? animation.schemaVersion === '1.4.0'
      : [
          '1.0.0',
          '1.1.0',
          '1.2.0',
          '1.3.0',
          '1.5.0',
          '1.6.0',
          '1.7.0',
        ].includes(animation.schemaVersion)) ||
    !resource ||
    resource.sourcePath !== animation.sourcePath ||
    resource.sourceHash !== value.sourceHash ||
    resource.modelHash !== value.modelHash ||
    resource.morphHash !== value.morphHash ||
    !(
      animation.schemaVersion === '1.5.0' ||
      animation.schemaVersion === '1.6.0' ||
      animation.schemaVersion === '1.7.0'
        ? (resource.source.meshes ?? [])
        : resource.source.skins
    ).some(
      (s) =>
        s.id ===
          (animation.schemaVersion === '1.5.0' ||
          animation.schemaVersion === '1.6.0' ||
          animation.schemaVersion === '1.7.0'
            ? animation.meshBindingId
            : animation.skinId) &&
        s.meshResourceId === mesh &&
        s.meshPartId === resource.definition.meshPartId,
    )
  )
    return fail();
  if (retargeted) {
    const driver = value.retarget;
    const captured = resource.retargets?.[driver?.profilePath];
    if (
      !driver ||
      typeof driver !== 'object' ||
      Array.isArray(driver) ||
      !captured ||
      Object.keys(driver).length !== 9 ||
      Object.keys(driver).some((key) => !Object.hasOwn(captured.driver, key)) ||
      Object.entries(captured.driver).some(
        ([key, entry]) => driver[key] !== entry,
      ) ||
      driver.sourcePath !== animation.retarget?.sourcePath ||
      driver.sourceHash !== animation.retarget?.sourceHash ||
      value.sourceHash !== animation.retarget?.targetHash
    )
      return fail();
  }
  for (const [id, weight] of Object.entries(value.weights))
    if (
      id.length > 160 ||
      !/^morph-target:[A-Za-z0-9_.:/-]+$/.test(id) ||
      typeof weight !== 'number' ||
      !Number.isFinite(weight) ||
      Math.abs(weight) > 1e6 ||
      !resource.definition.targets.some((t) => t.id === id)
    )
      return fail();
  return value;
}

/** Replace one instance override; null restores the sampled track/default.
 * @param {any} animation @param {unknown} mesh @param {any} binding
 * @param {Record<string, import('./animation-morph-resources.ts').AnimationMorphResource>} resources
 * @param {string} targetId @param {number|null} weight
 */
export function controlAnimationMorph(
  animation,
  mesh,
  binding,
  resources,
  targetId,
  weight,
) {
  validateCapturedMorphHost(animation, mesh, binding, resources);
  if (
    !resources[binding.morphPath].definition.targets.some(
      (t) => t.id === targetId,
    ) ||
    (weight !== null &&
      (typeof weight !== 'number' ||
        !Number.isFinite(weight) ||
        Math.abs(weight) > 1e6))
  )
    throw Error('ANIMATION_MORPH_CONTROL_INVALID');
  const weights = { ...binding.weights };
  if (weight === null) delete weights[targetId];
  else weights[targetId] = weight;
  return { ...binding, weights };
}

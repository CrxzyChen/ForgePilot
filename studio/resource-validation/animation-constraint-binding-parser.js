/** Pure, serializable binding parser suitable for renderer and native script host.
 * @param {unknown} value
 * @returns {import('../contracts/animation-bindings.ts').AnimationConstraintBinding}
 */
export function parseConstraintBinding(value) {
  const fail = () => {
    throw new Error('ANIMATION_CONSTRAINT_BINDING_INVALID');
  };
  const record = (v, keys) =>
    v &&
    typeof v === 'object' &&
    !Array.isArray(v) &&
    Object.keys(v).length === keys.length &&
    keys.every((k) => Object.hasOwn(v, k));
  const hash = (v) => typeof v === 'string' && /^[a-f0-9]{64}$/.test(v);
  const vector = (v) =>
    Array.isArray(v) &&
    v.length === 3 &&
    v.every((x) => Number.isFinite(x) && Math.abs(x) <= 1e9);
  if (
    !record(value, [
      'schemaVersion',
      'sourceHash',
      'constraintPath',
      'constraintHash',
      'overrides',
    ])
  )
    return fail();
  const v =
    /** @type {import('../contracts/animation-bindings.ts').AnimationConstraintBinding} */ (
      value
    );
  if (
    v.schemaVersion !== '1.0.0' ||
    !hash(v.sourceHash) ||
    !hash(v.constraintHash) ||
    typeof v.constraintPath !== 'string' ||
    v.constraintPath.length > 240 ||
    !/^animations\/constraints\/[a-z0-9][a-z0-9_-]*\.constraints\.json$/.test(
      v.constraintPath,
    ) ||
    !Array.isArray(v.overrides) ||
    v.overrides.length > 128
  )
    return fail();
  const ids = new Set();
  for (const o of v.overrides) {
    if (
      !record(o, ['id', 'target', 'pole', 'weight', 'enabled']) ||
      typeof o.id !== 'string' ||
      o.id.length > 160 ||
      !/^constraint:[A-Za-z0-9_.:/-]+$/.test(o.id) ||
      ids.has(o.id) ||
      !vector(o.target) ||
      !vector(o.pole) ||
      !Number.isFinite(o.weight) ||
      o.weight < 0 ||
      o.weight > 1 ||
      typeof o.enabled !== 'boolean'
    )
      return fail();
    ids.add(o.id);
  }
  return JSON.parse(JSON.stringify(v));
}

/** Update one admitted constraint in runtime state. Null restores authored values.
 * @param {unknown} value
 * @param {import('../animation/animation-constraint-resources.ts').AnimationConstraintResource | undefined} resource
 * @param {string} constraintId
 * @param {Omit<import('../contracts/animation-bindings.ts').AnimationConstraintOverride, 'id'> | null} control
 */
export function controlAnimationConstraint(
  value,
  resource,
  constraintId,
  control,
) {
  const binding = parseConstraintBinding(value);
  if (
    !resource ||
    resource.sourceHash !== binding.sourceHash ||
    resource.constraintHash !== binding.constraintHash ||
    resource.constraintPath !== binding.constraintPath
  )
    throw Error('ANIMATION_CONSTRAINT_STALE');
  const known = new Set(resource.definition.constraints.map((c) => c.id));
  if (
    !known.has(constraintId) ||
    binding.overrides.some((o) => !known.has(o.id))
  )
    throw Error('ANIMATION_CONSTRAINT_OVERRIDE: unknown constraint');
  if (
    control !== null &&
    (!control ||
      typeof control !== 'object' ||
      Array.isArray(control) ||
      Object.keys(control).sort().join(',') !== 'enabled,pole,target,weight')
  )
    throw Error('ANIMATION_CONSTRAINT_CONTROL_INVALID');
  const overrides = binding.overrides.filter((o) => o.id !== constraintId);
  if (control !== null) overrides.push({ ...control, id: constraintId });
  overrides.sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  return parseConstraintBinding({ ...binding, overrides });
}

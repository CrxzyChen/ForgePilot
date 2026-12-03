import type { AnimationMorphRetargetBinding } from '../contracts/animation-bindings.ts';
import { ANIMATION_MORPH_BINDING_SCHEMA, parseAnimationMorphBinding } from './animation-morph-binding.ts';

const hash = { type: 'string', pattern: '^[a-f0-9]{64}$' };
const path = (pattern: string) => ({ type: 'string', pattern, maxLength: 240 });
const driver = {
  sourcePath: path('^animations/[A-Za-z0-9_./-]+\\.animation\\.json$'),
  sourceHash: hash,
  skinId: {
    type: 'string',
    pattern: '^skin:[A-Za-z0-9_.:/-]+$',
    maxLength: 160,
  },
  modelPath: path('^models/[A-Za-z0-9_./-]+\\.model\\.json$'),
  modelHash: hash,
  morphPath: ANIMATION_MORPH_BINDING_SCHEMA.properties.morphPath,
  morphHash: hash,
  profilePath: path(
    '^animations/morph-retarget/[a-z0-9][a-z0-9_-]*\\.morph-retarget\\.json$',
  ),
  profileHash: hash,
};
export const ANIMATION_MORPH_RETARGET_BINDING_SCHEMA = {
  ...ANIMATION_MORPH_BINDING_SCHEMA,
  required: [...ANIMATION_MORPH_BINDING_SCHEMA.required, 'retarget'],
  properties: {
    ...ANIMATION_MORPH_BINDING_SCHEMA.properties,
    schemaVersion: { const: '1.1.0' },
    retarget: {
      type: 'object',
      additionalProperties: false,
      required: Object.keys(driver),
      properties: driver,
    },
  },
};
/** Browser-safe strict envelope validation; live file admission is separate. */
export function parseAnimationMorphRetargetBinding(
  value: unknown,
): AnimationMorphRetargetBinding {
  const fail = (): never => {
    throw Error('ANIMATION_MORPH_RETARGET_BINDING');
  };
  if (!value || typeof value !== 'object' || Array.isArray(value))
    return fail();
  const v = value as AnimationMorphRetargetBinding;
  const { retarget, schemaVersion, ...base } = v;
  if (
    schemaVersion !== '1.1.0' ||
    !retarget ||
    typeof retarget !== 'object' ||
    Array.isArray(retarget)
  )
    return fail();
  parseAnimationMorphBinding({ ...base, schemaVersion: '1.0.0' });
  if (
    Object.keys(retarget).length !== Object.keys(driver).length ||
    Object.keys(retarget).some((key) => !Object.hasOwn(driver, key))
  )
    return fail();
  for (const [key, schema] of Object.entries(driver)) {
    const field = retarget[key as keyof typeof retarget];
    if (
      typeof field !== 'string' ||
      !new RegExp(schema.pattern).test(field) ||
      field.length > ('maxLength' in schema ? schema.maxLength : 64)
    )
      return fail();
    if (
      key.endsWith('Path') &&
      field
        .split('/')
        .some((part) => !part || part === '../animation' || part === '..')
    )
      return fail();
  }
  return structuredClone(v);
}
export function parseSceneAnimationMorphBinding(value: unknown) {
  return (value as { schemaVersion?: string })?.schemaVersion === '1.1.0'
    ? parseAnimationMorphRetargetBinding(value)
    : parseAnimationMorphBinding(value);
}

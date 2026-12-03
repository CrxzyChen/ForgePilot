import { deferredSchemaValidator } from '../resource-validation/deferred-schema-validator.ts';
import { Ajv2020 } from 'ajv/dist/2020.js';
import { retargetAnimationMorphWeights, type AnimationMorphRetargetProfile } from './animation-morph-retarget.ts';
import type { AnimationMorphSet } from './animation-morph.ts';
const id = (kind: string) => ({
  type: 'string',
  pattern: `^${kind}:[A-Za-z0-9_.:/-]+$`,
  maxLength: 160,
});
const scalar = { type: 'number', minimum: -1e6, maximum: 1e6 };
export const ANIMATION_MORPH_RETARGET_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: [
    'schemaVersion',
    'id',
    'sourceMorphId',
    'targetMorphId',
    'mapping',
  ],
  properties: {
    schemaVersion: { const: '1.0.0' },
    id: id('morph-retarget'),
    sourceMorphId: id('morph-set'),
    targetMorphId: id('morph-set'),
    mapping: {
      type: 'array',
      minItems: 1,
      maxItems: 64,
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['sourceTargetId', 'targetTargetId', 'scale', 'bias'],
        properties: {
          sourceTargetId: id('morph-target'),
          targetTargetId: id('morph-target'),
          scale: scalar,
          bias: scalar,
        },
      },
    },
  },
};
const validate = deferredSchemaValidator(() => new Ajv2020().compile(ANIMATION_MORPH_RETARGET_SCHEMA));
export function parseAnimationMorphRetarget(
  text: string,
  source: AnimationMorphSet,
  target: AnimationMorphSet,
) {
  if (text.length > 256 * 1024) throw Error('ANIMATION_MORPH_RETARGET_BUDGET');
  const value: unknown = JSON.parse(text);
  if (!validate.validate(value))
    throw Error(
      `ANIMATION_MORPH_RETARGET_SCHEMA: ${validate.validate.errors?.[0]?.message}`,
    );
  const profile = value as AnimationMorphRetargetProfile;
  retargetAnimationMorphWeights(source, target, {}, profile);
  return profile;
}

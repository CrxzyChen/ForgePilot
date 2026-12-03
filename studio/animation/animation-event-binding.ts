import { deferredSchemaValidator } from '../resource-validation/deferred-schema-validator.ts';
import { Ajv2020 } from 'ajv/dist/2020.js';
import schema from '../../schemas/animation-event-binding.schema.json' with { type: 'json' };
import { AnimationSourceError } from '../contracts/animation-source.ts';
import { animationDiagnosticPath } from '../resource-validation/animation-diagnostic.ts';
export type AnimationEventBinding = {
  schemaVersion: '1.0.0';
  eventPath: string;
  sourceHash: string;
  eventHash: string;
};
export const ANIMATION_EVENT_BINDING_SCHEMA = schema;
const validate = deferredSchemaValidator(() => new Ajv2020({
  allErrors: true,
}).compile<AnimationEventBinding>(schema));
export function parseAnimationEventBinding(
  value: unknown,
): AnimationEventBinding {
  if (!validate.validate(value))
    throw new AnimationSourceError(
      (validate.validate.errors ?? []).slice(0, 32).map((e) => ({
        code: 'ANIMATION_EVENT_BINDING',
        path: animationDiagnosticPath(e),
        message: e.message ?? 'Invalid event binding.',
      })),
    );
  return structuredClone(value);
}

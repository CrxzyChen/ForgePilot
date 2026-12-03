import { deferredSchemaValidator } from '../resource-validation/deferred-schema-validator.ts';
import { Ajv2020 } from 'ajv/dist/2020.js';
import schema from '../../schemas/animation-constraints.schema.json' with { type: 'json' };
import { AnimationSourceError, type AnimationSource } from '../contracts/animation-source.ts';
import { animationDiagnosticPath } from '../resource-validation/animation-diagnostic.ts';
import { solveTwoBonePose } from './animation-ik-pose.ts';
import type { AnimationConstraintSet } from './animation-constraints.ts';
export const ANIMATION_CONSTRAINTS_SCHEMA = schema;
const validate = deferredSchemaValidator(() => new Ajv2020({
  allErrors: true,
}).compile<AnimationConstraintSet>(schema));
export function parseAnimationConstraints(
  text: string,
  source: AnimationSource,
): AnimationConstraintSet {
  const fail = (path: string, message: string): never => {
    throw new AnimationSourceError([
      { code: 'ANIMATION_CONSTRAINT', path, message },
    ]);
  };
  if (Buffer.byteLength(text, 'utf8') > 256 * 1024)
    fail('/', 'Constraint resource exceeds 256 KiB');
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    fail('/', 'Invalid constraint JSON');
  }
  if (!validate.validate(value))
    throw new AnimationSourceError(
      (validate.validate.errors ?? []).slice(0, 32).map((e) => ({
        code: 'ANIMATION_CONSTRAINT_SHAPE',
        path: animationDiagnosticPath(e),
        message: e.message ?? 'Invalid constraint field',
      })),
    );
  if (value.animationId !== source.animationId)
    fail('/animationId', 'Animation identity mismatch');
  const ids = new Set<string>();
  for (const [index, constraint] of value.constraints.entries()) {
    if (ids.has(constraint.id))
      fail(`/constraints/${index}/id`, 'Duplicate constraint identity');
    ids.add(constraint.id);
    const skeleton = source.skeletons.find(
      (s) => s.id === constraint.skeletonId,
    );
    if (!skeleton) fail(`/constraints/${index}/skeletonId`, 'Unknown skeleton');
    // Disabled entries also retain valid references and solve domains.
    try {
      solveTwoBonePose(skeleton!, new Map(), constraint);
    } catch (error) {
      fail(`/constraints/${index}`, String(error));
    }
  }
  return value;
}

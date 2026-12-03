import { deferredSchemaValidator } from '../resource-validation/deferred-schema-validator.ts';
import { Ajv2020 } from 'ajv/dist/2020.js';
import schema from '../../schemas/animation-retarget.schema.json' with { type: 'json' };
import { AnimationSourceError, type AnimationSource } from '../contracts/animation-source.ts';
import { animationDiagnosticPath } from '../resource-validation/animation-diagnostic.ts';
import { animationRetargetSkeletons, type AnimationRetargetProfile } from './animation-retarget-profile.ts';
import { retargetAnimationPose } from './animation-retarget.ts';

export const ANIMATION_RETARGET_SCHEMA = schema;
const validate = deferredSchemaValidator(() => new Ajv2020({
  allErrors: true,
}).compile<AnimationRetargetProfile>(schema));
export function parseAnimationRetargetProfile(
  text: string,
  source: AnimationSource,
  target: AnimationSource,
): AnimationRetargetProfile {
  const fail = (path: string, message: string): never => {
    throw new AnimationSourceError([
      { code: 'ANIMATION_RETARGET', path, message },
    ]);
  };
  if (Buffer.byteLength(text, 'utf8') > 256 * 1024)
    fail('/', 'Retarget resource exceeds 256 KiB');
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    fail('/', 'Invalid retarget JSON');
  }
  if (!validate.validate(value))
    throw new AnimationSourceError(
      (validate.validate.errors ?? []).slice(0, 32).map((e) => ({
        code: 'ANIMATION_RETARGET_SHAPE',
        path: animationDiagnosticPath(e),
        message: e.message ?? 'Invalid retarget field',
      })),
    );
  try {
    const { sourceSkeleton, targetSkeleton } = animationRetargetSkeletons(
      source,
      target,
      value,
    );
    retargetAnimationPose(
      sourceSkeleton,
      targetSkeleton,
      new Map(),
      value.mapping,
    );
  } catch (error) {
    fail('/', String(error));
  }
  return value;
}

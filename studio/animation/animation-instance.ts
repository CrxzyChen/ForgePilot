import { deferredSchemaValidator } from '../resource-validation/deferred-schema-validator.ts';
import type { AnimationInstance } from '../contracts/animation-bindings.ts';
import { animationDiagnosticPath } from '../resource-validation/animation-diagnostic.ts';
import { Ajv2020 } from 'ajv/dist/2020.js';
import { AnimationSourceError, type AnimationSource } from '../contracts/animation-source.ts';
import { animationInstancePosition } from './animation-instance-sampling.ts';
export {
  animationInstancePosition,
  sampleAnimationInstance,
} from './animation-instance-sampling.ts';

import instanceSchema from '../../schemas/animation-instance.schema.json' with { type: 'json' };
export const ANIMATION_INSTANCE_SCHEMA = instanceSchema;
const validate = deferredSchemaValidator(() => new Ajv2020().compile<AnimationInstance>(
  ANIMATION_INSTANCE_SCHEMA,
));
export function parseAnimationInstance(
  text: string,
  source: AnimationSource,
): AnimationInstance {
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    throw new AnimationSourceError([
      {
        code: 'ANIMATION_INSTANCE_JSON',
        path: '/',
        message: 'Invalid instance JSON.',
      },
    ]);
  }
  if (!validate.validate(value))
    throw new AnimationSourceError([
      {
        code: 'ANIMATION_INSTANCE_SHAPE',
        path: animationDiagnosticPath(validate.validate.errors?.[0]),
        message: validate.validate.errors?.[0]?.message ?? 'Invalid instance.',
      },
    ]);
  if (
    value.animationId !== source.animationId ||
    !source.clips.some((c) => c.id === value.clipId)
  )
    throw new AnimationSourceError([
      {
        code: 'ANIMATION_REFERENCE',
        path: '/clipId',
        message:
          'Instance must reference this animation source and an existing clip.',
      },
    ]);
  if (value.speed.numerator > 16 * value.speed.denominator)
    throw new AnimationSourceError([
      {
        code: 'ANIMATION_INSTANCE_SPEED',
        path: '/speed',
        message: 'Playback speed must be between zero and 16.',
      },
    ]);
  return value;
}

export type AnimationInstanceControl =
  | { kind: 'play' | 'pause' }
  | { kind: 'seek'; positionTick: number }
  | { kind: 'speed'; numerator: number; denominator: number };
export function controlAnimationInstance(
  source: AnimationSource,
  state: AnimationInstance,
  tick: number,
  control: AnimationInstanceControl,
): AnimationInstance {
  if (!control || typeof control !== 'object' || Array.isArray(control))
    throw new TypeError('Invalid animation control.');
  const fields =
    control.kind === 'play' || control.kind === 'pause'
      ? ['kind']
      : control.kind === 'seek'
        ? ['kind', 'positionTick']
        : control.kind === 'speed'
          ? ['kind', 'numerator', 'denominator']
          : [];
  if (
    !fields.length ||
    Object.keys(control).length !== fields.length ||
    fields.some((key) => !Object.hasOwn(control, key))
  )
    throw new TypeError('Invalid animation control fields.');
  const next = structuredClone(state);
  next.positionTick = animationInstancePosition(source, state, tick);
  next.anchorTick = tick;
  if (control.kind === 'play') next.playing = true;
  else if (control.kind === 'pause') next.playing = false;
  else if (control.kind === 'seek') next.positionTick = control.positionTick;
  else if (control.kind === 'speed')
    next.speed = {
      numerator: control.numerator,
      denominator: control.denominator,
    };
  return parseAnimationInstance(JSON.stringify(next), source);
}

import type { AnimationRootMotionBinding } from '../contracts/animation-bindings.ts';
import { parseRootMotionBinding } from './animation-root-motion-binding-parser.js';
import schema from '../../schemas/animation-root-motion-binding.schema.json' with { type: 'json' };

export const ANIMATION_ROOT_MOTION_BINDING_SCHEMA = schema;
export function parseAnimationRootMotionBinding(
  value: unknown,
): AnimationRootMotionBinding {
  return parseRootMotionBinding(value) as AnimationRootMotionBinding;
}

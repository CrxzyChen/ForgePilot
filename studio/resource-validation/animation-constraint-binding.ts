import type { AnimationConstraintBinding } from '../contracts/animation-bindings.ts';
import { parseConstraintBinding } from './animation-constraint-binding-parser.js';
export function parseAnimationConstraintBinding(
  value: unknown,
): AnimationConstraintBinding {
  return parseConstraintBinding(value);
}

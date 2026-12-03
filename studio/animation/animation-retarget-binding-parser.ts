import { parseAnimationSceneBinding } from '../resource-validation/animation-scene-binding-parser.js';
import type { AnimationRetargetBinding } from '../contracts/animation-bindings.ts';
/** Browser-safe parser shared with scene admission and the native script host. */
export function parseRetargetBinding(value: unknown): AnimationRetargetBinding {
  const binding = parseAnimationSceneBinding(value);
  if (binding?.schemaVersion !== '1.4.0')
    throw Error('ANIMATION_RETARGET_BINDING_INVALID');
  return binding;
}

import { MODEL_SOURCE_SAFETY_BYTES } from '../model/model-recipe.ts';
import { ANIMATION_RESOURCE_SAFETY } from '../contracts/animation-resource-safety.ts';

/** Animation dependencies must admit every model accepted by the authoring parser. */
export function animationTextResourceBudget(path: string) {
  return path.startsWith('models/') && path.endsWith('.model.json')
    ? MODEL_SOURCE_SAFETY_BYTES
    : path.startsWith('animations/') && path.endsWith('.animation.json')
      ? ANIMATION_RESOURCE_SAFETY.sourceBytes
      : ANIMATION_RESOURCE_SAFETY.metadataBytes;
}

import { deferredSchemaValidator } from '../resource-validation/deferred-schema-validator.ts';
import { ANIMATION_RESOURCE_SAFETY } from '../contracts/animation-resource-safety.ts';
import type { AnimationRetargetBinding } from '../contracts/animation-bindings.ts';
import { ANIMATION_RETARGET_BINDING_SCHEMA } from './animation-retarget-binding-schema.ts';
export { ANIMATION_RETARGET_BINDING_SCHEMA } from './animation-retarget-binding-schema.ts';
import { Ajv2020 } from 'ajv/dist/2020.js';
import { parseAnimationInstance } from './animation-instance.ts';

import { parseAnimationSource } from '../resource-validation/animation-source.ts';
import { parseAnimationRetargetProfile } from './animation-retarget-parser.ts';
import { type AnimationRetargetProfile } from './animation-retarget-profile.ts';

import type { AnimationSource } from '../contracts/animation-source.ts';
const validate = deferredSchemaValidator(() => new Ajv2020().compile<AnimationRetargetBinding>(
  ANIMATION_RETARGET_BINDING_SCHEMA,
));
export function parseAnimationRetargetBinding(
  value: unknown,
): AnimationRetargetBinding {
  if (!validate.validate(value)) throw Error('ANIMATION_RETARGET_BINDING_INVALID');
  for (const p of [
    value.sourcePath,
    value.retarget.sourcePath,
    value.retarget.profilePath,
  ])
    if (p.split('/').some((part) => !part || part === '.' || part === '..'))
      throw Error('ANIMATION_RETARGET_BINDING_PATH');
  return structuredClone(value);
}
export type AnimationRetargetResource = {
  binding: AnimationRetargetBinding;
  source: AnimationSource;
  target: AnimationSource;
  profile: AnimationRetargetProfile;
};
/** Caller must use a project-contained bounded reader. All revisions are checked before parsing. */
export function resolveAnimationRetargetBinding(
  value: unknown,
  meshResourceId: string,
  read: (path: string) => { source: string; hash: string } | null,
): AnimationRetargetResource {
  const binding = parseAnimationRetargetBinding(value);
  const checked = (path: string, hash: string, limit: number) => {
    const file = read(path);
    if (!file || file.hash !== hash) throw Error('ANIMATION_RETARGET_STALE');
    if (Buffer.byteLength(file.source, 'utf8') > limit)
      throw Error('ANIMATION_RETARGET_BUDGET');
    return file.source;
  };
  const sourceText = checked(
    binding.retarget.sourcePath,
    binding.retarget.sourceHash,
    ANIMATION_RESOURCE_SAFETY.sourceBytes,
  );
  const targetText = checked(
    binding.sourcePath,
    binding.retarget.targetHash,
    ANIMATION_RESOURCE_SAFETY.sourceBytes,
  );
  const profileText = checked(
    binding.retarget.profilePath,
    binding.retarget.profileHash,
    256 * 1024,
  );
  const source = parseAnimationSource(sourceText),
    target = parseAnimationSource(targetText);
  const profile = parseAnimationRetargetProfile(profileText, source, target);
  binding.state = parseAnimationInstance(JSON.stringify(binding.state), source);
  const skin = target.skins.find((s) => s.id === binding.skinId);
  if (
    !skin ||
    skin.meshResourceId !== meshResourceId ||
    skin.skeletonId !== profile.targetSkeletonId
  )
    throw Error('ANIMATION_RETARGET_SKIN: target mesh/skeleton mismatch');
  return { binding, source, target, profile };
}
export { sampleAnimationRetargetBinding } from './animation-retarget-binding-sampling.ts';

import { parseAnimationSource } from '../resource-validation/animation-source.ts';
import type { AnimationSource } from '../contracts/animation-source.ts';

/** Pure explicit migration; persist only through the ordinary preview/ChangeSet path. */
export function migrateAnimationSourceTo11(
  sourceText: string,
): AnimationSource {
  const source = parseAnimationSource(sourceText);
  if (source.schemaVersion === '1.2.0' || source.schemaVersion === '1.3.0')
    throw new Error(
      'ANIMATION_MIGRATION_DOWNGRADE: Source 1.2/1.3 cannot be implicitly downgraded to 1.1.',
    );
  if (source.schemaVersion === '1.1.0') return source;
  return parseAnimationSource(
    JSON.stringify({
      ...source,
      schemaVersion: '1.1.0',
      skins: source.skins.map((skin) => ({
        ...skin,
        bindingMode: 'rest-pose',
      })),
    }),
  );
}

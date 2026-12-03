import { parseAnimationNodeMachineBinding } from '../resource-validation/animation-node-machine-binding-parser.js';
import { readSceneAnimationMorphResource } from './animation-scene-morph-resource.ts';
import { isDeepStrictEqual } from 'node:util';
import { parseAnimationSceneBinding } from '../resource-validation/animation-scene-binding-parser.js';
import { parseAnimationNodeBinding } from '../resource-validation/animation-node-binding-parser.js';
import { parseAnimationNodeLayerBinding } from '../resource-validation/animation-node-layer-binding-parser.js';
import { parseAnimationLayerBinding } from '../resource-validation/animation-layer-binding-parser.js';
import { validateCapturedMorphHost } from './animation-morph-captured.js';
import type { AnimationSource } from '../contracts/animation-source.ts';
import type { AnimationMorphSet } from './animation-morph.ts';
import { parseAnimationRetargetBinding } from './animation-retarget-binding.ts';

export type AnimationMorphResource = {
  sourcePath: string;
  sourceHash: string;
  source: AnimationSource;
  morphPath: string;
  morphHash: string;
  modelHash: string;
  definition: AnimationMorphSet;
  retargets?: Record<
    string,
    NonNullable<ReturnType<typeof readSceneAnimationMorphResource>['retarget']>
  >;
};
/** Capture resource contents separately from mutable instance overrides. */
export function animationMorphResources(
  root: string,
  documents: readonly {
    objects: readonly {
      enabled?: boolean;
      components: readonly {
        enabled?: boolean;
        type: string;
        data: Record<string, unknown>;
      }[];
    }[];
  }[],
) {
  const resources: Record<string, AnimationMorphResource> = {};
  const revisions: Record<string, string> = {};
  let total = 0;
  for (const document of documents)
    for (const object of document.objects) {
      if (object.enabled === false) continue;
      for (const component of object.components) {
        if (
          component.enabled === false ||
          component.type !== 'render:mesh3d' ||
          component.data.morph === undefined
        )
          continue;
        const admitted = readSceneAnimationMorphResource(
          root,
          component.data.animation,
          component.data.mesh,
          component.data.morph,
        );
        const b = admitted.binding;
        const entry: AnimationMorphResource = {
          sourcePath: admitted.sourcePath,
          sourceHash: b.sourceHash,
          source: admitted.source,
          morphPath: b.morphPath,
          morphHash: b.morphHash,
          modelHash: b.modelHash,
          definition: admitted.definition,
        };
        const previous = resources[b.morphPath];
        const { retargets, ...base } = previous ?? {};
        if (previous) {
          if (!isDeepStrictEqual(base, entry))
            throw Error('ANIMATION_MORPH_STALE: conflicting resource');
        }
        if (retargets) entry.retargets = { ...retargets };
        if (admitted.retarget) {
          const key = admitted.retarget.driver.profilePath;
          if (
            entry.retargets?.[key] &&
            !isDeepStrictEqual(entry.retargets[key], admitted.retarget)
          )
            throw Error(
              'ANIMATION_MORPH_STALE: conflicting expression mapping',
            );
          entry.retargets = { ...entry.retargets, [key]: admitted.retarget };
          if (Object.keys(entry.retargets).length > 128)
            throw Error('ANIMATION_MORPH_BUDGET');
        }
        total +=
          new TextEncoder().encode(JSON.stringify(entry)).length -
          (previous
            ? new TextEncoder().encode(JSON.stringify(previous)).length
            : 0);
        if (
          (!previous && Object.keys(resources).length >= 128) ||
          total > 64 * 1024 * 1024
        )
          throw Error('ANIMATION_MORPH_BUDGET');
        resources[b.morphPath] = entry;
        for (const [path, hash] of [
          [admitted.sourcePath, b.sourceHash],
          [admitted.modelPath, b.modelHash],
          [b.morphPath, b.morphHash],
          ...(admitted.guards?.map((g) => [g.path, g.sha256]) ?? []),
        ]) {
          if (revisions[path] && revisions[path] !== hash)
            throw Error('ANIMATION_MORPH_STALE: conflicting revision');
          revisions[path] = hash;
        }
      }
    }
  return {
    resources,
    revisions: Object.fromEntries(
      Object.entries(revisions).sort(([a], [b]) =>
        a < b ? -1 : a > b ? 1 : 0,
      ),
    ),
  };
}
export function validateCapturedMorph(
  animation: unknown,
  mesh: unknown,
  value: unknown,
  resources: Record<string, AnimationMorphResource>,
) {
  return validateCapturedMorphHost(
    (animation as { schemaVersion?: string })?.schemaVersion === '1.4.0'
      ? parseAnimationRetargetBinding(animation)
      : (animation as { schemaVersion?: string })?.schemaVersion === '1.2.0'
        ? parseAnimationLayerBinding(animation)
        : (animation as { schemaVersion?: string })?.schemaVersion === '1.7.0'
          ? parseAnimationNodeMachineBinding(animation)
          : (animation as { schemaVersion?: string })?.schemaVersion === '1.6.0'
            ? parseAnimationNodeLayerBinding(animation)
            : (animation as { schemaVersion?: string })?.schemaVersion ===
                '1.5.0'
              ? parseAnimationNodeBinding(animation)
              : parseAnimationSceneBinding(animation),
    mesh,
    value,
    resources,
  );
}

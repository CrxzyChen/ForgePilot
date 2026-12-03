import { readFileSync, lstatSync } from 'node:fs';
import { join } from 'node:path';
import { createHash } from 'node:crypto';
import { ANIMATION_RESOURCE_SAFETY } from '../contracts/animation-resource-safety.ts';
import { assertModelTransactionPaths } from '../compiler/resource-path.ts';
import { parseAnimationSceneBinding } from '../resource-validation/animation-scene-binding-parser.js';
import { parseAnimationLayerBinding } from '../resource-validation/animation-layer-binding-parser.js';
import { resolveAnimationConstraintBinding } from './animation-constraint-binding.ts';
import { parseAnimationConstraintBinding } from '../resource-validation/animation-constraint-binding.ts';
import { parseAnimationConstraints } from './animation-constraints-parser.ts';
import { parseAnimationSource } from '../resource-validation/animation-source.ts';
import type { AnimationSource } from '../contracts/animation-source.ts';
import type { AnimationConstraintSet } from './animation-constraints.ts';
export type AnimationConstraintResource = {
  sourcePath: string;
  sourceHash: string;
  source: AnimationSource;
  constraintPath: string;
  constraintHash: string;
  definition: AnimationConstraintSet;
};
/** Capture bounded, immutable resource revisions before fixed-tick execution. */
export function animationConstraintResources(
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
  const resources: Record<string, AnimationConstraintResource> = {};
  const files = new Map<string, { source: string; hash: string }>();
  let totalBytes = 0;
  const read = (path: string, limit: number) => {
    const cached = files.get(path);
    if (cached) return cached;
    assertModelTransactionPaths(root, [path]);
    const absolute = join(root, path),
      stat = lstatSync(absolute);
    if (
      !stat.isFile() ||
      stat.size > limit ||
      totalBytes + stat.size > 64 * 1024 * 1024
    )
      throw Error('ANIMATION_CONSTRAINT_BUDGET: resource byte limit exceeded');
    const bytes = readFileSync(absolute);
    if (bytes.length !== stat.size)
      throw Error('ANIMATION_CONSTRAINT_STALE: resource changed during read');
    totalBytes += bytes.length;
    const file = {
      source: bytes.toString('utf8'),
      hash: createHash('sha256').update(bytes).digest('hex'),
    };
    files.set(path, file);
    return file;
  };
  for (const document of documents)
    for (const object of document.objects) {
      if (object.enabled === false) continue;
      for (const component of object.components) {
        if (
          component.enabled === false ||
          component.type !== 'render:mesh3d' ||
          component.data.constraints === undefined
        )
          continue;
        const binding = parseAnimationConstraintBinding(
          component.data.constraints,
        );
        const animation =
          (component.data.animation as { schemaVersion?: string })
            ?.schemaVersion === '1.2.0'
            ? parseAnimationLayerBinding(component.data.animation)
            : parseAnimationSceneBinding(component.data.animation);
        if (!animation)
          throw Error('ANIMATION_CONSTRAINT_BINDING: animation required');
        const sourceFile = read(animation.sourcePath, ANIMATION_RESOURCE_SAFETY.sourceBytes),
          constraintFile = read(binding.constraintPath, 256 * 1024);
        if (
          sourceFile.hash !== binding.sourceHash ||
          constraintFile.hash !== binding.constraintHash
        )
          throw Error('ANIMATION_CONSTRAINT_STALE: resource revision mismatch');
        let resource = resources[binding.constraintPath];
        if (!resource) {
          if (Object.keys(resources).length >= 128)
            throw Error('ANIMATION_CONSTRAINT_BUDGET: resource count exceeded');
          const source = parseAnimationSource(sourceFile.source),
            definition = parseAnimationConstraints(
              constraintFile.source,
              source,
            );
          resource = {
            sourcePath: animation.sourcePath,
            sourceHash: sourceFile.hash,
            source,
            constraintPath: binding.constraintPath,
            constraintHash: constraintFile.hash,
            definition,
          };
          resources[binding.constraintPath] = resource;
        }
        if (resource.sourceHash !== sourceFile.hash)
          throw Error('ANIMATION_CONSTRAINT_STALE: conflicting source binding');
        const skin = resource.source.skins.find(
          (s) => s.id === animation.skinId,
        );
        if (!skin || skin.meshResourceId !== component.data.mesh)
          throw Error('ANIMATION_CONSTRAINT_MESH: skin does not match mesh');
        resolveAnimationConstraintBinding(resource.definition, binding);
      }
    }
  return {
    resources,
    revisions: Object.fromEntries(
      [...files]
        .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
        .map(([path, file]) => [path, file.hash]),
    ),
  };
}

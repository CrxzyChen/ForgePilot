import { lstatSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { createHash } from 'node:crypto';
import { animationTextResourceBudget } from './animation-text-resource-budget.ts';
import { assertModelTransactionPaths } from '../compiler/resource-path.ts';
import { parseAnimationInstance } from './animation-instance.ts';
import { parseAnimationRetargetBinding, resolveAnimationRetargetBinding, type AnimationRetargetResource } from './animation-retarget-binding.ts';

export type CapturedRetargetResource = Omit<
  AnimationRetargetResource,
  'binding'
> & {
  sourcePath: string;
  targetPath: string;
  profilePath: string;
  sourceHash: string;
  targetHash: string;
  profileHash: string;
};

/** Validate script output against the already captured catalog, never reread files. */
export function validateCapturedRetarget(
  value: unknown,
  meshId: unknown,
  resources: Readonly<Record<string, CapturedRetargetResource>>,
) {
  const binding = parseAnimationRetargetBinding(value),
    r = binding.retarget,
    resource = resources[r.profilePath];
  if (
    !resource ||
    resource.sourcePath !== r.sourcePath ||
    resource.targetPath !== binding.sourcePath ||
    resource.sourceHash !== r.sourceHash ||
    resource.targetHash !== r.targetHash ||
    resource.profileHash !== r.profileHash
  )
    throw Error('ANIMATION_RETARGET_STALE');
  const skin = resource.target.skins.find((s) => s.id === binding.skinId);
  if (
    !skin ||
    skin.meshResourceId !== meshId ||
    skin.skeletonId !== resource.profile.targetSkeletonId
  )
    throw Error('ANIMATION_RETARGET_SKIN');
  parseAnimationInstance(JSON.stringify(binding.state), resource.source);
  return binding;
}
/** Capture once before execution; no per-instance state is stored in the shared catalog. */
export function animationRetargetResources(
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
  const resources: Record<string, CapturedRetargetResource> = {};
  const files = new Map<string, { source: string; hash: string }>();
  let totalBytes = 0;
  const read = (path: string) => {
    const cached = files.get(path);
    if (cached) return cached;
    assertModelTransactionPaths(root, [path]);
    const absolute = join(root, path),
      stat = lstatSync(absolute);
    const limit = path.endsWith('.retarget.json')
      ? 256 * 1024
      : animationTextResourceBudget(path);
    if (
      !stat.isFile() ||
      stat.size > limit ||
      totalBytes + stat.size > 64 * 1024 * 1024
    )
      throw Error('ANIMATION_RETARGET_BUDGET');
    const bytes = readFileSync(absolute);
    if (bytes.length !== stat.size) throw Error('ANIMATION_RETARGET_STALE');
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
          (component.data.animation as { schemaVersion?: string })
            ?.schemaVersion !== '1.4.0'
        )
          continue;
        const binding = parseAnimationRetargetBinding(component.data.animation),
          r = binding.retarget;
        const existing = resources[r.profilePath];
        if (existing) {
          if (
            existing.sourcePath !== r.sourcePath ||
            existing.targetPath !== binding.sourcePath ||
            existing.sourceHash !== r.sourceHash ||
            existing.targetHash !== r.targetHash ||
            existing.profileHash !== r.profileHash
          )
            throw Error(
              'ANIMATION_RETARGET_STALE: conflicting profile binding',
            );
          parseAnimationInstance(
            JSON.stringify(binding.state),
            existing.source,
          );
          const skin = existing.target.skins.find(
            (s) => s.id === binding.skinId,
          );
          if (
            !skin ||
            skin.meshResourceId !== component.data.mesh ||
            skin.skeletonId !== existing.profile.targetSkeletonId
          )
            throw Error('ANIMATION_RETARGET_SKIN');
          continue;
        }
        if (Object.keys(resources).length >= 128)
          throw Error('ANIMATION_RETARGET_BUDGET');
        if (typeof component.data.mesh !== 'string')
          throw Error('ANIMATION_RETARGET_SKIN');
        const resolved = resolveAnimationRetargetBinding(
          binding,
          component.data.mesh,
          read,
        );
        resources[r.profilePath] = {
          source: resolved.source,
          target: resolved.target,
          profile: resolved.profile,
          sourcePath: r.sourcePath,
          targetPath: binding.sourcePath,
          profilePath: r.profilePath,
          sourceHash: r.sourceHash,
          targetHash: r.targetHash,
          profileHash: r.profileHash,
        };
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

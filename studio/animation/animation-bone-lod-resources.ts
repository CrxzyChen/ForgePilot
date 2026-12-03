import { readSceneAnimationBoneLodResource } from './animation-bone-lod-resource.ts';
import { parseAnimationBoneLodBinding } from '../resource-validation/animation-bone-lod-binding.ts';

/** Capture immutable revisions and host associations before starting simulation. */
export function animationBoneLodResources(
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
  const revisions: Record<string, string> = {},
    hosts: Record<string, true> = {};
  const files = new Map<string, number>(),
    recipes = new Set<string>(),
    cache = new Set<string>();
  let instances = 0,
    bytes = 0;
  for (const document of documents)
    for (const object of document.objects) {
      if (object.enabled === false) continue;
      for (const mesh of object.components) {
        if (
          mesh.enabled === false ||
          mesh.type !== 'render:mesh3d' ||
          mesh.data.boneLod === undefined
        )
          continue;
        if (++instances > 4096)
          throw Error('ANIMATION_BONE_LOD_BUDGET: instance count');
        if (
          mesh.data.rootMotion !== undefined ||
          mesh.data.constraints !== undefined ||
          mesh.data.morph !== undefined
        )
          throw Error('ANIMATION_BONE_LOD_GRAPH_PENDING');
        const b = parseAnimationBoneLodBinding(mesh.data.boneLod);
        const host = mesh.data.animation as
          | { schemaVersion?: string; sourcePath?: string; skinId?: string }
          | undefined;
        if (
          !host ||
          !['1.0.0', '1.3.0'].includes(host.schemaVersion ?? '') ||
          typeof mesh.data.mesh !== 'string'
        )
          throw Error('ANIMATION_BONE_LOD_HOST');
        const key = JSON.stringify([
          host.sourcePath,
          host.skinId,
          mesh.data.mesh,
          b.resourcePath,
        ]);
        const revisionKey = JSON.stringify([key, b.resourceHash]);
        if (!cache.has(revisionKey)) {
          recipes.add(b.resourcePath);
          if (recipes.size > 128)
            throw Error('ANIMATION_BONE_LOD_BUDGET: recipe count');
          const resource = readSceneAnimationBoneLodResource(
            root,
            mesh.data.animation,
            mesh.data.mesh,
            b,
          );
          for (const guard of resource.guards) {
            if (revisions[guard.path] && revisions[guard.path] !== guard.sha256)
              throw Error('ANIMATION_BONE_LOD_STALE: inconsistent capture');
            revisions[guard.path] = guard.sha256;
            if (!files.has(guard.path)) {
              files.set(guard.path, guard.bytes);
              bytes += guard.bytes;
            }
          }
          if (files.size > 256 || bytes > 64 * 1024 * 1024)
            throw Error('ANIMATION_BONE_LOD_BUDGET: capture size');
          cache.add(revisionKey);
        }
        hosts[key] = true;
      }
    }
  return {
    revisions,
    hosts,
    stats: { instances, files: files.size, bytes, preparedHosts: cache.size },
  };
}

import { lstatSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { createHash } from 'node:crypto';
import { assertModelTransactionPaths } from '../compiler/resource-path.ts';
import { readSceneAnimationLodResource } from './animation-lod-resource.ts';
import type { AnimationLodPolicy } from './animation-lod.ts';

/** Capture presentation dependencies once per path; validate every referencing host. */
export function animationLodResources(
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
  const policies: Record<
    string,
    { hash: string; definition: AnimationLodPolicy }
  > = {};
  const revisions: Record<string, string> = {};
  const hosts: Record<string, true> = {};
  const files = new Map<
    string,
    { path: string; source: string; hash: string; bytes: number }
  >();
  let totalBytes = 0,
    instances = 0;
  const read = (path: string, limit: number) => {
    const cached = files.get(path);
    if (cached) {
      if (cached.bytes > limit)
        throw new Error('ANIMATION_LOD_BUDGET: per-resource limit');
      return cached;
    }
    if (files.size >= 256)
      throw new Error('ANIMATION_LOD_BUDGET: resource count');
    assertModelTransactionPaths(root, [path]);
    const absolute = join(root, path),
      stat = lstatSync(absolute);
    if (
      !stat.isFile() ||
      stat.size > limit ||
      totalBytes + stat.size > 64 * 1024 * 1024
    )
      throw new Error('ANIMATION_LOD_BUDGET: capture byte limit');
    const bytes = readFileSync(absolute);
    if (bytes.length !== stat.size)
      throw new Error('ANIMATION_LOD_STALE: resource changed');
    const file = {
      path,
      source: bytes.toString('utf8'),
      hash: createHash('sha256').update(bytes).digest('hex'),
      bytes: bytes.length,
    };
    files.set(path, file);
    totalBytes += bytes.length;
    return file;
  };
  for (const document of documents)
    for (const object of document.objects) {
      if (object.enabled === false) continue;
      for (const component of object.components) {
        if (
          component.enabled === false ||
          component.type !== 'render:mesh3d' ||
          component.data.animationLod === undefined
        )
          continue;
        if (++instances > 4096)
          throw new Error('ANIMATION_LOD_BUDGET: instance count');
        const resource = readSceneAnimationLodResource(
          root,
          component.data.animation,
          component.data.mesh,
          component.data.animationLod,
          read,
        );
        const b = resource.binding;
        const host = component.data.animation as {
          sourcePath: string;
          skinId?: string;
          meshBindingId?: string;
        };
        hosts[
          JSON.stringify([
            host.sourcePath,
            host.meshBindingId ?? host.skinId,
            component.data.mesh,
            b.lodPath,
          ])
        ] = true;
        if (!policies[b.lodPath] && Object.keys(policies).length >= 128)
          throw new Error('ANIMATION_LOD_BUDGET: policy count');
        policies[b.lodPath] = { hash: b.lodHash, definition: resource.policy };
        for (const file of resource.guards) revisions[file.path] = file.hash;
      }
    }
  return {
    policies,
    revisions,
    hosts,
    stats: { instances, files: files.size, bytes: totalBytes },
  };
}

import { lstatSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { createHash } from 'node:crypto';
import { ANIMATION_RESOURCE_SAFETY } from '../contracts/animation-resource-safety.ts';
import { assertModelTransactionPaths } from '../compiler/resource-path.ts';
import { parseAnimationLodBinding } from '../resource-validation/animation-lod-binding.ts';
import { parseAnimationLodPolicy } from './animation-lod-authoring.ts';
import { parseAnimationSource } from '../resource-validation/animation-source.ts';
import { parseAnimationSceneBinding } from '../resource-validation/animation-scene-binding-parser.js';
import { parseAnimationLayerBinding } from '../resource-validation/animation-layer-binding-parser.js';
import { parseAnimationNodeBinding } from '../resource-validation/animation-node-binding-parser.js';
import { parseAnimationNodeLayerBinding } from '../resource-validation/animation-node-layer-binding-parser.js';
import { parseAnimationNodeMachineBinding } from '../resource-validation/animation-node-machine-binding-parser.js';
import { parseAnimationRetargetBinding } from './animation-retarget-binding.ts';

/** Resolve the presentation policy against the receiving source and mesh, not a retarget donor. */
export function readSceneAnimationLodResource(
  root: string,
  animation: unknown,
  meshId: unknown,
  lod: unknown,
  readResource?: (
    path: string,
    limit: number,
  ) => { path: string; source: string; hash: string },
) {
  const version = (animation as { schemaVersion?: string } | null)
    ?.schemaVersion;
  const host =
    version === '1.7.0'
      ? parseAnimationNodeMachineBinding(animation)
      : version === '1.6.0'
        ? parseAnimationNodeLayerBinding(animation)
        : version === '1.5.0'
          ? parseAnimationNodeBinding(animation)
          : version === '1.4.0'
            ? parseAnimationRetargetBinding(animation)
            : version === '1.2.0'
              ? parseAnimationLayerBinding(animation)
              : parseAnimationSceneBinding(animation);
  if (!host) throw new Error('ANIMATION_LOD_HOST: animation binding required');
  const binding = parseAnimationLodBinding(lod);
  const read =
    readResource ??
    ((path: string, limit: number) => {
      assertModelTransactionPaths(root, [path]);
      const absolute = join(root, path),
        stat = lstatSync(absolute);
      if (!stat.isFile() || stat.size > limit)
        throw new Error('ANIMATION_LOD_BUDGET: resource limit');
      const bytes = readFileSync(absolute);
      if (bytes.length !== stat.size)
        throw new Error('ANIMATION_LOD_STALE: resource changed during read');
      return {
        path,
        source: bytes.toString('utf8'),
        hash: createHash('sha256').update(bytes).digest('hex'),
      };
    });
  const sourceFile = read(host.sourcePath, ANIMATION_RESOURCE_SAFETY.sourceBytes),
    policyFile = read(binding.lodPath, 16 * 1024);
  if (
    sourceFile.hash !== binding.sourceHash ||
    policyFile.hash !== binding.lodHash
  )
    throw new Error('ANIMATION_LOD_STALE: resource revision mismatch');
  const source = parseAnimationSource(sourceFile.source),
    policy = parseAnimationLodPolicy(policyFile.source);
  const mesh =
    'meshBindingId' in host
      ? source.meshes?.find((m) => m.id === host.meshBindingId)
      : source.skins.find((s) => s.id === host.skinId);
  if (!mesh || typeof meshId !== 'string' || mesh.meshResourceId !== meshId)
    throw new Error('ANIMATION_LOD_MESH: source mesh mismatch');
  return {
    binding,
    sourcePath: host.sourcePath,
    source,
    policy,
    guards: [sourceFile, policyFile],
  };
}

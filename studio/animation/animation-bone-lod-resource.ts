import { readFileSync, lstatSync } from 'node:fs';
import { animationTextResourceBudget } from './animation-text-resource-budget.ts';
import { join } from 'node:path';
import { createHash } from 'node:crypto';
import { assertModelTransactionPaths } from '../compiler/resource-path.ts';
import { parseAnimationBoneLodBinding } from '../resource-validation/animation-bone-lod-binding.ts';
import { readAnimationBoneLod } from './animation-bone-lod-authoring.ts';
import { parseAnimationSceneBinding } from '../resource-validation/animation-scene-binding-parser.js';

/** Worker-side preparation. Authored sources remain authoritative; reduction is disposable. */
export function readSceneAnimationBoneLodResource(
  root: string,
  animation: unknown,
  meshId: string,
  lod: unknown,
) {
  const host = parseAnimationSceneBinding(animation);
  if (!host || !['1.0.0', '1.3.0'].includes(host.schemaVersion))
    throw Error(
      'ANIMATION_BONE_LOD_GRAPH_PENDING: plain skinned clip required',
    );
  const binding = parseAnimationBoneLodBinding(lod);
  const files = new Map<
    string,
    { path: string; source: string; hash: string }
  >();
  let bytes = 0;
  const read = (path: string) => {
    const cached = files.get(path);
    if (cached) return cached;
    assertModelTransactionPaths(root, [path]);
    const absolute = join(root, path),
      stat = lstatSync(absolute);
    const limit =
      path === binding.resourcePath
        ? 1024 * 1024
        : animationTextResourceBudget(path);
    if (
      !stat.isFile() ||
      stat.size > limit ||
      files.size >= 256 ||
      bytes + stat.size > 64 * 1024 * 1024
    )
      throw Error('ANIMATION_BONE_LOD_BUDGET: resource read budget');
    const content = readFileSync(absolute);
    if (content.length !== stat.size)
      throw Error('ANIMATION_BONE_LOD_STALE: file changed during read');
    bytes += content.length;
    const file = {
      path,
      source: content.toString('utf8'),
      hash: createHash('sha256').update(content).digest('hex'),
    };
    files.set(path, file);
    return file;
  };
  const loaded = readAnimationBoneLod(
    {
      resourcePath: binding.resourcePath,
      expectedResourceHash: binding.resourceHash,
    },
    read,
  );
  if (loaded.resource.inspection.path !== host.sourcePath)
    throw Error('ANIMATION_BONE_LOD_HOST: source mismatch');
  const source = loaded.report.derivedSource!;
  const skin = source.skins.find((s) => s.id === host.skinId);
  if (
    !skin ||
    skin.meshResourceId !== meshId ||
    skin.skeletonId !== loaded.resource.inspection.skeletonId
  )
    throw Error('ANIMATION_BONE_LOD_HOST: mesh or skeleton mismatch');
  for (const file of files.values()) {
    assertModelTransactionPaths(root, [file.path]);
    const stat = lstatSync(join(root, file.path));
    if (
      !stat.isFile() ||
      stat.size !== Buffer.byteLength(file.source) ||
      createHash('sha256')
        .update(readFileSync(join(root, file.path)))
        .digest('hex') !== file.hash
    )
      throw Error(
        'ANIMATION_BONE_LOD_STALE: resource changed during preparation',
      );
  }
  return {
    binding,
    files: [...files.values()],
    source,
    sourceHash: loaded.resource.inspection.expectedSourceHash,
    derivedHash: createHash('sha256')
      .update(JSON.stringify(source))
      .digest('hex'),
    guards: [...files.values()].map((f) => ({
      path: f.path,
      sha256: f.hash,
      bytes: Buffer.byteLength(f.source),
    })),
  };
}

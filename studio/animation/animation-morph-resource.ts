import { lstatSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { createHash } from 'node:crypto';
import { parseAnimationMorphBinding } from '../resource-validation/animation-morph-binding.ts';
import { parseAnimationMorph } from './animation-morph-parser.ts';
import { linkAnimationMesh, linkAnimationNodeMesh } from './animation-mesh-link.ts';
import type { AnimationSource } from '../contracts/animation-source.ts';
import { assertModelTransactionPaths } from '../compiler/resource-path.ts';
import { MODEL_SOURCE_SAFETY_BYTES, parseModelRecipe } from '../model/model-recipe.ts';
import { modelPartTransforms } from '../model/model-geometry.ts';
export function readAnimationMorphResource(
  root: string,
  value: unknown,
  source: AnimationSource,
  sourceHash: string,
  skinId: string,
  modelPath: string,
  modelHash: string,
) {
  const binding = parseAnimationMorphBinding(value);
  if (binding.sourceHash !== sourceHash || binding.modelHash !== modelHash)
    throw Error('ANIMATION_MORPH_STALE: source/model revision mismatch');
  const read = (path: string, hash: string, limit: number) => {
    assertModelTransactionPaths(root, [path]);
    const absolute = join(root, path),
      stat = lstatSync(absolute);
    if (!stat.isFile() || stat.size > limit)
      throw Error('ANIMATION_MORPH_BUDGET');
    const bytes = readFileSync(absolute);
    if (
      bytes.length !== stat.size ||
      createHash('sha256').update(bytes).digest('hex') !== hash
    )
      throw Error('ANIMATION_MORPH_STALE: resource changed');
    return bytes;
  };
  const model = read(modelPath, modelHash, MODEL_SOURCE_SAFETY_BYTES),
    file = read(binding.morphPath, binding.morphHash, 16 * 1024 * 1024),
    skinned = source.skins.find((s) => s.id === skinId),
    skin = skinned ?? source.meshes?.find((s) => s.id === skinId);
  if (!skin) throw Error('ANIMATION_MORPH_MESH_BINDING');
  const vertices = (skinned ? linkAnimationMesh : linkAnimationNodeMesh)(
    source,
    skinId,
    {
      id: skin.meshResourceId,
      source: model.toString('utf8'),
    },
  );
  const definition = parseAnimationMorph(file.toString('utf8'), source, {
    resourceId: skin.meshResourceId,
    partId: skin.meshPartId,
    sourceHash: modelHash,
    vertexIds: [...vertices.keys()],
  });
  for (const id of Object.keys(binding.weights))
    if (!definition.targets.some((t) => t.id === id))
      throw Error('ANIMATION_MORPH_TARGET: unknown override target');
  return {
    binding,
    definition,
    partTransforms: modelPartTransforms(
      parseModelRecipe(model.toString('utf8')),
    ),
    guard: {
      path: binding.morphPath,
      sha256: binding.morphHash,
      bytes: file.length,
    },
  };
}

import { createHash } from 'node:crypto';
import { animationTextResourceBudget } from './animation-text-resource-budget.ts';
import { lstatSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseAnimationNodeBinding } from '../resource-validation/animation-node-binding-parser.js';
import { loadProjectAnimationRuntime } from './animation-project-runtime.ts';
import { assertModelTransactionPaths } from '../compiler/resource-path.ts';
import { linkAnimationNodeMesh } from './animation-mesh-link.ts';
import { parseAnimationInstance } from './animation-instance.ts';
import { sampleAnimationNodeMeshTransform } from './animation-node-mesh.ts';
import { readAnimationMorphResource } from './animation-morph-resource.ts';
import { deformAnimationMorph, sampleAnimationMorphWeights } from './animation-morph.ts';
import { transformAnimationPoint } from '../engine-math/animation-math.ts';
import { parseModelRecipe } from '../model/model-recipe.ts';
import { modelPartTransforms } from '../model/model-geometry.ts';
import type { AnimationMatrix } from '../contracts/animation-bindings.ts';

/** Revision-guarded node mesh playback. Sampling is deterministic and performs no IO. */
export function loadProjectNodeMeshBinding(
  root: string,
  value: unknown,
  meshResourceId: string,
  morph?: unknown,
) {
  const binding = parseAnimationNodeBinding(value);
  const readBounded = (path: string) => {
    assertModelTransactionPaths(root, [path]);
    const stat = lstatSync(join(root, path));
    if (!stat.isFile() || stat.size > animationTextResourceBudget(path))
      throw Error('ANIMATION_NODE_RESOURCE_BUDGET');
    const bytes = readFileSync(join(root, path));
    if (bytes.length !== stat.size)
      throw Error('ANIMATION_NODE_RESOURCE_STALE');
    return bytes;
  };
  const sourceHash = createHash('sha256')
    .update(readBounded(binding.sourcePath))
    .digest('hex');
  const loaded = loadProjectAnimationRuntime(root, {
    sourcePath: binding.sourcePath,
    expectedSourceHash: sourceHash,
  });
  const dependency = loaded.nodeModelDependencies.find(
    (d) => d.meshBindingId === binding.meshBindingId,
  );
  if (!dependency || dependency.resourceId !== meshResourceId)
    throw Error('ANIMATION_NODE_MESH_REFERENCE');
  const state = parseAnimationInstance(
    JSON.stringify(binding.state),
    loaded.source,
  );
  const modelText = readBounded(dependency.sourcePath).toString('utf8');
  const vertices = linkAnimationNodeMesh(loaded.source, binding.meshBindingId, {
    id: meshResourceId,
    source: modelText,
  });
  const partTransforms = modelPartTransforms(parseModelRecipe(modelText));
  const expression =
    morph === undefined
      ? undefined
      : readAnimationMorphResource(
          root,
          morph,
          loaded.source,
          sourceHash,
          binding.meshBindingId,
          dependency.sourcePath,
          dependency.sourceHash,
        );
  const guards = [
    ...loaded.guards,
    ...(expression
      ? [{ path: expression.guard.path, sha256: expression.guard.sha256 }]
      : []),
  ];
  const assertCurrent = () => {
    loaded.assertCurrent();
    if (
      expression &&
      createHash('sha256')
        .update(readBounded(expression.guard.path))
        .digest('hex') !== expression.guard.sha256
    )
      throw Error('ANIMATION_MORPH_STALE');
  };
  assertCurrent();
  return {
    binding: structuredClone(binding),
    source: structuredClone(loaded.source),
    dependency: structuredClone(dependency),
    expression: expression ? structuredClone(expression) : undefined,
    guards: structuredClone(guards),
    assertCurrent,
    sample(tick: number) {
      const matrix = sampleAnimationNodeMeshTransform(
        loaded.source,
        binding.meshBindingId,
        meshResourceId,
        dependency.partId,
        state,
        tick,
      );
      const base = [...vertices].map(([id, position]) => ({
        id,
        position: [...position] as [number, number, number],
      }));
      const weights = expression
        ? {
            ...sampleAnimationMorphWeights(
              expression.definition,
              loaded.source,
              state,
              tick,
            ).weights,
            ...expression.binding.weights,
          }
        : undefined;
      // Authored positions are part-local. Corner normals/tangents belong to the draw path.
      const positionSet = expression
        ? {
            ...expression.definition,
            targets: expression.definition.targets.map((t) => ({
              ...t,
              deltas: t.deltas.map((d) => ({
                vertexId: d.vertexId,
                position: d.position,
              })),
            })),
          }
        : undefined;
      const deformed = positionSet
        ? deformAnimationMorph(positionSet, base, weights!)
        : base;
      const partMatrix = partTransforms.get(
        dependency.partId,
      )! as AnimationMatrix;
      return {
        matrix,
        weights,
        vertices: deformed.map((v) => ({
          id: v.id,
          position: transformAnimationPoint(
            matrix,
            transformAnimationPoint(partMatrix, v.position),
          ),
        })),
      };
    },
  };
}

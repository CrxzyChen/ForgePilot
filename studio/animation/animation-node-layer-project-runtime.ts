import { animationTextResourceBudget } from './animation-text-resource-budget.ts';
import { createHash } from 'node:crypto';
import { lstatSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { assertModelTransactionPaths } from '../compiler/resource-path.ts';
import { parseAnimationNodeLayerBinding } from '../resource-validation/animation-node-layer-binding-parser.js';
import { loadProjectAnimationRuntime } from './animation-project-runtime.ts';
import { parseAnimationLayerStack } from './animation-layer-stack-parser.ts';
import { parseAnimationLayerInstance } from './animation-layer-instance.ts';
import { readAnimationMorphResource } from './animation-morph-resource.ts';
import { linkAnimationNodeMesh } from './animation-mesh-link.ts';
import { sampleAnimationNodeLayers } from './animation-node-layers.ts';
import { deformAnimationMorph } from './animation-morph.ts';
import { parseModelRecipe } from '../model/model-recipe.ts';
import { modelPartTransforms } from '../model/model-geometry.ts';
import { transformAnimationPoint } from '../engine-math/animation-math.ts';
import type { AnimationMatrix, AnimationVector3 } from '../contracts/animation-bindings.ts';

/** Node layer resource closure; scene authoring and player dispatch are separate registrations. */
export function loadProjectNodeLayerBinding(
  root: string,
  value: unknown,
  meshResourceId: string,
  morph?: unknown,
) {
  const binding = parseAnimationNodeLayerBinding(value);
  const hash = (bytes: Uint8Array | string) =>
    createHash('sha256').update(bytes).digest('hex');
  const read = (path: string) => {
    assertModelTransactionPaths(root, [path]);
    const stat = lstatSync(join(root, path));
    if (!stat.isFile() || stat.size > animationTextResourceBudget(path))
      throw Error('ANIMATION_NODE_LAYER_RESOURCE_BUDGET');
    const bytes = readFileSync(join(root, path));
    if (bytes.length !== stat.size)
      throw Error('ANIMATION_NODE_LAYER_RESOURCE_STALE');
    return bytes;
  };
  const loaded = loadProjectAnimationRuntime(root, {
    sourcePath: binding.sourcePath,
    expectedSourceHash: binding.layerStack.sourceHash,
  });
  const stackBytes = read(binding.layerStack.path);
  if (hash(stackBytes) !== binding.layerStack.stackHash)
    throw Error('ANIMATION_NODE_LAYER_RESOURCE_STALE');
  const definition = parseAnimationLayerStack(
    stackBytes.toString('utf8'),
    loaded.source,
  );
  const state = parseAnimationLayerInstance(
    JSON.stringify(binding.layerStack.state),
    loaded.source,
    definition,
  );
  const dependency = loaded.nodeModelDependencies.find(
    (d) => d.meshBindingId === binding.meshBindingId,
  );
  if (!dependency || dependency.resourceId !== meshResourceId)
    throw Error('ANIMATION_NODE_MESH_REFERENCE');
  const modelText = read(dependency.sourcePath).toString('utf8');
  if (hash(modelText) !== dependency.sourceHash)
    throw Error('ANIMATION_NODE_LAYER_RESOURCE_STALE');
  const vertices = linkAnimationNodeMesh(loaded.source, binding.meshBindingId, {
    id: meshResourceId,
    source: modelText,
  });
  const partMatrix = modelPartTransforms(parseModelRecipe(modelText)).get(
    dependency.partId,
  )! as AnimationMatrix;
  const expression =
    morph === undefined
      ? undefined
      : readAnimationMorphResource(
          root,
          morph,
          loaded.source,
          binding.layerStack.sourceHash,
          binding.meshBindingId,
          dependency.sourcePath,
          dependency.sourceHash,
        );
  const guards = [
    ...loaded.guards,
    { path: binding.layerStack.path, sha256: binding.layerStack.stackHash },
    ...(expression
      ? [{ path: expression.guard.path, sha256: expression.guard.sha256 }]
      : []),
  ];
  const assertCurrent = () => {
    loaded.assertCurrent();
    if (
      hash(read(binding.layerStack.path)) !== binding.layerStack.stackHash ||
      (expression &&
        hash(read(expression.guard.path)) !== expression.guard.sha256)
    )
      throw Error('ANIMATION_NODE_LAYER_RESOURCE_STALE');
  };
  assertCurrent();
  return {
    binding: structuredClone(binding),
    definition: structuredClone(definition),
    state: structuredClone(state),
    dependency: structuredClone(dependency),
    guards: structuredClone(guards),
    revision: hash(JSON.stringify(guards)),
    assertCurrent,
    sample(tick: number) {
      if (tick !== state.tick)
        throw Error('ANIMATION_NODE_LAYER_CHECKPOINT_TICK');
      const sampled = sampleAnimationNodeLayers(
        loaded.source,
        binding.meshBindingId,
        meshResourceId,
        dependency.partId,
        definition,
        state,
        expression?.definition,
      );
      const weights = expression
        ? { ...sampled.weights, ...expression.binding.weights }
        : undefined;
      const base = [...vertices].map(([id, position]) => ({
        id,
        position: [...position] as AnimationVector3,
      }));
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
      return {
        matrix: sampled.matrix,
        weights,
        vertices: deformed.map((v) => ({
          id: v.id,
          position: transformAnimationPoint(
            sampled.matrix,
            transformAnimationPoint(partMatrix, v.position),
          ),
        })),
      };
    },
  };
}

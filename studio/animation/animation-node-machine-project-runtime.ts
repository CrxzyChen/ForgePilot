import { animationTextResourceBudget } from './animation-text-resource-budget.ts';
import { createHash } from 'node:crypto';
import { lstatSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { assertModelTransactionPaths } from '../compiler/resource-path.ts';
import { parseAnimationNodeMachineBinding } from '../resource-validation/animation-node-machine-binding-parser.js';
import { loadProjectAnimationRuntime } from './animation-project-runtime.ts';
import { parseAnimationMachine } from './animation-machine-parser.ts';
import { parseAnimationMachineState } from './animation-machine-state-parser.ts';
import { readAnimationMorphResource } from './animation-morph-resource.ts';
import { linkAnimationNodeMesh } from './animation-mesh-link.ts';
import { sampleAnimationNodeMachine } from './animation-node-machine.ts';
import { deformAnimationMorph } from './animation-morph.ts';
import { parseModelRecipe } from '../model/model-recipe.ts';
import { modelPartTransforms } from '../model/model-geometry.ts';
import { transformAnimationPoint } from '../engine-math/animation-math.ts';
import type { AnimationMatrix, AnimationVector3 } from '../contracts/animation-bindings.ts';

/** Node machine resource closure; scene authoring and player dispatch are separate registrations. */
export function loadProjectNodeMachineBinding(
  root: string,
  value: unknown,
  meshResourceId: string,
  morph?: unknown,
) {
  const binding = parseAnimationNodeMachineBinding(value);
  const hash = (bytes: Uint8Array | string) =>
    createHash('sha256').update(bytes).digest('hex');
  const read = (path: string) => {
    assertModelTransactionPaths(root, [path]);
    const stat = lstatSync(join(root, path));
    if (!stat.isFile() || stat.size > animationTextResourceBudget(path))
      throw Error('ANIMATION_NODE_MACHINE_RESOURCE_BUDGET');
    const bytes = readFileSync(join(root, path));
    if (bytes.length !== stat.size)
      throw Error('ANIMATION_NODE_MACHINE_RESOURCE_STALE');
    return bytes;
  };
  const loaded = loadProjectAnimationRuntime(root, {
    sourcePath: binding.sourcePath,
    expectedSourceHash: binding.machine.sourceHash,
  });
  const machineBytes = read(binding.machine.path);
  if (hash(machineBytes) !== binding.machine.machineHash)
    throw Error('ANIMATION_NODE_MACHINE_RESOURCE_STALE');
  const definition = parseAnimationMachine(
    machineBytes.toString('utf8'),
    loaded.source,
  );
  const state = parseAnimationMachineState(
    JSON.stringify(binding.machine.state),
    definition,
    loaded.source,
  );
  const dependency = loaded.nodeModelDependencies.find(
    (d) => d.meshBindingId === binding.meshBindingId,
  );
  if (!dependency || dependency.resourceId !== meshResourceId)
    throw Error('ANIMATION_NODE_MESH_REFERENCE');
  const modelText = read(dependency.sourcePath).toString('utf8');
  if (hash(modelText) !== dependency.sourceHash)
    throw Error('ANIMATION_NODE_MACHINE_RESOURCE_STALE');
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
          binding.machine.sourceHash,
          binding.meshBindingId,
          dependency.sourcePath,
          dependency.sourceHash,
        );
  const guards = [
    ...loaded.guards,
    { path: binding.machine.path, sha256: binding.machine.machineHash },
    ...(expression
      ? [{ path: expression.guard.path, sha256: expression.guard.sha256 }]
      : []),
  ];
  const assertCurrent = () => {
    loaded.assertCurrent();
    if (
      hash(read(binding.machine.path)) !== binding.machine.machineHash ||
      (expression &&
        hash(read(expression.guard.path)) !== expression.guard.sha256)
    )
      throw Error('ANIMATION_NODE_MACHINE_RESOURCE_STALE');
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
        throw Error('ANIMATION_NODE_MACHINE_CHECKPOINT_TICK');
      const sampled = sampleAnimationNodeMachine(
        loaded.source,
        binding.meshBindingId,
        meshResourceId,
        dependency.partId,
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

import { animationTextResourceBudget } from './animation-text-resource-budget.ts';
import { ANIMATION_RESOURCE_SAFETY } from '../contracts/animation-resource-safety.ts';
import { parseAnimationNodeMachineBinding, validateCapturedNodeMachineBinding } from '../resource-validation/animation-node-machine-binding-parser.js';
import { readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { createHash } from 'node:crypto';
import { assertModelTransactionPaths } from '../compiler/resource-path.ts';
import { parseAnimationSource } from '../resource-validation/animation-source.ts';
import { parseAnimationSceneBinding } from '../resource-validation/animation-scene-binding-parser.js';
import { parseAnimationNodeBinding, validateCapturedNodeBinding } from '../resource-validation/animation-node-binding-parser.js';
import { animationProjectDependencies } from './animation-project-dependencies.ts';
import { parseAnimationNodeLayerBinding, validateCapturedNodeLayerBinding } from '../resource-validation/animation-node-layer-binding-parser.js';
import { parseAnimationMachine } from './animation-machine-parser.ts';
import { parseAnimationMachineState } from './animation-machine-state-parser.ts';
import type { AnimationMachine } from './animation-state-machine.ts';
import { parseAnimationLayerBinding } from '../resource-validation/animation-layer-binding-parser.js';
import { parseAnimationLayerStack } from './animation-layer-stack-parser.ts';
import { parseAnimationLayerInstance } from './animation-layer-instance.ts';
/** Device-free metadata for authoritative script control. Included in execution revision. */
export function animationScriptResources(
  root: string,
  documents: readonly {
    objects: readonly {
      components: readonly { type: string; data: Record<string, unknown> }[];
    }[];
  }[],
) {
  const result: Record<
    string,
    {
      animationId: string;
      ticksPerSecond: number;
      clipIds: string[];
      sourceHash: string;
      nodeMeshes?: Record<
        string,
        {
          resourceId: string;
          partId: string;
          sourcePath: string;
          sourceHash: string;
        }
      >;
      nodeManifestHash?: string;
    }
  > = {};
  let total = 0;
  for (const document of documents)
    for (const object of document.objects)
      for (const component of object.components) {
        if (
          component.type !== 'render:mesh3d' ||
          component.data.animation === undefined
        )
          continue;
        const binding =
          (component.data.animation as { schemaVersion?: unknown })
            ?.schemaVersion === '1.2.0'
            ? parseAnimationLayerBinding(component.data.animation)
            : (component.data.animation as { schemaVersion?: string })
                  ?.schemaVersion === '1.7.0'
              ? parseAnimationNodeMachineBinding(component.data.animation)
              : (component.data.animation as { schemaVersion?: string })
                    ?.schemaVersion === '1.6.0'
                ? parseAnimationNodeLayerBinding(component.data.animation)
                : (component.data.animation as { schemaVersion?: string })
                      ?.schemaVersion === '1.5.0'
                  ? parseAnimationNodeBinding(component.data.animation)
                  : parseAnimationSceneBinding(component.data.animation)!;
        const animationIds =
          binding.schemaVersion === '1.2.0' || binding.schemaVersion === '1.6.0'
            ? Object.values(binding.layerStack.state.playbacks).map(
                (p) => p.animationId,
              )
            : [
                binding.schemaVersion === '1.7.0'
                  ? binding.machine.state.playback.animationId
                  : binding.state.animationId,
              ];
        const sourcePath =
          binding.schemaVersion === '1.4.0'
            ? binding.retarget.sourcePath
            : binding.sourcePath;
        if (Object.hasOwn(result, sourcePath)) {
          if (animationIds.some((id) => result[sourcePath].animationId !== id))
            throw new Error('Animation script resource identity changed');
          if (binding.schemaVersion === '1.7.0')
            validateCapturedNodeMachineBinding(
              binding,
              component.data.mesh,
              result,
            );
          if (binding.schemaVersion === '1.5.0')
            validateCapturedNodeBinding(binding, component.data.mesh, result);
          if (binding.schemaVersion === '1.6.0')
            validateCapturedNodeLayerBinding(
              binding,
              component.data.mesh,
              result,
            );
          continue;
        }
        if (Object.keys(result).length >= 128)
          throw new Error('Animation script resource budget exceeded');
        assertModelTransactionPaths(root, [sourcePath]);
        const path = join(root, sourcePath),
          stat = statSync(path);
        total += stat.size;
        if (
          !stat.isFile() ||
          stat.size > animationTextResourceBudget(path) ||
          total > 64 * 1024 * 1024
        )
          throw new Error('Animation script source byte budget exceeded');
        const bytes = readFileSync(path);
        if (bytes.length !== stat.size)
          throw new Error('Animation source changed during read');
        const source = parseAnimationSource(bytes.toString('utf8'));
        if (animationIds.some((id) => source.animationId !== id))
          throw new Error('Animation script resource identity changed');
        result[sourcePath] = {
          animationId: source.animationId,
          ticksPerSecond: source.ticksPerSecond,
          clipIds: source.clips.map((c) => c.id),
          sourceHash: createHash('sha256').update(bytes).digest('hex'),
        };
        if (source.meshes?.length) {
          const files = new Map<
            string,
            { path: string; source: string; hash: string }
          >();
          const dependencies = animationProjectDependencies(source, (path) => {
            const cached = files.get(path);
            if (cached) return cached;
            assertModelTransactionPaths(root, [path]);
            const absolute = join(root, path),
              stat = statSync(absolute);
            total += stat.size;
            if (
              !stat.isFile() ||
              stat.size > animationTextResourceBudget(path) ||
              total > 64 * 1024 * 1024
            )
              throw Error('Animation node model byte budget exceeded');
            const bytes = readFileSync(absolute);
            if (bytes.length !== stat.size)
              throw Error('Animation node model changed during read');
            const file = {
              path,
              source: bytes.toString('utf8'),
              hash: createHash('sha256').update(bytes).digest('hex'),
            };
            files.set(path, file);
            return file;
          });
          result[sourcePath].nodeMeshes = Object.fromEntries(
            (dependencies.nodeMeshes ?? []).map(
              ({
                meshBindingId,
                resourceId,
                partId,
                sourcePath,
                sourceHash,
              }) => [
                meshBindingId,
                { resourceId, partId, sourcePath, sourceHash },
              ],
            ),
          );
          result[sourcePath].nodeManifestHash = files.get(
            'assets/asset-manifest.json',
          )!.hash;
        }
        if (binding.schemaVersion === '1.7.0')
          validateCapturedNodeMachineBinding(
            binding,
            component.data.mesh,
            result,
          );
        if (binding.schemaVersion === '1.5.0')
          validateCapturedNodeBinding(binding, component.data.mesh, result);
        if (binding.schemaVersion === '1.6.0')
          validateCapturedNodeLayerBinding(
            binding,
            component.data.mesh,
            result,
          );
      }
  return result;
}

/** Validated device-free definitions; checkpoint and source revisions stay paired. */
export function animationScriptMachines(
  root: string,
  documents: Parameters<typeof animationScriptResources>[1],
) {
  const result: Record<
    string,
    { definition: AnimationMachine; machineHash: string; sourceHash: string }
  > = {};
  let total = 0;
  for (const document of documents)
    for (const object of document.objects)
      for (const component of object.components) {
        if (
          component.type !== 'render:mesh3d' ||
          component.data.animation === undefined
        )
          continue;
        if (
          (component.data.animation as { schemaVersion?: unknown })
            ?.schemaVersion === '1.2.0' ||
          (component.data.animation as { schemaVersion?: string })
            ?.schemaVersion === '1.6.0'
        )
          continue;
        if (
          (component.data.animation as { schemaVersion?: string })
            ?.schemaVersion === '1.5.0'
        ) {
          parseAnimationNodeBinding(component.data.animation);
          continue;
        }
        const binding =
          (component.data.animation as { schemaVersion?: string })
            ?.schemaVersion === '1.7.0'
            ? parseAnimationNodeMachineBinding(component.data.animation)
            : parseAnimationSceneBinding(component.data.animation);
        if (!binding?.machine) continue;
        const read = (path: string, maximum: number) => {
          assertModelTransactionPaths(root, [path]);
          const info = statSync(join(root, path));
          total += info.size;
          if (!info.isFile() || info.size > maximum || total > 64 * 1024 * 1024)
            throw new Error(
              'Animation machine script resource budget exceeded',
            );
          const bytes = readFileSync(join(root, path));
          if (bytes.length !== info.size)
            throw new Error('Animation machine resource changed during read');
          return {
            text: bytes.toString('utf8'),
            hash: createHash('sha256').update(bytes).digest('hex'),
          };
        };
        const sourceFile = read(binding.sourcePath, ANIMATION_RESOURCE_SAFETY.sourceBytes);
        const machineFile = read(binding.machine.path, 2 * 1024 * 1024);
        const checkpoint =
          binding.schemaVersion === '1.7.0'
            ? binding.machine
            : binding.machine.checkpoint;
        if (
          sourceFile.hash !== checkpoint.sourceHash ||
          machineFile.hash !== checkpoint.machineHash
        )
          throw new Error('Animation machine script resource revision changed');
        const source = parseAnimationSource(sourceFile.text);
        const definition = parseAnimationMachine(machineFile.text, source);
        parseAnimationMachineState(
          JSON.stringify(checkpoint.state),
          definition,
          source,
        );
        if (
          !Object.hasOwn(result, binding.machine.path) &&
          Object.keys(result).length >= 128
        )
          throw new Error(
            'Animation machine script definition budget exceeded',
          );
        result[binding.machine.path] = {
          definition,
          machineHash: machineFile.hash,
          sourceHash: sourceFile.hash,
        };
      }
  return result;
}

/** Fully admitted layer definitions used by device-free script execution. */
export function animationScriptLayers(
  root: string,
  documents: Parameters<typeof animationScriptResources>[1],
) {
  const result: Record<
    string,
    {
      definition: ReturnType<typeof parseAnimationLayerStack>;
      sourceHash: string;
      stackHash: string;
    }
  > = {};
  let total = 0;
  const read = (path: string) => {
    assertModelTransactionPaths(root, [path]);
    const stat = statSync(join(root, path));
    total += stat.size;
    if (
      !stat.isFile() ||
      stat.size > animationTextResourceBudget(path) ||
      total > 64 * 1024 * 1024
    )
      throw new Error('Script layer resource byte budget exceeded');
    const bytes = readFileSync(join(root, path));
    if (bytes.length !== stat.size)
      throw new Error('Script layer resource changed during read');
    return {
      text: bytes.toString('utf8'),
      hash: createHash('sha256').update(bytes).digest('hex'),
    };
  };
  for (const document of documents)
    for (const object of document.objects)
      for (const component of object.components) {
        if (
          component.type !== 'render:mesh3d' ||
          ((component.data.animation as { schemaVersion?: unknown })
            ?.schemaVersion !== '1.2.0' &&
            (component.data.animation as { schemaVersion?: string })
              ?.schemaVersion !== '1.6.0')
        )
          continue;
        const binding =
            (component.data.animation as { schemaVersion?: string })
              ?.schemaVersion === '1.6.0'
              ? parseAnimationNodeLayerBinding(component.data.animation)
              : parseAnimationLayerBinding(component.data.animation),
          layer = binding.layerStack;
        const sourceFile = read(binding.sourcePath),
          stackFile = read(layer.path);
        if (
          sourceFile.hash !== layer.sourceHash ||
          stackFile.hash !== layer.stackHash
        )
          throw new Error('Script layer resource revision changed');
        const source = parseAnimationSource(sourceFile.text),
          definition = parseAnimationLayerStack(stackFile.text, source);
        parseAnimationLayerInstance(
          JSON.stringify(layer.state),
          source,
          definition,
        );
        const prior = result[layer.path];
        if (
          prior &&
          (prior.sourceHash !== sourceFile.hash ||
            prior.stackHash !== stackFile.hash)
        )
          throw new Error('Conflicting script layer resources');
        if (!prior && Object.keys(result).length >= 128)
          throw new Error('Script layer resource count exceeded');
        result[layer.path] = {
          definition,
          sourceHash: sourceFile.hash,
          stackHash: stackFile.hash,
        };
      }
  return result;
}

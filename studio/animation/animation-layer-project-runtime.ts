import { createHash } from 'node:crypto';
import { animationTextResourceBudget } from './animation-text-resource-budget.ts';
import { lstatSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { assertModelTransactionPaths } from '../compiler/resource-path.ts';
import { parseAnimationLayerBinding } from '../resource-validation/animation-layer-binding-parser.js';
import { parseAnimationLayerInstance } from './animation-layer-instance.ts';
import { parseAnimationLayerStack } from './animation-layer-stack-parser.ts';
import { parseAnimationSource } from '../resource-validation/animation-source.ts';
import { loadProjectAnimationRuntime } from './animation-project-runtime.ts';

/** Revision-bound layer scene resource. Authoring/renderer dispatch is registered separately. */
export function loadProjectAnimationLayerBinding(
  root: string,
  value: unknown,
  meshResourceId: string,
  inspectorExecutable?: string,
) {
  const binding = parseAnimationLayerBinding(value);
  const hash = (bytes: Uint8Array | string) =>
    createHash('sha256').update(bytes).digest('hex');
  const read = (path: string) => {
    assertModelTransactionPaths(root, [path]);
    const stat = lstatSync(join(root, path));
    if (!stat.isFile() || stat.size > animationTextResourceBudget(path))
      throw new Error('Invalid layer binding resource budget.');
    const bytes = readFileSync(join(root, path));
    if (bytes.length !== stat.size)
      throw new Error('Layer binding resource changed during read.');
    return bytes;
  };
  const sourceBytes = read(binding.sourcePath),
    stackBytes = read(binding.layerStack.path);
  if (
    hash(sourceBytes) !== binding.layerStack.sourceHash ||
    hash(stackBytes) !== binding.layerStack.stackHash
  )
    throw new Error('Layer binding resource revision changed.');
  const source = parseAnimationSource(sourceBytes.toString('utf8'));
  if (
    !source.skins.some(
      (skin) =>
        skin.id === binding.skinId && skin.meshResourceId === meshResourceId,
    )
  )
    throw new Error('Layer skin does not target this mesh.');
  const definition = parseAnimationLayerStack(
    stackBytes.toString('utf8'),
    source,
  );
  const state = parseAnimationLayerInstance(
    JSON.stringify(binding.layerStack.state),
    source,
    definition,
  );
  const loaded = loadProjectAnimationRuntime(
    root,
    {
      descriptorPath: binding.descriptorPath,
      expectedDescriptorHash: hash(read(binding.descriptorPath)),
      sourcePath: binding.sourcePath,
      expectedSourceHash: binding.layerStack.sourceHash,
    },
    inspectorExecutable,
  );
  const guards = [
    ...loaded.guards,
    { path: binding.layerStack.path, sha256: binding.layerStack.stackHash },
  ];
  return {
    ...loaded,
    binding,
    definition,
    state,
    guards,
    revision: hash(JSON.stringify(guards)),
    skinId: binding.skinId,
    assertCurrent() {
      loaded.assertCurrent();
      if (hash(read(binding.layerStack.path)) !== binding.layerStack.stackHash)
        throw new Error('Layer stack definition changed.');
    },
    sample(tick: number) {
      if (tick !== state.tick)
        throw new Error(
          'Layer sampling requires a state at the requested tick.',
        );
      const sampled = loaded.runtime.sampleLayer(definition, state);
      const skin = sampled.skins.find((skin) => skin.skinId === binding.skinId);
      if (!skin) throw new Error('Layer runtime lost bound skin.');
      return {
        instanceId: sampled.instanceId,
        sourceTick: sampled.sourceTick,
        skin,
      };
    },
  };
}

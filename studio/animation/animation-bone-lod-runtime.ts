import { readAnimationBoneLod } from './animation-bone-lod-authoring.ts';
import { parseAnimationBoneLodBinding, selectAnimationBoneLod } from '../resource-validation/animation-bone-lod-binding.ts';
import { parseAnimationSceneBinding } from '../resource-validation/animation-scene-binding-parser.js';
import { parseAnimationSource } from '../resource-validation/animation-source.ts';
import { animationProjectDependencies, type AnimationDependencyReader } from './animation-project-dependencies.ts';
import { AnimationRuntime } from './animation-runtime.ts';
import type { AnimationInstance } from '../contracts/animation-bindings.ts';

/** Prepare both disposable CPU/GPU-input variants once, outside the frame sampling path. */
export function prepareAnimationBoneLodRuntime(
  animation: unknown,
  meshId: string,
  lod: unknown,
  read: AnimationDependencyReader,
) {
  const host = parseAnimationSceneBinding(animation);
  if (!host || !['1.0.0', '1.3.0'].includes(host.schemaVersion))
    throw Error(
      'ANIMATION_BONE_LOD_GRAPH_PENDING: plain skinned clip required',
    );
  const binding = parseAnimationBoneLodBinding(lod);
  const loaded = readAnimationBoneLod(bindingReadArgs(binding), read);
  if (loaded.resource.inspection.path !== host.sourcePath)
    throw Error('ANIMATION_BONE_LOD_HOST: source mismatch');
  const sourceFile = read(host.sourcePath);
  if (
    !sourceFile ||
    sourceFile.hash !== loaded.resource.inspection.expectedSourceHash
  )
    throw Error('ANIMATION_BONE_LOD_STALE: source changed');
  const source = parseAnimationSource(sourceFile.source);
  const skin = source.skins.find((s) => s.id === host.skinId);
  if (
    !skin ||
    skin.meshResourceId !== meshId ||
    skin.skeletonId !== loaded.resource.inspection.skeletonId
  )
    throw Error('ANIMATION_BONE_LOD_HOST: mesh or skeleton mismatch');
  const dependencies = animationProjectDependencies(source, read);
  const models = new Map<string, string>();
  for (const mesh of dependencies.meshes) {
    const file = read(mesh.sourcePath);
    if (!file || file.hash !== mesh.sourceHash)
      throw Error('ANIMATION_BONE_LOD_STALE: model changed');
    models.set(mesh.resourceId, file.source);
  }
  const full = new AnimationRuntime(null, { source, models });
  const reduced = new AnimationRuntime(null, {
    source: loaded.report.derivedSource!,
    models,
  });
  for (const guard of loaded.resource.guards)
    if (read(guard.path)?.hash !== guard.sha256)
      throw Error('ANIMATION_BONE_LOD_STALE: preparation dependency changed');
  if (read(binding.resourcePath)?.hash !== binding.resourceHash)
    throw Error('ANIMATION_BONE_LOD_STALE: recipe changed');
  return {
    binding: { ...binding },
    guards: [
      ...loaded.resource.guards,
      { path: binding.resourcePath, sha256: binding.resourceHash },
    ],
    sample(state: AnimationInstance, tick: number, distance: number) {
      const level = selectAnimationBoneLod(binding, distance);
      const frame = (level === 'full' ? full : reduced).sampleState(
        state,
        tick,
      );
      const selected = frame.skins.find((s) => s.skinId === host.skinId)!;
      return {
        level,
        instanceId: frame.instanceId,
        sourceTick: frame.sourceTick,
        skin: selected,
      };
    },
  };
}
function bindingReadArgs(binding: {
  resourcePath: string;
  resourceHash: string;
}) {
  return {
    resourcePath: binding.resourcePath,
    expectedResourceHash: binding.resourceHash,
  };
}

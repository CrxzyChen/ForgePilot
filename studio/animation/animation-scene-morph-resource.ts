import { readAnimationMorphResource } from './animation-morph-resource.ts';
import { lstatSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { createHash } from 'node:crypto';
import { assertModelTransactionPaths } from '../compiler/resource-path.ts';
import { parseAnimationSceneBinding } from '../resource-validation/animation-scene-binding-parser.js';
import { parseAnimationNodeBinding } from '../resource-validation/animation-node-binding-parser.js';
import { parseAnimationNodeLayerBinding } from '../resource-validation/animation-node-layer-binding-parser.js';
import { parseAnimationNodeMachineBinding } from '../resource-validation/animation-node-machine-binding-parser.js';
import { parseAnimationLayerBinding } from '../resource-validation/animation-layer-binding-parser.js';
import { parseAnimationSource } from '../resource-validation/animation-source.ts';
import { animationProjectDependencies } from './animation-project-dependencies.ts';
import { readAnimationMorphRetargetResource } from './animation-morph-retarget-resource.ts';
export function readSceneAnimationMorphResource(
  root: string,
  animation: unknown,
  meshId: unknown,
  morph: unknown,
) {
  if ((animation as { schemaVersion?: string })?.schemaVersion === '1.4.0') {
    if (typeof meshId !== 'string') throw Error('ANIMATION_MORPH_MESH');
    const r = readAnimationMorphRetargetResource(
      root,
      animation,
      meshId,
      morph,
    );
    return {
      ...r.target,
      binding: r.binding,
      source: r.skeletal.target,
      sourcePath: r.skeletal.binding.sourcePath,
      modelPath: r.targetModelPath,
      guards: r.guards,
      retarget: {
        driver: r.binding.retarget,
        source: r.skeletal.source,
        definition: r.donor.definition,
        profile: r.profile,
      },
    };
  }
  const a =
    (animation as { schemaVersion?: string })?.schemaVersion === '1.7.0'
      ? parseAnimationNodeMachineBinding(animation)
      : (animation as { schemaVersion?: string })?.schemaVersion === '1.2.0'
        ? parseAnimationLayerBinding(animation)
        : (animation as { schemaVersion?: string })?.schemaVersion === '1.6.0'
          ? parseAnimationNodeLayerBinding(animation)
          : (animation as { schemaVersion?: string })?.schemaVersion === '1.5.0'
            ? parseAnimationNodeBinding(animation)
            : parseAnimationSceneBinding(animation);
  if (
    !a ||
    !['1.0.0', '1.1.0', '1.2.0', '1.3.0', '1.5.0', '1.6.0', '1.7.0'].includes(
      a.schemaVersion,
    )
  )
    throw Error(
      'ANIMATION_MORPH_PLAYBACK: clip, machine or layer binding required',
    );
  const read = (path: string) => {
    assertModelTransactionPaths(root, [path]);
    const absolute = join(root, path),
      stat = lstatSync(absolute);
    if (!stat.isFile() || stat.size > 16 * 1024 * 1024)
      throw Error('ANIMATION_MORPH_BUDGET');
    const bytes = readFileSync(absolute);
    if (bytes.length !== stat.size) throw Error('ANIMATION_MORPH_STALE');
    return {
      path,
      source: bytes.toString('utf8'),
      hash: createHash('sha256').update(bytes).digest('hex'),
    };
  };
  const file = read(a.sourcePath),
    source = parseAnimationSource(file.source),
    skin =
      a.schemaVersion === '1.5.0' ||
      a.schemaVersion === '1.6.0' ||
      a.schemaVersion === '1.7.0'
        ? source.meshes?.find((s) => s.id === a.meshBindingId)
        : source.skins.find((s) => s.id === a.skinId);
  if (!skin || skin.meshResourceId !== meshId)
    throw Error('ANIMATION_MORPH_MESH');
  const dependencies = animationProjectDependencies(source, read);
  const dependency =
    a.schemaVersion === '1.5.0' ||
    a.schemaVersion === '1.6.0' ||
    a.schemaVersion === '1.7.0'
      ? dependencies.nodeMeshes?.find(
          (m) => m.meshBindingId === a.meshBindingId,
        )
      : dependencies.meshes.find((m) => m.skinId === a.skinId);
  if (!dependency) throw Error('ANIMATION_MORPH_MESH');
  const admitted = readAnimationMorphResource(
    root,
    morph,
    source,
    file.hash,
    skin.id,
    dependency.sourcePath,
    dependency.sourceHash,
  );
  return {
    ...admitted,
    source,
    sourcePath: a.sourcePath,
    modelPath: dependency.sourcePath,
    guards:
      a.schemaVersion === '1.5.0' ||
      a.schemaVersion === '1.6.0' ||
      a.schemaVersion === '1.7.0'
        ? dependencies.guards
        : undefined,
    retarget: undefined,
  };
}

import { createHash } from 'node:crypto';
import { lstatSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { assertModelTransactionPaths } from '../compiler/resource-path.ts';
import { resolveAnimationRetargetBinding } from './animation-retarget-binding.ts';
import { parseAnimationMorphRetargetBinding } from '../resource-validation/animation-morph-retarget-binding.ts';
import { animationProjectDependencies } from './animation-project-dependencies.ts';
import { readAnimationMorphResource } from './animation-morph-resource.ts';
import { parseAnimationMorphRetarget } from './animation-morph-retarget-parser.ts';
import { retargetAnimationMorphWeights } from './animation-morph-retarget.ts';
import { sampleAnimationMorphWeights } from './animation-morph.ts';

/** Admit donor and receiver closures at the exact versions used by skeletal
 * retargeting. No synthetic receiver clock or clip correspondence is created. */
export function readAnimationMorphRetargetResource(
  root: string,
  animation: unknown,
  meshId: string,
  value: unknown,
) {
  const guards = new Map<
    string,
    { path: string; sha256: string; bytes: number }
  >();
  const read = (path: string) => {
    assertModelTransactionPaths(root, [path]);
    const absolute = join(root, path),
      stat = lstatSync(absolute);
    if (!stat.isFile() || stat.size > 16 * 1024 * 1024)
      throw Error('ANIMATION_MORPH_RETARGET_BUDGET');
    const bytes = readFileSync(absolute);
    if (bytes.length !== stat.size)
      throw Error('ANIMATION_MORPH_RETARGET_STALE');
    const hash = createHash('sha256').update(bytes).digest('hex');
    const prior = guards.get(path);
    if (prior && prior.sha256 !== hash)
      throw Error('ANIMATION_MORPH_RETARGET_STALE');
    guards.set(path, { path, sha256: hash, bytes: bytes.length });
    if (
      guards.size > 16 ||
      [...guards.values()].reduce((n, g) => n + g.bytes, 0) > 64 * 1024 * 1024
    )
      throw Error('ANIMATION_MORPH_RETARGET_BUDGET');
    return { path, source: bytes.toString('utf8'), hash };
  };
  const binding = parseAnimationMorphRetargetBinding(value);
  const skeletal = resolveAnimationRetargetBinding(animation, meshId, read);
  const d = binding.retarget;
  if (
    d.sourcePath !== skeletal.binding.retarget.sourcePath ||
    d.sourceHash !== skeletal.binding.retarget.sourceHash ||
    binding.sourceHash !== skeletal.binding.retarget.targetHash
  )
    throw Error(
      'ANIMATION_MORPH_RETARGET_DRIVER: skeletal and expression donor/receiver revisions differ',
    );
  const donorSkin = skeletal.source.skins.find((s) => s.id === d.skinId);
  if (!donorSkin || donorSkin.skeletonId !== skeletal.profile.sourceSkeletonId)
    throw Error('ANIMATION_MORPH_RETARGET_DRIVER: donor skin mismatch');
  const dependency = (source: typeof skeletal.source, skinId: string) => {
    const mesh = animationProjectDependencies(source, read).meshes.find(
      (m) => m.skinId === skinId,
    );
    if (!mesh) throw Error('ANIMATION_MORPH_RETARGET_MODEL');
    return mesh;
  };
  const src = dependency(skeletal.source, d.skinId),
    dst = dependency(skeletal.target, skeletal.binding.skinId);
  if (src.sourcePath !== d.modelPath || src.sourceHash !== d.modelHash)
    throw Error('ANIMATION_MORPH_RETARGET_MODEL');
  const { retarget: _retarget, schemaVersion: _version, ...base } = binding;
  const target = readAnimationMorphResource(
    root,
    { ...base, schemaVersion: '1.0.0' },
    skeletal.target,
    binding.sourceHash,
    skeletal.binding.skinId,
    dst.sourcePath,
    dst.sourceHash,
  );
  const donor = readAnimationMorphResource(
    root,
    {
      schemaVersion: '1.0.0',
      morphPath: d.morphPath,
      morphHash: d.morphHash,
      sourceHash: d.sourceHash,
      modelHash: d.modelHash,
      weights: {},
    },
    skeletal.source,
    d.sourceHash,
    d.skinId,
    d.modelPath,
    d.modelHash,
  );
  for (const [path, expected] of [
    [binding.morphPath, binding.morphHash],
    [d.morphPath, d.morphHash],
    [d.profilePath, d.profileHash],
  ])
    if (read(path).hash !== expected)
      throw Error('ANIMATION_MORPH_RETARGET_STALE');
  const text = read(d.profilePath).source;
  const profile = parseAnimationMorphRetarget(
    text,
    donor.definition,
    target.definition,
  );
  return {
    binding,
    skeletal,
    donor,
    target,
    profile,
    targetModelPath: dst.sourcePath,
    guards: [...guards.values()].sort((a, b) => a.path.localeCompare(b.path)),
  };
}
export function sampleAnimationMorphRetargetResource(
  resource: ReturnType<typeof readAnimationMorphRetargetResource>,
  tick: number,
) {
  const sampled = sampleAnimationMorphWeights(
    resource.donor.definition,
    resource.skeletal.source,
    resource.skeletal.binding.state,
    tick,
  );
  return {
    sourceTick: sampled.sourceTick,
    weights: {
      ...retargetAnimationMorphWeights(
        resource.donor.definition,
        resource.target.definition,
        sampled.weights,
        resource.profile,
      ),
      ...resource.binding.weights,
    },
  };
}

import { createHash } from 'node:crypto';
import { ANIMATION_RESOURCE_SAFETY } from '../contracts/animation-resource-safety.ts';
import { lstatSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { assertModelTransactionPaths } from '../compiler/resource-path.ts';
import { resolveNativePreviewResource } from '../compiler/native-preview-resource.ts';
import { usesNativeRuntime } from '../compiler/native-runtime-selection.ts';
import { parseAnimationSource } from '../resource-validation/animation-source.ts';
import { parseAnimationInstance } from './animation-instance.ts';
import type { AnimationSceneBinding } from '../contracts/animation-bindings.ts';

/** Native basic bindings name verified physical runtime artifacts. */
export function loadNativeAnimationPreviewSource(
  root: string,
  binding: Extract<AnimationSceneBinding, { schemaVersion: '1.8.0' | '1.9.0' }>,
  resourceId: string,
  artifactHash: string,
) {
  const fail = (message: string): never => {
    throw Error(`NATIVE_ANIMATION_PREVIEW_INVALID: ${message}`);
  };
  if (!usesNativeRuntime(root))
    fail('Native binding requires a native project.');
  const guards = new Map<string, { path: string; sha256: string }>();
  const hash = (bytes: Uint8Array) =>
    createHash('sha256').update(bytes).digest('hex');
  const read = (path: string, limit: number) => {
    assertModelTransactionPaths(root, [path]);
    const file = join(root, path),
      stat = lstatSync(file);
    if (!stat.isFile() || stat.size > limit) fail('Source size budget.');
    const bytes = readFileSync(file);
    if (bytes.length !== stat.size) fail('Source changed during read.');
    const sha256 = hash(bytes),
      previous = guards.get(path);
    if (previous && previous.sha256 !== sha256)
      fail('Source revision changed.');
    guards.set(path, { path, sha256 });
    return bytes;
  };
  const selected = resolveNativePreviewResource(
    root,
    resourceId,
    artifactHash,
    read,
  );
  // Only selected metadata establishes the returned immutable resource. Other
  // candidates are discovery reads, not dependencies of the chosen bytes.
  guards.clear();
  for (const dependency of selected.dependencies)
    guards.set(dependency.path, {
      path: dependency.path,
      sha256: hash(dependency.bytes),
    });
  const resource = selected.resource;
  if (
    !resource ||
    resource.kind !== 'mesh' ||
    (resource.derivedHash ?? resource.sourceHash) !== artifactHash
  )
    fail('Native mesh catalog identity mismatch.');
  const bytes = read(binding.sourcePath, ANIMATION_RESOURCE_SAFETY.sourceBytes);
  if (hash(bytes) !== binding.sourceHash)
    fail('Animation source revision mismatch.');
  const source = parseAnimationSource(bytes.toString('utf8'));
  parseAnimationInstance(JSON.stringify(binding.state), source);
  const skin = source.skins.find((s) => s.id === binding.skinId);
  if (!skin || skin.meshResourceId !== resourceId)
    fail('Skin resource identity mismatch.');
  const revisionGuards = [...guards.values()];
  return {
    source,
    guards: revisionGuards,
    modelDependencies: [
      {
        skinId: skin!.id,
        resourceId,
        partId: skin!.meshPartId,
        sourcePath: binding.sourcePath,
        sourceHash: binding.sourceHash,
        vertexCount: skin!.vertices.length,
      },
    ],
    nodeModelDependencies: [] as Array<{
      meshBindingId: string;
      resourceId: string;
      partId: string;
      sourceHash: string;
      sourcePath: string;
    }>,
    assertCurrent() {
      for (const guard of revisionGuards) {
        const current = read(guard.path, guard.path === binding.sourcePath
          ? ANIMATION_RESOURCE_SAFETY.sourceBytes
          : ANIMATION_RESOURCE_SAFETY.metadataBytes);
        if (hash(current) !== guard.sha256)
          fail('Dependency revision changed.');
      }
    },
  };
}

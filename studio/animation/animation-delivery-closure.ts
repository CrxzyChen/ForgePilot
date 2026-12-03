import { createHash } from 'node:crypto';
import { lstatSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { SceneDocument } from '../contracts/scene-documents.ts';
import { assertModelTransactionPaths } from '../compiler/resource-path.ts';
import { buildAnimationResourcePreview } from './animation-resource-preview.ts';
import { animationEventRuntimeResources } from './animation-event-runtime-resources.ts';
import { animationRootMotionResources } from './animation-root-motion-resources.ts';
import { animationBoneLodResources } from './animation-bone-lod-resources.ts';
import { animationLodResources } from './animation-lod-resources.ts';
import { prepareSocketRuntime } from './animation-socket-runtime.ts';

/** Reuse runtime admission and dependency receipts; never infer files from arbitrary JSON strings. */
export function animationDeliveryClosure(
  root: string,
  documents: readonly Pick<SceneDocument, 'objects'>[],
  inspectorExecutable: string,
) {
  const files = new Map<
    string,
    { path: string; sha256: string; bytes: number }
  >();
  let total = 0;
  const capture = (path: string, expected?: string) => {
    assertModelTransactionPaths(root, [path]);
    const stat = lstatSync(join(root, path));
    if (!stat.isFile() || stat.size > 128 * 1024 * 1024)
      throw Error(`ANIMATION_DELIVERY_FILE: ${path}`);
    const bytes = readFileSync(join(root, path));
    const sha256 = createHash('sha256').update(bytes).digest('hex');
    if (
      bytes.length !== stat.size ||
      (expected && expected !== sha256) ||
      (files.has(path) && files.get(path)!.sha256 !== sha256)
    )
      throw Error(`ANIMATION_DELIVERY_STALE: ${path}`);
    if (!files.has(path)) {
      total += bytes.length;
      if (files.size >= 4096 || total > 512 * 1024 * 1024)
        throw Error('ANIMATION_DELIVERY_BUDGET');
      files.set(path, { path, sha256, bytes: bytes.length });
    }
    return bytes;
  };
  const manifest = JSON.parse(
    readFileSync(join(root, 'assets/asset-manifest.json'), 'utf8'),
  );
  const bindings: {
    resourceId: string;
    sourcePath: string;
    schemaVersion: string;
  }[] = [];
  for (const document of documents)
    for (const object of document.objects)
      for (const component of object.components) {
        if (
          component.type !== 'render:mesh3d' ||
          component.data.animation === undefined
        )
          continue;
        const data = component.data;
        const binding = data.animation as {
          sourcePath: string;
          schemaVersion: string;
        };
        const asset = manifest.assets.find(
          (a: { id: string }) => a.id === data.mesh,
        );
        if (!asset || typeof asset.sha256 !== 'string')
          throw Error(`ANIMATION_DELIVERY_MESH: ${String(data.mesh)}`);
        const source = capture(binding.sourcePath);
        const prepared = buildAnimationResourcePreview({
          kind: 'animation-resource-preview',
          requestId: 'delivery',
          projectRoot: root,
          inspectorExecutable,
          resourceId: asset.id,
          expectedArtifactHash: asset.sha256,
          expectedSourceHash: createHash('sha256').update(source).digest('hex'),
          binding,
          constraints: data.constraints,
          morph: data.morph,
          animationLod: data.animationLod,
          boneLod: data.boneLod,
        });
        for (const guard of prepared.guards) capture(guard.path, guard.sha256);
        bindings.push({
          resourceId: asset.id,
          sourcePath: binding.sourcePath,
          schemaVersion: binding.schemaVersion,
        });
      }
  if (bindings.length) {
    const revisions = [
      animationEventRuntimeResources(root, documents).revisions,
      animationRootMotionResources(root, documents).revisions,
      animationBoneLodResources(root, documents).revisions,
      animationLodResources(root, documents).revisions,
      prepareSocketRuntime(root, documents).revisions,
    ];
    for (const entries of revisions)
      for (const [path, hash] of Object.entries(entries)) capture(path, hash);
  }
  return {
    schemaVersion: '1.0.0' as const,
    target: 'forgepilot-native-player' as const,
    files: [...files.values()].sort((a, b) => a.path.localeCompare(b.path)),
    bindings,
    externalGlb: {
      animationIncluded: false,
      warning:
        'Published mesh GLB is static geometry; animation sources, state machines, constraints, events and morph runtime data require the native project closure.',
    },
    scope:
      'Runtime dependencies of authored scene/prefab bindings; dynamically constructed script paths are not inferred. Not a source-project archive or an external animated glTF exporter.',
  };
}

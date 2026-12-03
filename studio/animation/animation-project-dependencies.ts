import type { AnimationProjectDependencies } from '../contracts/commands/animation-results.ts';
import { linkAnimationModel } from './animation-mesh-link.ts';
import { AnimationSourceError, type AnimationSource } from '../contracts/animation-source.ts';

export type AnimationDependencyReader = (
  path: string,
) => { path: string; source: string; hash: string } | null;
/** Resolve registered editable sources; published GLB/render integrity is a separate gate. */
export function animationProjectDependencies(
  source: AnimationSource,
  read: AnimationDependencyReader,
): AnimationProjectDependencies {
  const fail = (path: string, message: string): never => {
    throw new AnimationSourceError([
      { code: 'ANIMATION_DEPENDENCY', path, message },
    ]);
  };
  const manifest = read('assets/asset-manifest.json');
  if (!manifest) return fail('/assets', 'Missing asset manifest.');
  let value: unknown;
  try {
    value = JSON.parse(manifest.source);
  } catch {
    return fail('/assets', 'Invalid asset manifest JSON.');
  }
  const document = value as {
    schemaVersion?: string;
    assets?: Record<string, unknown>[];
  } | null;
  if (
    !document ||
    document.schemaVersion !== '1.0.0' ||
    !Array.isArray(document.assets) ||
    document.assets.some((row) => !row || typeof row.id !== 'string') ||
    new Set(document.assets.map((row) => row.id)).size !==
      document.assets.length
  )
    return fail('/assets', 'Invalid manifest or duplicate resource IDs.');
  const guards = new Map([[manifest.path, manifest.hash]]);
  const linkedResources = new Map<string, {
    path: string; hash: string; linked: ReturnType<typeof linkAnimationModel>;
  }>();
  const resolveMesh = (
    skin: { id: string; meshResourceId: string; meshPartId: string },
    nodeMesh = false,
  ) => {
    const row = document.assets!.find(
      (asset) => asset.id === skin.meshResourceId,
    );
    const origin = row?.source as Record<string, unknown> | undefined;
    if (
      !row ||
      row.kind !== 'mesh' ||
      row.status !== 'ready' ||
      origin?.type !== 'model-recipe' ||
      typeof origin.path !== 'string' ||
      typeof origin.sourceHash !== 'string' ||
      typeof origin.modelId !== 'string'
    )
      return fail(
        `/skins/${skin.id}/meshResourceId`,
        'Expected a ready model-recipe mesh resource.',
      );
    const path = origin.path;
    if (
      !/^models\/.+\.model\.json$/.test(path) ||
      /[\\:]/.test(path) ||
      path.split('/').some((part) => !part || part === '.' || part === '..')
    )
      return fail('/assets/source/path', 'Unsafe model source path.');
    let prepared = linkedResources.get(skin.meshResourceId);
    if (!prepared) {
      const model = read(path);
      if (!model || model.hash !== origin.sourceHash)
        return fail(
          `/skins/${skin.id}/meshResourceId`,
          'Registered model source revision is missing or stale.',
        );
      const linked = linkAnimationModel(source, { id: skin.meshResourceId, source: model.source }, {
        skins: source.skins.filter(row => row.meshResourceId === skin.meshResourceId).map(row => row.id),
        nodes: (source.meshes ?? []).filter(row => row.meshResourceId === skin.meshResourceId).map(row => row.id),
      });
      if (linked.model.modelId !== origin.modelId)
        return fail('/assets/source/modelId', 'Model source identity differs from registration.');
      prepared = { path: model.path, hash: model.hash, linked };
      linkedResources.set(skin.meshResourceId, prepared);
      guards.set(model.path, model.hash);
    }
    const vertices = (nodeMesh ? prepared.linked.nodes : prepared.linked.skins).get(skin.id)!;
    return {
      resourceId: skin.meshResourceId,
      partId: skin.meshPartId,
      sourcePath: prepared.path,
      sourceHash: prepared.hash,
      vertexCount: vertices.size,
    };
  };
  const meshes = source.skins.map((skin) => ({
    skinId: skin.id,
    ...resolveMesh(skin),
  }));
  return {
    meshes,
    ...(source.meshes
      ? {
          nodeMeshes: source.meshes.map((mesh) => ({
            meshBindingId: mesh.id,
            ...resolveMesh(mesh, true),
          })),
        }
      : {}),
    guards: [...guards].map(([path, sha256]) => ({ path, sha256 })),
    scope:
      'Registered editable source identity and weights only; published GLB, material/texture closure and render parity are not checked.',
  };
}

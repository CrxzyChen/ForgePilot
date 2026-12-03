import { parseModelRecipe } from '../model/model-recipe.ts';
import { AnimationSourceError, type AnimationSource } from '../contracts/animation-source.ts';
import { type AnimationVector3 } from '../contracts/animation-bindings.ts';
import type { ModelRecipe } from '../model/model-types.ts';

type MeshResource = { id: string; source: string };
type MeshSelection = { skins: readonly string[]; nodes: readonly string[] };

/** One bounded parse for an authoring transaction; every selected binding still validates its complete vertex closure. */
export function linkAnimationModel(
  source: AnimationSource,
  resource: MeshResource,
  selection: MeshSelection = {
    skins: source.skins.map(skin => skin.id),
    nodes: (source.meshes ?? []).map(binding => binding.id),
  },
) {
  let recipe: ModelRecipe | undefined;
  const read = () => (recipe ??= parseModelRecipe(resource.source));
  const skins = new Map(selection.skins.map(id => [id, linkSkin(source, id, resource, read)]));
  const nodes = new Map(selection.nodes.map(id => [id, linkNode(source, id, resource, read)]));
  return { model: read(), skins, nodes };
}

/** Resolve explicit resource + part + vertex identities, never generated mesh indices. */
export function linkAnimationMesh(
  source: AnimationSource,
  skinId: string,
  resource: MeshResource,
): Map<string, AnimationVector3> {
  return linkSkin(source, skinId, resource, () => parseModelRecipe(resource.source));
}
function linkSkin(source: AnimationSource, skinId: string, resource: MeshResource, read: () => ModelRecipe) {
  const skin = source.skins.find((s) => s.id === skinId);
  if (!skin)
    throw new AnimationSourceError([
      {
        code: 'ANIMATION_MESH_REFERENCE',
        path: '/skinId',
        message: 'Unknown skin.',
      },
    ]);
  return linkVertices(
    skin.meshResourceId,
    skin.meshPartId,
    skin.vertices.map((v) => v.vertexId),
    resource,
    read,
  );
}
export function linkAnimationNodeMesh(
  source: AnimationSource,
  bindingId: string,
  resource: MeshResource,
) {
  return linkNode(source, bindingId, resource, () => parseModelRecipe(resource.source));
}
function linkNode(source: AnimationSource, bindingId: string, resource: MeshResource, read: () => ModelRecipe) {
  const binding = source.meshes?.find((m) => m.id === bindingId);
  if (!binding)
    throw new AnimationSourceError([
      {
        code: 'ANIMATION_MESH_REFERENCE',
        path: '/meshBindingId',
        message: 'Unknown node mesh binding.',
      },
    ]);
  return linkVertices(
    binding.meshResourceId,
    binding.meshPartId,
    binding.vertexIds,
    resource,
    read,
  );
}
function linkVertices(
  meshResourceId: string,
  meshPartId: string,
  vertexIds: readonly string[],
  resource: MeshResource,
  read: () => ModelRecipe,
): Map<string, AnimationVector3> {
  const fail = (path: string, message: string): never => {
    throw new AnimationSourceError([
      { code: 'ANIMATION_MESH_REFERENCE', path, message },
    ]);
  };
  if (resource.id !== meshResourceId)
    return fail(
      '/meshResourceId',
      'Resolved resource identity differs from skin reference.',
    );
  const recipe = read();
  const part = recipe.parts.find((p) => p.id === meshPartId);
  if (!part)
    return fail('/meshPartId', 'Part is absent from the linked model source.');
  if (part.geometry.kind !== 'controlMesh')
    return fail(
      '/meshPartId',
      'Stable skin vertices currently require control-mesh authoring topology.',
    );
  const vertices = new Map(
    part.geometry.mesh.vertices.map((v) => [
      v.id,
      [...v.position] as AnimationVector3,
    ]),
  );
  const weighted = new Set(vertexIds);
  for (const vertexId of vertexIds)
    if (!vertices.has(vertexId))
      return fail(
        `/vertices/${vertexId}`,
        'Bound vertex is absent from model part.',
      );
  for (const id of vertices.keys())
    if (!weighted.has(id))
      return fail(
        `/vertices/${id}`,
        'Every authoring vertex must be included in the binding.',
      );
  return vertices;
}

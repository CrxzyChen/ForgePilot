import type { ModelRecipe } from './model-types.ts';
import { ModelDocumentError } from '../contracts/model-error.ts';
import { controlUvIslands } from './control-uv-islands.ts';
import { validControlSelection, type ControlSelection } from './control-selection.ts';

/** Read-only semantic neighborhood. No renderer handles or unbounded adjacency. */
export function queryControlSelection(recipe: ModelRecipe, value: unknown) {
  const fail = (): never => {
    throw new ModelDocumentError(
      'MODEL_SELECTION_INVALID',
      '/selection',
      'Expected an existing source partId, supported selection kind and stable element id.',
    );
  };
  if (!value || typeof value !== 'object' || Array.isArray(value))
    return fail();
  const fields = value as Record<string, unknown>;
  if (
    Object.keys(fields).length !== 3 ||
    ['partId', 'kind', 'id'].some((key) => typeof fields[key] !== 'string') ||
    ![
      'vertex',
      'edge',
      'face',
      'path-node',
      'profile-point',
      'loft-section',
      'uv-island',
    ].includes(String(fields.kind))
  )
    return fail();
  const sourcePart = recipe.parts.find((part) => part.id === fields.partId);
  const geometry = sourcePart?.geometry;
  if (fields.kind === 'uv-island') {
    if (geometry?.kind !== 'controlMesh' || !geometry.uv) return fail();
    const island = controlUvIslands(geometry.mesh, geometry.uv).find((group) =>
      group.faceIds.includes(String(fields.id)),
    );
    if (!island) return fail();
    return {
      selection: structuredClone(fields),
      element: { id: fields.id },
      coordinateSpace: 'uv',
      faces: {
        ids: island.faceIds.slice(0, 100),
        total: island.faceIds.length,
        truncated: island.faceIds.length > 100,
      },
      bounds: { min: [...island.min], max: [...island.max] },
      semantics:
        'id is an existing source face anchoring its current UV-connected island, not a generated island handle. Uses the same shared-edge UV continuity as the editor. Pass complete face IDs to mesh.uv.transform with the queried sourceHash. If truncated, read full source and resolve the whole island before editing; never treat this subset as the entire island. Query again after source changes.',
    };
  }
  if (fields.kind === 'path-node' || fields.kind === 'profile-point') {
    if (geometry?.kind !== 'sweep') return fail();
    const pathNode = fields.kind === 'path-node';
    const elements = pathNode ? geometry.path : geometry.profile;
    const index = elements.findIndex((element) => element.id === fields.id);
    if (index < 0) return fail();
    const neighbor = (offset: number) => {
      const target = pathNode
        ? index + offset
        : (index + offset + elements.length) % elements.length;
      return elements[target]?.id ?? null;
    };
    return {
      selection: structuredClone(fields),
      element: structuredClone(elements[index]),
      coordinateSpace: pathNode ? 'part-local' : 'profile-local-uv-plane',
      neighbors: {
        previous: neighbor(-1),
        next: neighbor(1),
        closed: !pathNode,
      },
      parameters: {
        up: [...geometry.up],
        interpolation: geometry.interpolation,
        steps: geometry.steps,
        caps: geometry.caps,
        thickness: geometry.thickness ?? null,
        uvMapping: structuredClone(geometry.uvMapping ?? null),
      },
      semantics:
        'Source controls only, not generated stations or mesh vertices. Neighbors follow source order; profile wraps, path does not. Query the full source before a whole-geometry part.update and retain its sourceHash.',
    };
  }
  if (fields.kind === 'loft-section') {
    if (geometry?.kind !== 'loft') return fail();
    const index = geometry.sections.findIndex(
      (section) => section.id === fields.id,
    );
    if (index < 0) return fail();
    return {
      selection: structuredClone(fields),
      element: structuredClone(geometry.sections[index]),
      coordinateSpace: 'part-local',
      neighbors: {
        previous: geometry.sections[index - 1]?.id ?? null,
        next: geometry.sections[index + 1]?.id ?? null,
        closed: false,
      },
      parameters: {
        interpolation: geometry.interpolation,
        steps: geometry.steps,
        caps: geometry.caps,
        thickness: geometry.thickness ?? null,
        profileSampling: structuredClone(geometry.profileSampling ?? null),
        uvMapping: structuredClone(geometry.uvMapping ?? null),
      },
      semantics:
        'One source section with its stable profile point IDs. Point IDs correspond across sections; they are not global mesh vertices. Query the full source before a whole-geometry part.update and retain its sourceHash.',
    };
  }
  const selection = fields as ControlSelection;
  const part = recipe.parts.find((part) => part.id === selection.partId);
  if (
    !part ||
    part.geometry.kind !== 'controlMesh' ||
    !validControlSelection(part.geometry.mesh, part.id, selection)
  )
    return fail();
  const mesh = part.geometry.mesh;
  const element =
    selection.kind === 'vertex'
      ? mesh.vertices.find((v) => v.id === selection.id)!
      : selection.kind === 'edge'
        ? mesh.edges.find((e) => e.id === selection.id)!
        : mesh.faces.find((f) => f.id === selection.id)!;
  const vertexIds =
    selection.kind === 'vertex'
      ? [selection.id]
      : 'vertices' in element
        ? element.vertices
        : [];
  const vertices = new Set(vertexIds);
  const bounded = (ids: string[]) => ({
    ids: ids.sort().slice(0, 100),
    total: ids.length,
    truncated: ids.length > 100,
  });
  return {
    selection,
    element: structuredClone(element),
    coordinateSpace: 'part-local',
    vertices: mesh.vertices
      .filter((v) => vertices.has(v.id))
      .map((v) => structuredClone(v)),
    incidentEdges: bounded(
      mesh.edges
        .filter((e) => e.vertices.some((id) => vertices.has(id)))
        .map((e) => e.id),
    ),
    incidentFaces: bounded(
      mesh.faces
        .filter((f) => f.vertices.some((id) => vertices.has(id)))
        .map((f) => f.id),
    ),
    semantics:
      'Incident lists contain elements touching any selected vertex. They are bounded to 100 stable IDs; inspect truncated before assuming completeness.',
  };
}

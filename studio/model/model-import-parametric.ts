import type { ImportedDocument } from './model-import-overrides.ts';
import { buildModelGeometry, composeModelMatrix } from './model-geometry.ts';
import { parseModelRecipe } from './model-recipe.ts';
import { prepareModelTangents } from './model-tangent-frame.ts';
import { MODEL_GENERATOR_VERSION, MODEL_RECIPE_VERSION } from './model-types.ts';
import { ModelDocumentError } from '../contracts/model-error.ts';

function fail(message: string): never {
  throw new ModelDocumentError(
    'MODEL_IMPORT_OVERRIDE_INVALID',
    '/overrides',
    message,
  );
}

/** Local geometry stays declarative in the overlay; external mesh bytes are never reverse engineered. */
export function applyImportParametric(
  document: ImportedDocument,
  operation: Record<string, unknown>,
) {
  const adding = operation.kind === 'node.add-parametric';
  const keys = adding
    ? ['name', 'parentId', 'materialId', 'geometry', 'parameters']
    : ['geometry', 'parameters'];
  const value = operation.value as Record<string, unknown>;
  if (
    !value ||
    typeof value !== 'object' ||
    Array.isArray(value) ||
    Object.keys(value).length !== keys.length ||
    Object.keys(value).some((key) => !keys.includes(key))
  )
    fail('Unexpected parametric operation fields.');
  const id = operation.id as string;
  const existing = document.nodes.find((node) => node.id === id);
  if (adding) {
    if (existing || document.meshes.some((mesh) => mesh.partId === id))
      fail('Part identity already exists.');
    if (
      value.parentId !== null &&
      !document.nodes.some((node) => node.id === value.parentId)
    )
      fail('Unknown parametric parent.');
    if (
      !document.materials.some((material) => material.id === value.materialId)
    )
      fail('Unknown parametric material.');
    if (document.nodes.length >= 4096 || document.meshes.length >= 250)
      fail('Combined local and imported part budget exceeded.');
  } else if (!existing?.localParametric)
    fail(
      'Only locally authored parametric geometry can be changed; external meshes have no parameter recipe.',
    );
  const oldMesh = document.meshes.find((mesh) => mesh.nodeId === id);
  const materialId = adding ? value.materialId : oldMesh?.materialId;
  if (!materialId) fail('Missing local parametric material.');
  const source = JSON.stringify({
    schemaVersion: MODEL_RECIPE_VERSION,
    generatorVersion: MODEL_GENERATOR_VERSION,
    modelId: 'model:import-local',
    name: 'Local parametric part',
    units: 'meters',
    coordinateSystem: 'right-handed-y-up',
    parameters: value.parameters,
    parts: [
      {
        id,
        name: adding ? value.name : existing!.name,
        parentId: null,
        materialId,
        geometry: value.geometry,
        transform: {
          translation: [0, 0, 0],
          rotation: [0, 0, 0, 1],
          scale: [1, 1, 1],
        },
      },
    ],
    materials: [
      {
        id: materialId,
        name: 'Bound imported material',
        baseColor: [1, 1, 1, 1],
      },
    ],
  });
  const recipe = parseModelRecipe(source);
  const usedTriangles = document.meshes
    .filter((mesh) => mesh.nodeId !== id)
    .reduce((sum, mesh) => sum + mesh.geometry.indices.length / 3, 0);
  const built = buildModelGeometry(source, {
    triangleBudget: 100_000 - usedTriangles,
  });
  const mesh = built.meshes[0];
  const localParametric = {
    geometry: recipe.parts[0].geometry,
    parameters: recipe.parameters,
  };
  let geometry: ImportedDocument['meshes'][number]['geometry'] = {
    positions: mesh.positions,
    normals: mesh.normals,
    uvs: mesh.uvs,
    indices: mesh.indices,
    bounds: mesh.bounds,
    triangleCount: mesh.indices.length / 3,
    conversions: [],
  };
  if (
    document.materials.find((material) => material.id === materialId)
      ?.normalTexture
  ) {
    const frame = prepareModelTangents(mesh);
    geometry = {
      ...geometry,
      positions: [...frame.positions],
      normals: [...frame.normals],
      uvs: [...frame.uvs],
      tangents: [...frame.tangents],
      indices: Array.from({ length: frame.positions.length / 3 }, (_, i) => i),
      conversions: ['GENERATED_MIKKTSPACE_TANGENTS'],
    };
  }
  if (adding) {
    const identity = composeModelMatrix([0, 0, 0], [0, 0, 0, 1], [1, 1, 1]);
    document.nodes.push({
      id,
      name: recipe.parts[0].name,
      parentId: value.parentId as string | null,
      localMatrix: identity,
      worldMatrix: [...identity],
      localParametric,
    });
    document.meshes.push({
      partId: id,
      nodeId: id,
      parentId: value.parentId as string | null,
      materialId: materialId as string,
      geometry,
    });
  } else {
    existing!.localParametric = localParametric;
    oldMesh!.geometry = geometry;
  }
}

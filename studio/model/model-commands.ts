import type { Vector3 } from '../contracts/model-geometry.ts';
import { parseModelRecipe } from './model-recipe.ts';
import { serializeModelRecipe } from './model-source-serialization.ts';
import { relaxControlVertices } from './control-mesh-relax.ts';
import { moveControlFrames } from './control-frame-edit.ts';
import { remeshControlPatch } from './control-mesh-remesh.ts';
import recipeSchema from '../../schemas/model-recipe.schema.json' with { type: 'json' };
import { packControlUv } from './control-uv-islands.ts';
import { transformLoftSections } from './loft-transform.ts';
import {
  projectControlUv,
  splitControlUv,
  extrudeControlUv,
  transformControlUv,
} from './control-mesh-uv.ts';
import {
  splitControlEdge,
  extrudeControlFace,
  mirrorControlVertices,
  type MirrorVertexPair,
  type ExtrudeCorner,
} from './control-mesh-operations.ts';
import {
  type ModelPart,
  type ModelRecipe,
  type Scalar,
} from './model-types.ts';
import { ModelDocumentError } from '../contracts/model-error.ts';

/** Shared with discovery so advertised fields cannot drift from the reducer. */
export const MODEL_OPERATION_FIELDS: Record<string, string[]> = {
  'mesh.patch.remesh': ['partId', 'faceIds', 'guides'],
  'mesh.vertices.relax': ['partId', 'vertexIds', 'strength', 'iterations'],
  'mesh.uv.pack': ['partId', 'uvPadding'],
  'mesh.uv.transform': [
    'partId',
    'faceIds',
    'uvPivot',
    'uvScale',
    'uvOffset',
    'uvRotationDegrees',
  ],
  'mesh.uv.project': ['partId', 'projectionAxes', 'uvScale', 'uvOffset'],
  'loft.sections.transform': [
    'partId',
    'sectionIds',
    'pivot',
    'translation',
    'rotation',
    'scale',
  ],
  'loft.section.insert': [
    'partId',
    'afterSectionId',
    'newSectionId',
    'fraction',
  ],
  'loft.section.remove': ['partId', 'sectionId'],
  'loft.point.set': ['partId', 'sectionId', 'pointId', 'position'],
  'mesh.edges.crease': ['partId', 'edgeIds', 'enabled'],
  'mesh.vertices.mirror': ['partId', 'axis', 'plane', 'pairs'],
  'mesh.face.extrude': ['partId', 'faceId', 'offset', 'corners'],
  'mesh.edge.split': [
    'partId',
    'edgeId',
    'vertexId',
    'firstEdgeId',
    'secondEdgeId',
    'fraction',
  ],
  'model.upgrade': ['schemaVersion'],
  'mesh.vertices.set': ['partId', 'vertices'],
  'parameter.set': ['parameterId', 'value'],
  'parameter.remove': ['parameterId'],
  'part.add': ['part'],
  'part.update': ['partId', 'patch'],
  'part.remove': ['partId'],
  'part.duplicate': ['partId', 'newPartId', 'name'],
  'material.set': ['material'],
  'material.remove': ['materialId'],
  'model.rename': ['name'],
};
export const MODEL_PART_PATCH_FIELDS = [
  'name',
  'parentId',
  'materialId',
  'geometry',
  'transform',
  'array',
];

function fail(code: string, path: string, message: string): never {
  throw new ModelDocumentError(code, path, message);
}
function record(
  value: unknown,
  fields: string[],
  optional: string[] = [],
): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value))
    fail('MODEL_COMMAND_ARGUMENT', '', 'Expected an object.');
  const result = value as Record<string, unknown>;
  for (const field of fields)
    if (!Object.hasOwn(result, field))
      fail('MODEL_COMMAND_ARGUMENT', `/${field}`, 'Missing command field.');
  for (const field of Object.keys(result))
    if (!fields.includes(field) && !optional.includes(field))
      fail('MODEL_COMMAND_ARGUMENT', `/${field}`, 'Unknown command field.');
  return result;
}
function string(value: unknown, label: string): string {
  if (typeof value !== 'string' || !value.length)
    fail('MODEL_COMMAND_ARGUMENT', `/${label}`, 'Expected a non-empty string.');
  return value;
}

/** Pure shared semantic reducer. No IO, handles, or editor-only operation dialect.
 * The caller must build geometry before accepting a candidate (including geometry budgets).
 */
export function applyModelOperations(
  source: string,
  operations: unknown,
): string {
  const recipe = parseModelRecipe(source);
  return reduceModelOperations(recipe, operations).source;
}

/** A gesture can reuse its validated start while every candidate still passes
 * the shared reducer and full bounded source validation. Never mutates the start. */
export function createModelOperationPreview(source: string) {
  parseModelRecipe(source);
  // The immutable source was fully validated above. Native JSON parsing makes
  // a fresh owned copy without repeating validation or cloning object graphs.
  return (operations: unknown) =>
    reduceModelOperations(JSON.parse(source) as ModelRecipe, operations).recipe;
}

function reduceModelOperations(recipe: ModelRecipe, operations: unknown) {
  if (
    !Array.isArray(operations) ||
    !operations.length ||
    operations.length > 256
  )
    fail(
      'MODEL_COMMAND_ARGUMENT',
      '/operations',
      'Expected 1–256 semantic operations.',
    );
  // Updates cannot change IDs/order. A batch lookup avoids a linear search for
  // each selected part; structural/mixed command batches keep the general path.
  const partIndexes = operations.every(
    (value: unknown) =>
      value &&
      typeof value === 'object' &&
      !Array.isArray(value) &&
      (value as Record<string, unknown>).kind === 'part.update',
  )
    ? new Map(recipe.parts.map((part, index) => [part.id, index]))
    : undefined;
  for (const value of operations) edit(recipe, value, partIndexes);
  const after = serializeModelRecipe(recipe);
  return { source: after, recipe: parseModelRecipe(after) };
}

function edit(
  recipe: ModelRecipe,
  value: unknown,
  partIndexes?: ReadonlyMap<string, number>,
): void {
  if (!value || typeof value !== 'object' || Array.isArray(value))
    fail(
      'MODEL_COMMAND_ARGUMENT',
      '/operations',
      'Expected a semantic operation.',
    );
  const op = value as Record<string, unknown>;
  const kind = string(op.kind, 'kind');
  const fields = MODEL_OPERATION_FIELDS;
  if (!Object.hasOwn(fields, kind))
    fail('MODEL_OPERATION_UNKNOWN', '/operations/kind', kind);
  record(op, ['kind', ...fields[kind]]);
  if (kind === 'mesh.patch.remesh') {
    const part = recipe.parts.find(p => p.id === op.partId);
    if (!part || part.geometry.kind !== 'controlMesh')
      fail('MODEL_GEOMETRY', '/partId', 'Expected a control-mesh part.');
    const result = remeshControlPatch(part.geometry, op.faceIds, op.guides);
    if (!result.flips.length)
      fail('MODEL_REMESH_UNCHANGED', '/guides', '当前选区没有可沿引导线安全翻转的边。');
    part.geometry = result.geometry;
  } else if (kind === 'mesh.vertices.relax') {
    const part = recipe.parts.find((p) => p.id === op.partId);
    if (!part || part.geometry.kind !== 'controlMesh')
      fail('MODEL_GEOMETRY', '/partId', 'Expected a control-mesh part.');
    part.geometry.mesh = relaxControlVertices(
      part.geometry.mesh,
      op.vertexIds,
      op.strength,
      op.iterations,
      part.geometry.creaseEdges,
    );
  } else if (kind === 'mesh.uv.pack') {
    const part = recipe.parts.find((p) => p.id === op.partId);
    if (!part || part.geometry.kind !== 'controlMesh' || !part.geometry.uv)
      fail(
        'MODEL_GEOMETRY',
        '/partId',
        'Expected a control mesh with authored UVs.',
      );
    part.geometry.uv = packControlUv(
      part.geometry.mesh,
      part.geometry.uv,
      op.uvPadding,
    );
  } else if (kind === 'mesh.uv.transform') {
    const part = recipe.parts.find((p) => p.id === op.partId);
    if (!part || part.geometry.kind !== 'controlMesh' || !part.geometry.uv)
      fail(
        'MODEL_GEOMETRY',
        '/partId',
        'Expected a control mesh with authored UVs.',
      );
    part.geometry.uv = transformControlUv(
      part.geometry.mesh,
      part.geometry.uv,
      op.faceIds,
      op.uvPivot,
      op.uvScale,
      op.uvOffset,
      op.uvRotationDegrees,
    );
  } else if (kind === 'mesh.uv.project') {
    const part = recipe.parts.find((p) => p.id === op.partId);
    if (!part || part.geometry.kind !== 'controlMesh')
      fail('MODEL_GEOMETRY', '/partId', 'Expected a control-mesh part.');
    part.geometry.uv = projectControlUv(
      part.geometry.mesh,
      op.projectionAxes,
      op.uvScale,
      op.uvOffset,
    );
  } else if (kind === 'loft.sections.transform') {
    const part = recipe.parts.find((p) => p.id === op.partId);
    if (!part || part.geometry.kind !== 'loft')
      fail('MODEL_GEOMETRY', '/partId', 'Expected a loft part.');
    part.geometry = transformLoftSections(
      part.geometry,
      op.sectionIds,
      op.pivot,
      op.translation,
      op.rotation,
      op.scale,
    );
  } else if (kind === 'loft.section.insert' || kind === 'loft.section.remove') {
    const part = recipe.parts.find((p) => p.id === op.partId);
    if (!part || part.geometry.kind !== 'loft')
      fail('MODEL_GEOMETRY', '/partId', 'Expected a loft part.');
    const sections = part.geometry.sections;
    const index = sections.findIndex(
      (s) =>
        s.id ===
        (kind === 'loft.section.insert' ? op.afterSectionId : op.sectionId),
    );
    if (index < 0)
      fail(
        'MODEL_LOFT_SECTION_MISSING',
        '/sectionId',
        'Section ID does not exist.',
      );
    if (kind === 'loft.section.remove') {
      if (sections.length <= 2)
        fail(
          'MODEL_LOFT_SECTION_LIMIT',
          '/sectionId',
          'A loft needs at least two sections.',
        );
      sections.splice(index, 1);
    } else {
      if (index === sections.length - 1)
        fail(
          'MODEL_LOFT_SECTION_MISSING',
          '/afterSectionId',
          'Insertion requires a following section.',
        );
      if (sections.some((s) => s.id === op.newSectionId))
        fail(
          'MODEL_LOFT_SECTION_DUPLICATE',
          '/newSectionId',
          'Section ID already exists.',
        );
      const fraction = op.fraction;
      if (
        typeof fraction !== 'number' ||
        !Number.isFinite(fraction) ||
        fraction <= 0 ||
        fraction >= 1
      )
        fail(
          'MODEL_COMMAND_ARGUMENT',
          '/fraction',
          'Expected fraction strictly between zero and one.',
        );
      const start = sections[index],
        end = sections[index + 1];
      sections.splice(index + 1, 0, {
        id: string(op.newSectionId, 'newSectionId'),
        points: start.points.map((point, i) => ({
          id: point.id,
          position: point.position.map(
            (v, axis) => v + (end.points[i].position[axis] - v) * fraction,
          ) as Vector3,
        })),
      });
    }
  } else if (kind === 'loft.point.set') {
    const part = recipe.parts.find((p) => p.id === op.partId);
    if (!part || part.geometry.kind !== 'loft')
      fail('MODEL_GEOMETRY', '/partId', 'Expected a loft part.');
    const point = part.geometry.sections
      .find((s) => s.id === op.sectionId)
      ?.points.find((p) => p.id === op.pointId);
    if (!point)
      fail(
        'MODEL_LOFT_POINT_MISSING',
        '/pointId',
        'Section or point ID does not exist.',
      );
    point.position = structuredClone(op.position) as Vector3;
  } else if (kind === 'model.upgrade') {
    if (recipe.schemaVersion === '1.2.0')
      fail('MODEL_VERSION_UNSUPPORTED', '/schemaVersion', 'An upgrade cannot discard the 1.2.0 material sampler contract.');
    if (op.schemaVersion !== '1.1.0')
      fail(
        'MODEL_VERSION_UNSUPPORTED',
        '/schemaVersion',
        'Only an explicit upgrade to 1.1.0 is supported.',
      );
    recipe.schemaVersion = '1.1.0';
    recipe.generatorVersion = 'forgepilot-static-2';
  } else if (kind === 'mesh.vertices.set') {
    const part = recipe.parts.find(
      (part) => part.id === string(op.partId, 'partId'),
    );
    if (!part) fail('MODEL_PART_MISSING', '/partId', 'Part not found.');
    if (part.geometry.kind !== 'controlMesh')
      fail(
        'MODEL_GEOMETRY',
        '/partId',
        'Vertex editing requires control mesh geometry.',
      );
    if (
      !Array.isArray(op.vertices) ||
      !op.vertices.length ||
      op.vertices.length > 50_000
    )
      fail(
        'MODEL_COMMAND_ARGUMENT',
        '/vertices',
        'Expected 1–50000 vertex updates.',
      );
    const vertices = new Map(
      part.geometry.mesh.vertices.map((vertex) => [vertex.id, vertex]),
    );
    const previous = part.geometry.frames && {
      ...part.geometry.mesh,
      vertices: part.geometry.mesh.vertices.map(vertex => ({ ...vertex })),
    };
    const changed = new Set<string>();
    for (const value of op.vertices) {
      const update = record(value, ['id', 'position']);
      const id = string(update.id, 'id');
      if (changed.has(id))
        fail(
          'MODEL_COMMAND_ARGUMENT',
          '/vertices',
          `Repeated update for ${id}.`,
        );
      changed.add(id);
      const vertex = vertices.get(id);
      if (!vertex) fail('MODEL_VERTEX_MISSING', '/vertices', id);
      // Full source validation below checks numeric shape/range and topology.
      vertex.position = structuredClone(
        update.position,
      ) as typeof vertex.position;
    }
    if (previous && part.geometry.frames)
      moveControlFrames(previous, part.geometry.mesh, part.geometry.frames);
  } else if (kind === 'mesh.edges.crease') {
    const part = recipe.parts.find(
      (part) => part.id === string(op.partId, 'partId'),
    );
    if (!part) fail('MODEL_PART_MISSING', '/partId', 'Part not found.');
    if (part.geometry.kind !== 'controlMesh')
      fail(
        'MODEL_GEOMETRY',
        '/partId',
        'Crease editing requires a control mesh.',
      );
    const ids = op.edgeIds;
    const existing = new Set(part.geometry.mesh.edges.map((edge) => edge.id));
    if (
      typeof op.enabled !== 'boolean' ||
      !Array.isArray(ids) ||
      ids.length < 1 ||
      ids.length > existing.size ||
      new Set(ids).size !== ids.length ||
      ids.some((id) => typeof id !== 'string' || !existing.has(id))
    )
      fail(
        'CONTROL_MESH_CREASE_ARGUMENT',
        '/edgeIds',
        'Expected unique existing edge IDs and a boolean enabled flag.',
      );
    const creases = new Set(part.geometry.creaseEdges ?? []);
    for (const id of ids) {
      if (op.enabled) creases.add(id);
      else creases.delete(id);
    }
    part.geometry.creaseEdges = [...creases].sort();
  } else if (kind === 'mesh.vertices.mirror') {
    const part = recipe.parts.find(
      (part) => part.id === string(op.partId, 'partId'),
    );
    if (!part) fail('MODEL_PART_MISSING', '/partId', 'Part not found.');
    if (part.geometry.kind !== 'controlMesh')
      fail(
        'MODEL_GEOMETRY',
        '/partId',
        'Vertex mirroring requires a control mesh.',
      );
    part.geometry.mesh = mirrorControlVertices(part.geometry.mesh, {
      axis: op.axis as 'x' | 'y' | 'z',
      plane: op.plane as number,
      pairs: op.pairs as MirrorVertexPair[],
    });
  } else if (kind === 'mesh.face.extrude') {
    const part = recipe.parts.find(
      (part) => part.id === string(op.partId, 'partId'),
    );
    if (!part) fail('MODEL_PART_MISSING', '/partId', 'Part not found.');
    if (part.geometry.kind !== 'controlMesh')
      fail(
        'MODEL_GEOMETRY',
        '/partId',
        'Face extrusion requires a control mesh.',
      );
    const oldMesh = part.geometry.mesh;
    const extruded = extrudeControlFace(oldMesh, {
      faceId: string(op.faceId, 'faceId'),
      offset: op.offset as [number, number, number],
      corners: op.corners as ExtrudeCorner[],
    });
    if (part.geometry.uv)
      part.geometry.uv = extrudeControlUv(
        oldMesh,
        part.geometry.uv,
        op.faceId as string,
        op.corners as ExtrudeCorner[],
        op.offset as number[],
      );
    part.geometry.mesh = extruded;
  } else if (kind === 'mesh.edge.split') {
    const part = recipe.parts.find(
      (part) => part.id === string(op.partId, 'partId'),
    );
    if (!part) fail('MODEL_PART_MISSING', '/partId', 'Part not found.');
    if (part.geometry.kind !== 'controlMesh')
      fail(
        'MODEL_GEOMETRY',
        '/partId',
        'Edge splitting requires a control mesh.',
      );
    const split = splitControlEdge(part.geometry.mesh, {
      edgeId: string(op.edgeId, 'edgeId'),
      vertexId: string(op.vertexId, 'vertexId'),
      firstEdgeId: string(op.firstEdgeId, 'firstEdgeId'),
      secondEdgeId: string(op.secondEdgeId, 'secondEdgeId'),
      fraction: op.fraction as number,
    });
    if (part.geometry.uv)
      part.geometry.uv = splitControlUv(
        part.geometry.mesh,
        part.geometry.uv,
        op.edgeId as string,
        op.vertexId as string,
        op.fraction as number,
      );
    part.geometry.mesh = split.mesh;
    if (part.geometry.creaseEdges)
      part.geometry.creaseEdges = part.geometry.creaseEdges.flatMap(
        (id) => split.replacements[id] ?? [id],
      );
  } else if (kind === 'parameter.set' || kind === 'parameter.remove') {
    const id = string(op.parameterId, 'parameterId'),
      index = recipe.parameters.findIndex((p) => p.id === id);
    if (kind === 'parameter.remove') {
      if (index < 0) fail('MODEL_PARAMETER_MISSING', '/parameterId', id);
      recipe.parameters.splice(index, 1);
    } else if (index < 0)
      recipe.parameters.push({ id, value: op.value as Scalar });
    else recipe.parameters[index].value = op.value as Scalar;
  } else if (kind === 'part.add')
    recipe.parts.push(structuredClone(op.part) as ModelPart);
  else if (kind.startsWith('part.')) {
    const id = string(op.partId, 'partId'),
      index = partIndexes
        ? (partIndexes.get(id) ?? -1)
        : recipe.parts.findIndex((p) => p.id === id);
    if (index < 0) fail('MODEL_PART_MISSING', '/partId', id);
    if (kind === 'part.remove') recipe.parts.splice(index, 1);
    else if (kind === 'part.duplicate') {
      const clone = structuredClone(recipe.parts[index]);
      clone.id = string(op.newPartId, 'newPartId');
      clone.name = string(op.name, 'name');
      delete clone.array;
      recipe.parts.push(clone);
    } else {
      if (!op.patch || typeof op.patch !== 'object' || Array.isArray(op.patch))
        fail('MODEL_COMMAND_ARGUMENT', '/patch', 'Expected part fields.');
      for (const key of Object.keys(op.patch))
        if (!MODEL_PART_PATCH_FIELDS.includes(key))
          fail(
            'MODEL_COMMAND_ARGUMENT',
            `/patch/${key}`,
            'Part identity and internal handles cannot be patched.',
          );
      Object.assign(recipe.parts[index], structuredClone(op.patch));
    }
  } else if (kind === 'material.set') {
    const material = record(
      op.material,
      ['id', 'name', 'baseColor'],
      Object.keys(recipeSchema.properties.materials.items.properties),
    ) as ModelRecipe['materials'][number];
    const index = recipe.materials.findIndex((m) => m.id === material.id);
    if (index < 0) recipe.materials.push(structuredClone(material));
    else recipe.materials[index] = structuredClone(material);
  } else if (kind === 'material.remove') {
    const index = recipe.materials.findIndex((m) => m.id === op.materialId);
    if (index < 0)
      fail('MODEL_MATERIAL_MISSING', '/materialId', 'Material not found.');
    recipe.materials.splice(index, 1);
  } else recipe.name = string(op.name, 'name');
}

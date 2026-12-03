import recipeSchema from '../../schemas/model-recipe.schema.json' with { type: 'json' };
import { MODEL_OPERATION_FIELDS, MODEL_PART_PATCH_FIELDS } from './model-commands.ts';

const partProperties: Record<string, unknown> =
  recipeSchema.$defs.part.properties;
const id = recipeSchema.properties.modelId;
const fields: Record<string, unknown> = {
  guides: {
    type: 'array', minItems: 1, maxItems: 2,
    items: { type: 'array', minItems: 2, maxItems: 64, items: { $ref: '#/$defs/controlMesh_vertex/properties/position' } },
  },
  vertexIds: {
    type: 'array',
    minItems: 1,
    maxItems: 50000,
    uniqueItems: true,
    items: id,
  },
  strength: {
    type: 'number',
    exclusiveMinimum: 0,
    maximum: 1,
    description:
      'Uniform Laplacian strength. Edits selected cage positions; may shrink volume. Mesh boundary and crease endpoints remain fixed.',
  },
  iterations: { type: 'integer', minimum: 1, maximum: 20 },
  uvPadding: { type: 'number', minimum: 0, exclusiveMaximum: 0.5 },
  faceIds: {
    type: 'array',
    minItems: 1,
    maxItems: 50000,
    uniqueItems: true,
    items: id,
  },
  uvPivot: {
    type: 'array',
    minItems: 2,
    maxItems: 2,
    items: { type: 'number', minimum: -1000000, maximum: 1000000 },
  },
  uvRotationDegrees: { type: 'number', minimum: -360000, maximum: 360000 },
  projectionAxes: { enum: ['xy', 'xz', 'yz'] },
  uvScale: {
    type: 'array',
    minItems: 2,
    maxItems: 2,
    items: {
      type: 'number',
      minimum: -1000000,
      maximum: 1000000,
      not: { const: 0 },
    },
  },
  uvOffset: {
    type: 'array',
    minItems: 2,
    maxItems: 2,
    items: { type: 'number', minimum: -1000000, maximum: 1000000 },
  },
  sectionIds: {
    type: 'array',
    minItems: 1,
    maxItems: 128,
    uniqueItems: true,
    items: id,
  },
  pivot: { $ref: '#/$defs/controlMesh_vertex/properties/position' },
  translation: { $ref: '#/$defs/controlMesh_vertex/properties/position' },
  rotation: {
    type: 'array',
    minItems: 4,
    maxItems: 4,
    items: { type: 'number', minimum: -1.000001, maximum: 1.000001 },
  },
  scale: {
    type: 'array',
    minItems: 3,
    maxItems: 3,
    items: { type: 'number', exclusiveMinimum: 0, maximum: 1000000 },
  },
  afterSectionId: id,
  newSectionId: id,
  sectionId: id,
  pointId: id,
  position: { $ref: '#/$defs/controlMesh_vertex/properties/position' },
  enabled: { type: 'boolean' },
  edgeIds: {
    type: 'array',
    minItems: 1,
    maxItems: 100000,
    uniqueItems: true,
    items: id,
  },
  axis: { enum: ['x', 'y', 'z'] },
  plane: { type: 'number', minimum: -1000000, maximum: 1000000 },
  pairs: {
    type: 'array',
    minItems: 1,
    maxItems: 50000,
    items: {
      type: 'object',
      properties: { sourceId: id, targetId: id },
      required: ['sourceId', 'targetId'],
      additionalProperties: false,
    },
  },
  faceId: id,
  offset: {
    type: 'array',
    minItems: 3,
    maxItems: 3,
    items: { type: 'number', minimum: -1000000, maximum: 1000000 },
  },
  corners: {
    type: 'array',
    minItems: 3,
    maxItems: 64,
    items: {
      type: 'object',
      properties: {
        sourceVertexId: id,
        vertexId: id,
        verticalEdgeId: id,
        topEdgeId: id,
        sideFaceId: id,
      },
      required: [
        'sourceVertexId',
        'vertexId',
        'verticalEdgeId',
        'topEdgeId',
        'sideFaceId',
      ],
      additionalProperties: false,
    },
  },
  edgeId: id,
  vertexId: id,
  firstEdgeId: id,
  secondEdgeId: id,
  fraction: { type: 'number', exclusiveMinimum: 0, exclusiveMaximum: 1 },
  schemaVersion: { const: '1.1.0' },
  vertices: {
    type: 'array',
    minItems: 1,
    maxItems: 50000,
    items: { $ref: '#/$defs/controlMesh_vertex' },
  },
  parameterId: id,
  value: { $ref: '#/$defs/scalar' },
  partId: id,
  newPartId: id,
  materialId: id,
  name: recipeSchema.properties.name,
  part: { $ref: '#/$defs/part' },
  material: recipeSchema.properties.materials.items,
  patch: {
    type: 'object',
    description:
      'Replace the specified whole part fields, not a deep merge. Identity cannot change. Omitted fields are preserved.',
    properties: Object.fromEntries(
      MODEL_PART_PATCH_FIELDS.map((key) => [key, partProperties[key]]),
    ),
    additionalProperties: false,
  },
};

/** Self-contained JSON Schema: local references resolve against this document. */
export const MODEL_OPERATION_SCHEMA = {
  $schema: 'https://json-schema.org/draft/2020-12/schema',
  title: 'ForgePilot semantic model operations',
  description:
    'Structural fields only. Preview additionally validates references, dimensions, constraints and geometry budgets before configured authorization. A part duplicate copies one part, preserves its parent/material, and drops its array; it does not duplicate descendants.',
  type: 'array',
  minItems: 1,
  maxItems: 256,
  items: {
    oneOf: Object.entries(MODEL_OPERATION_FIELDS).map(([kind, names]) => ({
      type: 'object',
      properties: {
        kind: { const: kind },
        ...Object.fromEntries(names.map((name) => [name, fields[name]])),
      },
      required: ['kind', ...names],
      additionalProperties: false,
    })),
  },
  $defs: recipeSchema.$defs,
};

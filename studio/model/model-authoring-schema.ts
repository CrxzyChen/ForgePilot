import recipeSchema from '../../schemas/model-recipe.schema.json' with { type: 'json' };
import materialSchema from '../../schemas/material-source.schema.json' with { type: 'json' };
import { MODEL_OPERATION_SCHEMA } from './model-operation-schema.ts';

// Embedded schemas share the outer document's $defs. Keeping a nested $id would
// change the base URI and make otherwise local references resolve elsewhere.
const embedded = (schema: object) =>
  Object.fromEntries(
    Object.entries(schema).filter(
      ([key]) => !['$id', '$schema', '$defs'].includes(key),
    ),
  );
const path = {
  type: 'string',
  minLength: 1,
  maxLength: 512,
  pattern: '^models/.+\\.model\\.json$',
  description:
    'Project-relative recipe path. Runtime validation additionally rejects links, traversal, control characters and unsafe Windows segments.',
};
const sourceHash = { type: 'string', pattern: '^[a-f0-9]{64}$' };
// Material IDs have their own schema namespace. Stripping the embedded $defs
// without rewriting its references leaves material.create/edit unresolvable.
const materialNamespace = (value: unknown): unknown => {
  if (Array.isArray(value)) return value.map(materialNamespace);
  if (!value || typeof value !== 'object') return value;
  return Object.fromEntries(
    Object.entries(value).map(([key, child]) => [
      key,
      key === '$ref' &&
      typeof child === 'string' &&
      child.startsWith('#/$defs/')
        ? child.replace('#/$defs/', '#/$defs/material_')
        : materialNamespace(child),
    ]),
  );
};
const materialInput = materialNamespace(embedded(materialSchema));
const definitions = {
  ...recipeSchema.$defs,
  ...Object.fromEntries(
    Object.entries(materialSchema.$defs).map(([key, value]) => [
      `material_${key}`,
      materialNamespace(value),
    ]),
  ),
};
const object = (properties: Record<string, unknown>) => ({
  type: 'object',
  properties,
  required: Object.keys(properties),
  additionalProperties: false,
});
const inputs = {
  'material.create': object({
    path: {
      type: 'string',
      maxLength: 512,
      pattern: '^assets/materials/.+\\.material\\.json$',
    },
    expectedSourceHash: { type: 'null' },
    expectedManifestHash: sourceHash,
    material: materialInput,
  }),
  'material.edit': object({
    path: {
      type: 'string',
      maxLength: 512,
      pattern: '^assets/materials/.+\\.material\\.json$',
    },
    expectedSourceHash: sourceHash,
    expectedManifestHash: sourceHash,
    material: materialInput,
  }),
  'model.create': object({
    path,
    expectedSourceHash: { type: 'null' },
    recipe: embedded(recipeSchema),
  }),
  'model.edit': object({
    path,
    expectedSourceHash: sourceHash,
    operations: embedded(MODEL_OPERATION_SCHEMA),
  }),
  'model.duplicate': object({
    sourcePath: path,
    path,
    expectedSourceHash: sourceHash,
    modelId: recipeSchema.properties.modelId,
    name: recipeSchema.properties.name,
  }),
};

/** Command inputs, not directly callable MCP tools: writes use ChangeSets. */
export const MODEL_AUTHORING_CONTRACTS = Object.entries(inputs).map(
  ([command, input]) => ({
    command,
    version: '1.0.0',
    availability: 'implemented',
    effect: 'project-authoring-write',
    transport: {
      preview: 'model.preview',
      propose: 'change.propose',
      apply: 'change.apply',
      approval: 'configured-policy',
    },
    inputSchema: {
      $schema: 'https://json-schema.org/draft/2020-12/schema',
      ...input,
      $defs: definitions,
    },
  }),
);

export const MODEL_PREVIEW_INPUT_SCHEMA = {
  $schema: 'https://json-schema.org/draft/2020-12/schema',
  type: 'object',
  properties: {
    command: { enum: Object.keys(inputs) },
    input: { type: 'object' },
  },
  required: ['command', 'input'],
  additionalProperties: false,
  oneOf: Object.entries(inputs).map(([command, input]) => ({
    properties: { command: { const: command }, input },
  })),
  $defs: definitions,
};

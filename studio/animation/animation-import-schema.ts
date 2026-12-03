/** Shared discovery schema; creation is submitted only through ChangeSet. */
export const ANIMATION_IMPORT_QUERY_SCHEMA = {
  type: 'object',
  properties: {
    descriptorPath: {
      type: 'string',
      pattern:
        '^models/imports/animation-[a-f0-9]{32}/animation\\.import\\.json$',
    },
    expectedDescriptorHash: { type: 'string', pattern: '^[a-f0-9]{64}$' },
  },
  required: ['descriptorPath', 'expectedDescriptorHash'],
  additionalProperties: false,
};

export const ANIMATION_IMPORT_SCHEMA = {
  type: 'object',
  properties: {
    sourcePath: {
      type: 'string',
      minLength: 1,
      maxLength: 1024,
      pattern: '\\.glb$',
    },
    expectedSourceHash: { type: 'string', pattern: '^[a-f0-9]{64}$' },
    importId: { type: 'string', minLength: 1, maxLength: 160 },
    animationId: { type: 'string', minLength: 1, maxLength: 160 },
    modelId: { type: 'string', minLength: 1, maxLength: 160 },
    resourceId: { type: 'string', minLength: 1, maxLength: 160 },
    name: { type: 'string', minLength: 1, maxLength: 160 },
    ticksPerSecond: { type: 'integer', minimum: 1, maximum: 1000 },
    missingNormals: { type: 'string', enum: ['reject', 'generate-flat'] },
    materialMode: { type: 'string', enum: ['standard-pbr'] },
    imageDependencies: {
      type: 'array',
      maxItems: 256,
      items: {
        type: 'object',
        properties: {
          uri: { type: 'string', minLength: 1, maxLength: 1024 },
          path: { type: 'string', minLength: 1, maxLength: 1024 },
          expectedHash: { type: 'string', pattern: '^[a-f0-9]{64}$' },
        },
        required: ['uri', 'path', 'expectedHash'],
        additionalProperties: false,
      },
    },
  },
  required: [
    'sourcePath',
    'expectedSourceHash',
    'importId',
    'animationId',
    'modelId',
    'resourceId',
    'name',
    'ticksPerSecond',
    'missingNormals',
  ],
  additionalProperties: false,
};

export const ANIMATION_IMPORT_INSPECT_SCHEMA = {
  ...ANIMATION_IMPORT_SCHEMA,
  required: ANIMATION_IMPORT_SCHEMA.required.filter(
    (key) => key !== 'expectedSourceHash',
  ),
};

export const ANIMATION_IMPORT_DESCRIPTION =
  'Inspect a project-relative staged GLB, optionally constrained by expectedSourceHash; returned create operations always bind the observed SHA-256 and prepare first-import model, animation source, immutable snapshot and asset registration without writes. Explicit normal conversion policy is required. External images require imageDependencies entries mapping each GLB uri to a project-relative path and expectedHash; no network access. Submit returned operations to change.propose, then use native approval/change.apply; rollback through change.propose_rollback. materialMode=standard-pbr preserves standard glTF PBR factors and texture channels in snapshot /1.1; omission preserves legacy snapshot /1.0 semantics. Current subset supports skinned triangle meshes and TRS clips, PNG/JPEG images, UV0/repeat/linear sampling. Reimport uses separate preview and commit commands; morphs remain unsupported. Generated geometry requires a scene animation binding for playback; inspect success is not rendered animation acceptance.';

export const ANIMATION_REIMPORT_PREVIEW_SCHEMA = {
  ...ANIMATION_IMPORT_SCHEMA,
  properties: {
    ...ANIMATION_IMPORT_SCHEMA.properties,
    ...ANIMATION_IMPORT_QUERY_SCHEMA.properties,
    resolutions: {
      type: 'array',
      maxItems: 1000000,
      items: {
        type: 'object',
        properties: {
          previousId: { type: 'string', minLength: 1, maxLength: 160 },
          sourceKey: { type: 'string', pattern: '^[a-f0-9]{64}$' },
        },
        required: ['previousId', 'sourceKey'],
        additionalProperties: false,
      },
    },
  },
  required: [
    ...ANIMATION_IMPORT_SCHEMA.required,
    ...ANIMATION_IMPORT_QUERY_SCHEMA.required,
  ],
};

export const ANIMATION_REIMPORT_SCHEMA = {
  ...ANIMATION_REIMPORT_PREVIEW_SCHEMA,
  properties: {
    ...ANIMATION_REIMPORT_PREVIEW_SCHEMA.properties,
    expectedLiveSourceHash: { type: 'string', pattern: '^[a-f0-9]{64}$' },
    expectedLiveModelHash: { type: 'string', pattern: '^[a-f0-9]{64}$' },
    expectedManifestHash: { type: 'string', pattern: '^[a-f0-9]{64}$' },
    expectedMorphHashes: {
      type: 'object',
      maxProperties: 256,
      propertyNames: {
        pattern: '^animations/morphs/[a-f0-9]{64}\\.morph\\.json$',
      },
      additionalProperties: {
        anyOf: [
          { type: 'string', pattern: '^[a-f0-9]{64}$' },
          { type: 'null' },
        ],
      },
    },
  },
  required: [
    ...ANIMATION_REIMPORT_PREVIEW_SCHEMA.required,
    'expectedLiveSourceHash',
    'expectedLiveModelHash',
    'expectedManifestHash',
  ],
};

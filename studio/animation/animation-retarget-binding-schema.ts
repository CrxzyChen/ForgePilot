import ANIMATION_INSTANCE_SCHEMA from '../../schemas/animation-instance.schema.json' with { type: 'json' };
const path = {
  type: 'string',
  pattern: '^animations/[a-zA-Z0-9_./-]+\\.animation\\.json$',
  maxLength: 240,
};
const hash = { type: 'string', pattern: '^[a-f0-9]{64}$' };
export const ANIMATION_RETARGET_BINDING_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: [
    'schemaVersion',
    'descriptorPath',
    'sourcePath',
    'skinId',
    'state',
    'retarget',
  ],
  properties: {
    schemaVersion: { const: '1.4.0' },
    descriptorPath: { type: 'null' },
    sourcePath: path,
    skinId: {
      type: 'string',
      pattern: '^skin:[a-z0-9][a-z0-9_./-]*$',
      maxLength: 160,
    },
    state: ANIMATION_INSTANCE_SCHEMA,
    retarget: {
      type: 'object',
      additionalProperties: false,
      required: [
        'sourcePath',
        'sourceHash',
        'targetHash',
        'profilePath',
        'profileHash',
      ],
      properties: {
        sourcePath: path,
        sourceHash: hash,
        targetHash: hash,
        profileHash: hash,
        profilePath: {
          type: 'string',
          pattern:
            '^animations/retarget/[a-z0-9][a-z0-9_-]*\\.retarget\\.json$',
          maxLength: 240,
        },
      },
    },
  },
};

const hash = { type: 'string', pattern: '^[a-f0-9]{64}$' };
const vector = {
  type: 'array',
  minItems: 3,
  maxItems: 3,
  items: { type: 'number', minimum: -1e9, maximum: 1e9 },
};
export const ANIMATION_CONSTRAINT_BINDING_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: [
    'schemaVersion',
    'sourceHash',
    'constraintPath',
    'constraintHash',
    'overrides',
  ],
  properties: {
    schemaVersion: { const: '1.0.0' },
    sourceHash: hash,
    constraintHash: hash,
    constraintPath: {
      type: 'string',
      pattern:
        '^animations/constraints/[a-z0-9][a-z0-9_-]*\\.constraints\\.json$',
      maxLength: 240,
    },
    overrides: {
      type: 'array',
      maxItems: 128,
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['id', 'target', 'pole', 'weight', 'enabled'],
        properties: {
          id: {
            type: 'string',
            pattern: '^constraint:[A-Za-z0-9_.:/-]+$',
            maxLength: 160,
          },
          target: vector,
          pole: vector,
          weight: { type: 'number', minimum: 0, maximum: 1 },
          enabled: { type: 'boolean' },
        },
      },
    },
  },
};

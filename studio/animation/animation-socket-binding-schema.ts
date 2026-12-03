const semantic = {
  type: 'string',
  maxLength: 240,
  pattern: '^[a-z][a-z0-9_-]*:[a-z0-9][a-z0-9_./-]*$',
};
const hash = { type: 'string', pattern: '^[a-f0-9]{64}$' };
export const ANIMATION_SOCKET_BINDING_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: [
    'schemaVersion',
    'ownerObjectId',
    'ownerComponentId',
    'socketPath',
    'sourceHash',
    'socketHash',
    'socketId',
    'localMatrix',
  ],
  properties: {
    schemaVersion: { const: '1.0.0' },
    ownerObjectId: semantic,
    ownerComponentId: semantic,
    socketPath: {
      type: 'string',
      maxLength: 240,
      pattern: '^animations/sockets/[a-z0-9][a-z0-9_-]*\\.sockets\\.json$',
    },
    sourceHash: hash,
    socketHash: hash,
    socketId: {
      type: 'string',
      maxLength: 160,
      pattern: '^socket:[a-z0-9][a-z0-9_./-]*$',
    },
    localMatrix: {
      type: 'array',
      minItems: 16,
      maxItems: 16,
      items: { type: 'number' },
    },
  },
};

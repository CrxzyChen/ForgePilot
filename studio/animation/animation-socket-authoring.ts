import { deferredSchemaValidator } from '../resource-validation/deferred-schema-validator.ts';
import { Ajv2020 } from 'ajv/dist/2020.js';
import { ANIMATION_SOCKET_SAMPLE_SCHEMA } from './animation-socket-command.ts';
import { parseAnimationSource } from '../resource-validation/animation-source.ts';
import { parseAnimationSocketSet } from './animation-socket-parser.ts';
import { AnimationSourceError } from '../contracts/animation-source.ts';
import { animationDiagnosticPath } from '../resource-validation/animation-diagnostic.ts';
const p = ANIMATION_SOCKET_SAMPLE_SCHEMA.properties;
export const ANIMATION_SOCKET_PREVIEW_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: [
    'path',
    'expectedSourceHash',
    'socketPath',
    'expectedSocketHash',
    'sockets',
  ],
  properties: {
    path: p.path,
    expectedSourceHash: p.expectedSourceHash,
    socketPath: p.socketPath,
    expectedSocketHash: { anyOf: [p.expectedSocketHash, { type: 'null' }] },
    sockets: { type: 'object' },
  },
};
const validate = deferredSchemaValidator(() => new Ajv2020().compile(ANIMATION_SOCKET_PREVIEW_SCHEMA));
export function previewAnimationSockets(
  input: unknown,
  read: (path: string) => { path: string; source: string; hash: string } | null,
) {
  if (!validate.validate(input))
    throw new AnimationSourceError([
      {
        code: 'ANIMATION_SOCKET_ARGUMENT',
        path: animationDiagnosticPath(validate.validate.errors?.[0]),
        message: validate.validate.errors?.[0]?.message ?? 'Invalid sockets preview.',
      },
    ]);
  const args = input as {
    path: string;
    expectedSourceHash: string;
    socketPath: string;
    expectedSocketHash: string | null;
    sockets: ReturnType<typeof parseAnimationSocketSet>;
  };
  const source = read(args.path),
    prior = read(args.socketPath);
  if (!source || source.hash !== args.expectedSourceHash)
    throw new AnimationSourceError([
      {
        code: 'ANIMATION_SOCKET_STALE',
        path: '/expectedSourceHash',
        message: 'Animation source changed.',
      },
    ]);
  if ((prior?.hash ?? null) !== args.expectedSocketHash)
    throw new AnimationSourceError([
      {
        code: 'ANIMATION_SOCKET_STALE',
        path: '/expectedSocketHash',
        message: 'Socket definition changed.',
      },
    ]);
  const sockets = parseAnimationSocketSet(
    JSON.stringify(args.sockets),
    parseAnimationSource(source.source),
  );
  return {
    path: args.socketPath,
    baseHash: prior?.hash ?? null,
    prior: prior?.source ?? null,
    content: JSON.stringify(sockets, null, 2) + '\n',
    valid: true,
    operations: [{ command: 'animation.sockets.write', input: args }],
    scope:
      'Validated definition and source revision; no rendered frame or project writes during preview.',
  };
}

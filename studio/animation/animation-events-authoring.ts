import { deferredSchemaValidator } from '../resource-validation/deferred-schema-validator.ts';
import { Ajv2020 } from 'ajv/dist/2020.js';
import { ANIMATION_EVENTS_QUERY_SCHEMA } from './animation-events-command.ts';
import { parseAnimationSource } from '../resource-validation/animation-source.ts';
import { parseAnimationEventSet } from './animation-events-parser.ts';
import { AnimationSourceError } from '../contracts/animation-source.ts';
import { animationDiagnosticPath } from '../resource-validation/animation-diagnostic.ts';
const p = ANIMATION_EVENTS_QUERY_SCHEMA.properties;
export const ANIMATION_EVENTS_PREVIEW_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: [
    'path',
    'expectedSourceHash',
    'eventPath',
    'expectedEventHash',
    'events',
  ],
  properties: {
    path: p.path,
    expectedSourceHash: p.expectedSourceHash,
    eventPath: p.eventPath,
    expectedEventHash: { anyOf: [p.expectedEventHash, { type: 'null' }] },
    events: { type: 'object' },
  },
};
const validate = deferredSchemaValidator(() => new Ajv2020().compile(ANIMATION_EVENTS_PREVIEW_SCHEMA));
export function previewAnimationEvents(
  input: unknown,
  read: (path: string) => { path: string; source: string; hash: string } | null,
) {
  if (!validate.validate(input))
    throw new AnimationSourceError([
      {
        code: 'ANIMATION_EVENTS_ARGUMENT',
        path: animationDiagnosticPath(validate.validate.errors?.[0]),
        message: validate.validate.errors?.[0]?.message ?? 'Invalid events preview.',
      },
    ]);
  const args = input as {
    path: string;
    expectedSourceHash: string;
    eventPath: string;
    expectedEventHash: string | null;
    events: ReturnType<typeof parseAnimationEventSet>;
  };
  const source = read(args.path),
    prior = read(args.eventPath);
  if (!source || source.hash !== args.expectedSourceHash)
    throw new AnimationSourceError([
      {
        code: 'ANIMATION_EVENTS_STALE',
        path: '/expectedSourceHash',
        message: 'Animation source changed.',
      },
    ]);
  if ((prior?.hash ?? null) !== args.expectedEventHash)
    throw new AnimationSourceError([
      {
        code: 'ANIMATION_EVENTS_STALE',
        path: '/expectedEventHash',
        message: 'Event definition changed.',
      },
    ]);
  const events = parseAnimationEventSet(
    JSON.stringify(args.events),
    parseAnimationSource(source.source),
  );
  return {
    path: args.eventPath,
    baseHash: prior?.hash ?? null,
    prior: prior?.source ?? null,
    content: JSON.stringify(events, null, 2) + '\n',
    valid: true,
    operations: [{ command: 'animation.events.write', input: args }],
    scope:
      'Validated definition and source revision; no rendered frame or project writes during preview.',
  };
}

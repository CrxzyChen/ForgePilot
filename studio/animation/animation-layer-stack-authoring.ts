import { deferredSchemaValidator } from '../resource-validation/deferred-schema-validator.ts';
import { Ajv2020 } from 'ajv/dist/2020.js';
import { ANIMATION_LAYER_STACK_SAMPLE_SCHEMA } from './animation-layer-stack-command.ts';
import { parseAnimationSource } from '../resource-validation/animation-source.ts';
import { parseAnimationLayerStack } from './animation-layer-stack-parser.ts';
import { AnimationSourceError } from '../contracts/animation-source.ts';
import { animationDiagnosticPath } from '../resource-validation/animation-diagnostic.ts';
const p = ANIMATION_LAYER_STACK_SAMPLE_SCHEMA.properties;
export const ANIMATION_LAYER_STACK_PREVIEW_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: [
    'path',
    'expectedSourceHash',
    'stackPath',
    'expectedStackHash',
    'stack',
  ],
  properties: {
    path: p.path,
    expectedSourceHash: p.expectedSourceHash,
    stackPath: p.stackPath,
    expectedStackHash: { anyOf: [p.expectedStackHash, { type: 'null' }] },
    stack: { type: 'object' },
  },
};
const validate = deferredSchemaValidator(() => new Ajv2020().compile(ANIMATION_LAYER_STACK_PREVIEW_SCHEMA));
export function previewAnimationLayerStack(
  input: unknown,
  read: (path: string) => { path: string; source: string; hash: string } | null,
) {
  if (!validate.validate(input))
    throw new AnimationSourceError([
      {
        code: 'ANIMATION_LAYER_STACK_ARGUMENT',
        path: animationDiagnosticPath(validate.validate.errors?.[0]),
        message: validate.validate.errors?.[0]?.message ?? 'Invalid stack preview.',
      },
    ]);
  const args = input as {
    path: string;
    expectedSourceHash: string;
    stackPath: string;
    expectedStackHash: string | null;
    stack: ReturnType<typeof parseAnimationLayerStack>;
  };
  const source = read(args.path),
    prior = read(args.stackPath);
  if (!source || source.hash !== args.expectedSourceHash)
    throw new AnimationSourceError([
      {
        code: 'ANIMATION_LAYER_STACK_STALE',
        path: '/expectedSourceHash',
        message: 'Animation source changed.',
      },
    ]);
  if ((prior?.hash ?? null) !== args.expectedStackHash)
    throw new AnimationSourceError([
      {
        code: 'ANIMATION_LAYER_STACK_STALE',
        path: '/expectedStackHash',
        message: 'Layer stack definition changed.',
      },
    ]);
  const stack = parseAnimationLayerStack(
    JSON.stringify(args.stack),
    parseAnimationSource(source.source),
  );
  return {
    path: args.stackPath,
    baseHash: prior?.hash ?? null,
    prior: prior?.source ?? null,
    content: JSON.stringify(stack, null, 2) + '\n',
    valid: true,
    operations: [{ command: 'animation.layer_stack.write', input: args }],
    scope:
      'Validated definition and source revision; no rendered frame or project writes during preview.',
  };
}

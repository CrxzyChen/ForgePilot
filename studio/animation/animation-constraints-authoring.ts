import { deferredSchemaValidator } from '../resource-validation/deferred-schema-validator.ts';
import { Ajv2020 } from 'ajv/dist/2020.js';
import { parseAnimationSource } from '../resource-validation/animation-source.ts';
import { parseAnimationConstraints } from './animation-constraints-parser.ts';
import { AnimationSourceError } from '../contracts/animation-source.ts';
import { animationDiagnosticPath } from '../resource-validation/animation-diagnostic.ts';
const hash = { type: 'string', pattern: '^[a-f0-9]{64}$' };
export const ANIMATION_CONSTRAINTS_PREVIEW_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: [
    'path',
    'expectedSourceHash',
    'constraintPath',
    'expectedConstraintHash',
    'constraints',
  ],
  properties: {
    path: { type: 'string', pattern: '^animations/.+\\.animation\\.json$' },
    expectedSourceHash: hash,
    constraintPath: {
      type: 'string',
      pattern:
        '^animations/constraints/[a-z0-9][a-z0-9_-]*\\.constraints\\.json$',
      maxLength: 240,
    },
    expectedConstraintHash: { anyOf: [hash, { type: 'null' }] },
    constraints: { type: 'object' },
  },
};
const validate = deferredSchemaValidator(() => new Ajv2020().compile(ANIMATION_CONSTRAINTS_PREVIEW_SCHEMA));
export function previewAnimationConstraints(
  input: unknown,
  read: (path: string) => { path: string; source: string; hash: string } | null,
) {
  const fail = (path: string, message: string): never => {
    throw new AnimationSourceError([
      { code: 'ANIMATION_CONSTRAINT_ARGUMENT', path, message },
    ]);
  };
  if (!validate.validate(input))
    fail(
      animationDiagnosticPath(validate.validate.errors?.[0]),
      validate.validate.errors?.[0]?.message ?? 'Invalid constraint preview',
    );
  const args = input as {
    path: string;
    expectedSourceHash: string;
    constraintPath: string;
    expectedConstraintHash: string | null;
    constraints: ReturnType<typeof parseAnimationConstraints>;
  };
  const source = read(args.path),
    prior = read(args.constraintPath);
  if (!source || source.hash !== args.expectedSourceHash)
    fail('/expectedSourceHash', 'Animation source changed');
  if ((prior?.hash ?? null) !== args.expectedConstraintHash)
    fail('/expectedConstraintHash', 'Constraint resource changed');
  const set = parseAnimationConstraints(
    JSON.stringify(args.constraints),
    parseAnimationSource(source!.source),
  );
  return {
    path: args.constraintPath,
    baseHash: prior?.hash ?? null,
    prior: prior?.source ?? null,
    content: JSON.stringify(set, null, 2) + '\n',
    valid: true,
    operations: [{ command: 'animation.constraints.write', input: args }],
    scope:
      'Revision-bound constraint definition; no writes or rendered validation during preview.',
  };
}

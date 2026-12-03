import { deferredSchemaValidator } from '../resource-validation/deferred-schema-validator.ts';
import { Ajv2020 } from 'ajv/dist/2020.js';
import { ANIMATION_MACHINE_SAMPLE_SCHEMA } from './animation-machine-command.ts';
import { parseAnimationSource } from '../resource-validation/animation-source.ts';
import { parseAnimationMachine } from './animation-machine-parser.ts';
import { AnimationSourceError } from '../contracts/animation-source.ts';
import { animationDiagnosticPath } from '../resource-validation/animation-diagnostic.ts';
const p = ANIMATION_MACHINE_SAMPLE_SCHEMA.properties;
export const ANIMATION_MACHINE_PREVIEW_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: [
    'path',
    'expectedSourceHash',
    'machinePath',
    'expectedMachineHash',
    'machine',
  ],
  properties: {
    path: p.path,
    expectedSourceHash: p.expectedSourceHash,
    machinePath: p.machinePath,
    expectedMachineHash: { anyOf: [p.expectedMachineHash, { type: 'null' }] },
    machine: { type: 'object' },
  },
};
const validate = deferredSchemaValidator(() => new Ajv2020().compile(ANIMATION_MACHINE_PREVIEW_SCHEMA));
export function previewAnimationMachine(
  input: unknown,
  read: (path: string) => { path: string; source: string; hash: string } | null,
) {
  if (!validate.validate(input))
    throw new AnimationSourceError([
      {
        code: 'ANIMATION_MACHINE_ARGUMENT',
        path: animationDiagnosticPath(validate.validate.errors?.[0]),
        message: validate.validate.errors?.[0]?.message ?? 'Invalid machine preview.',
      },
    ]);
  const args = input as {
    path: string;
    expectedSourceHash: string;
    machinePath: string;
    expectedMachineHash: string | null;
    machine: ReturnType<typeof parseAnimationMachine>;
  };
  const source = read(args.path),
    prior = read(args.machinePath);
  if (!source || source.hash !== args.expectedSourceHash)
    throw new AnimationSourceError([
      {
        code: 'ANIMATION_MACHINE_STALE',
        path: '/expectedSourceHash',
        message: 'Animation source changed.',
      },
    ]);
  if ((prior?.hash ?? null) !== args.expectedMachineHash)
    throw new AnimationSourceError([
      {
        code: 'ANIMATION_MACHINE_STALE',
        path: '/expectedMachineHash',
        message: 'Machine definition changed.',
      },
    ]);
  const machine = parseAnimationMachine(
    JSON.stringify(args.machine),
    parseAnimationSource(source.source),
  );
  return {
    path: args.machinePath,
    baseHash: prior?.hash ?? null,
    prior: prior?.source ?? null,
    content: JSON.stringify(machine, null, 2) + '\n',
    valid: true,
    operations: [{ command: 'animation.machine.write', input: args }],
    scope:
      'Validated definition and source revision; no rendered frame or project writes during preview.',
  };
}

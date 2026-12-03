import { deferredSchemaValidator } from '../resource-validation/deferred-schema-validator.ts';
import { Ajv2020 } from 'ajv/dist/2020.js';
import { ANIMATION_RETARGET_SAMPLE_SCHEMA } from './animation-retarget-command.ts';
import { parseAnimationSource } from '../resource-validation/animation-source.ts';
import { parseAnimationRetargetProfile } from './animation-retarget-parser.ts';
import { AnimationSourceError } from '../contracts/animation-source.ts';
import { animationDiagnosticPath } from '../resource-validation/animation-diagnostic.ts';
const p = ANIMATION_RETARGET_SAMPLE_SCHEMA.properties;
export const ANIMATION_RETARGET_PREVIEW_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: [
    'sourcePath',
    'targetPath',
    'profilePath',
    'expectedSourceHash',
    'expectedTargetHash',
    'expectedProfileHash',
    'profile',
  ],
  properties: {
    sourcePath: p.sourcePath,
    targetPath: p.targetPath,
    profilePath: p.profilePath,
    expectedSourceHash: p.expectedSourceHash,
    expectedTargetHash: p.expectedTargetHash,
    expectedProfileHash: { anyOf: [p.expectedProfileHash, { type: 'null' }] },
    profile: { type: 'object' },
  },
};
const validate = deferredSchemaValidator(() => new Ajv2020().compile(ANIMATION_RETARGET_PREVIEW_SCHEMA));
export function previewAnimationRetarget(
  input: unknown,
  read: (path: string) => { path: string; source: string; hash: string } | null,
) {
  const fail = (path: string, message: string): never => {
    throw new AnimationSourceError([
      { code: 'ANIMATION_RETARGET_ARGUMENT', path, message },
    ]);
  };
  if (!validate.validate(input))
    fail(
      animationDiagnosticPath(validate.validate.errors?.[0]),
      validate.validate.errors?.[0]?.message ?? 'Invalid retarget preview',
    );
  const args = input as {
    sourcePath: string;
    targetPath: string;
    profilePath: string;
    expectedSourceHash: string;
    expectedTargetHash: string;
    expectedProfileHash: string | null;
    profile: ReturnType<typeof parseAnimationRetargetProfile>;
  };
  const source = read(args.sourcePath),
    target = read(args.targetPath),
    prior = read(args.profilePath);
  if (!source || source.hash !== args.expectedSourceHash)
    fail('/expectedSourceHash', 'Source animation changed or missing');
  if (!target || target.hash !== args.expectedTargetHash)
    fail('/expectedTargetHash', 'Target animation changed or missing');
  if ((prior?.hash ?? null) !== args.expectedProfileHash)
    fail('/expectedProfileHash', 'Retarget profile changed');
  const profile = parseAnimationRetargetProfile(
    JSON.stringify(args.profile),
    parseAnimationSource(source!.source),
    parseAnimationSource(target!.source),
  );
  return {
    path: args.profilePath,
    baseHash: prior?.hash ?? null,
    prior: prior?.source ?? null,
    content: JSON.stringify(profile, null, 2) + '\n',
    valid: true,
    operations: [{ command: 'animation.retarget.write', input: args }],
    scope:
      'Revision-bound retarget profile preview; no writes, scene binding or rendered validation.',
  };
}

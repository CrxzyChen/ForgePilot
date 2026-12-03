import { deferredSchemaValidator } from '../resource-validation/deferred-schema-validator.ts';
import { Ajv2020 } from 'ajv/dist/2020.js';
import { ANIMATION_LOD_SCHEMA, selectAnimationLod, type AnimationLodPolicy } from './animation-lod.ts';
import { parseAnimationSource } from '../resource-validation/animation-source.ts';

const hash = { type: 'string', pattern: '^[a-f0-9]{64}$' };
export const ANIMATION_LOD_PATH_SCHEMA = {
  type: 'string',
  pattern: '^animations/lod/[a-z0-9][a-z0-9_-]*\\.lod\\.json$',
  maxLength: 240,
};
export const ANIMATION_LOD_PREVIEW_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: [
    'path',
    'expectedSourceHash',
    'lodPath',
    'expectedLodHash',
    'policy',
  ],
  properties: {
    path: { type: 'string', pattern: '^animations/.+\\.animation\\.json$' },
    expectedSourceHash: hash,
    lodPath: ANIMATION_LOD_PATH_SCHEMA,
    expectedLodHash: { anyOf: [hash, { type: 'null' }] },
    policy: ANIMATION_LOD_SCHEMA,
  },
};
export const ANIMATION_LOD_READ_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['lodPath', 'expectedLodHash'],
  properties: { lodPath: ANIMATION_LOD_PATH_SCHEMA, expectedLodHash: hash },
};
const ajv = new Ajv2020();
const validate = deferredSchemaValidator(() => ajv.compile(ANIMATION_LOD_PREVIEW_SCHEMA));
const validatePolicy = deferredSchemaValidator(() => ajv.compile<AnimationLodPolicy>(ANIMATION_LOD_SCHEMA));
const validateRead = deferredSchemaValidator(() => ajv.compile(ANIMATION_LOD_READ_SCHEMA));
export function readAnimationLod(
  input: unknown,
  read: (path: string) => { path: string; source: string; hash: string } | null,
) {
  if (!validateRead.validate(input))
    throw new Error('ANIMATION_LOD_ARGUMENT: invalid read arguments');
  const args = input as { lodPath: string; expectedLodHash: string };
  const file = read(args.lodPath);
  if (!file || file.hash !== args.expectedLodHash)
    throw new Error('ANIMATION_LOD_REVISION: policy resource changed');
  return {
    path: file.path,
    hash: file.hash,
    policy: parseAnimationLodPolicy(file.source),
  };
}
export function parseAnimationLodPolicy(text: string): AnimationLodPolicy {
  if (new TextEncoder().encode(text).length > 16 * 1024)
    throw new Error('ANIMATION_LOD_BUDGET: policy exceeds 16 KiB');
  const policy: unknown = JSON.parse(text);
  if (!validatePolicy.validate(policy))
    throw new Error('ANIMATION_LOD_POLICY: invalid resource shape');
  selectAnimationLod(policy, 0);
  return policy;
}
export function previewAnimationLod(
  input: unknown,
  read: (path: string) => { path: string; source: string; hash: string } | null,
) {
  if (!validate.validate(input))
    throw new Error(
      'ANIMATION_LOD_ARGUMENT: ' + ajv.errorsText(validate.validate.errors),
    );
  const args = input as {
    path: string;
    expectedSourceHash: string;
    lodPath: string;
    expectedLodHash: string | null;
    policy: AnimationLodPolicy;
  };
  const source = read(args.path),
    prior = read(args.lodPath);
  if (!source || source.hash !== args.expectedSourceHash)
    throw new Error('ANIMATION_LOD_SOURCE: animation source changed');
  if ((prior?.hash ?? null) !== args.expectedLodHash)
    throw new Error('ANIMATION_LOD_REVISION: policy resource changed');
  parseAnimationSource(source.source);
  const policy = parseAnimationLodPolicy(JSON.stringify(args.policy));
  return {
    path: args.lodPath,
    baseHash: prior?.hash ?? null,
    prior: prior?.source ?? null,
    content: JSON.stringify(policy, null, 2) + '\n',
    valid: true,
    guards: [source],
    operations: [{ command: 'animation.lod.write', input: args }],
    scope:
      'Revision-bound policy resource only; no scene binding or renderer activation.',
  };
}

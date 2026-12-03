import { deferredSchemaValidator } from '../resource-validation/deferred-schema-validator.ts';
import { Ajv2020 } from 'ajv/dist/2020.js';
import { ANIMATION_BONE_LOD_INSPECT_SCHEMA, inspectAnimationBoneLod } from './animation-bone-lod-command.ts';
import type { AnimationDependencyReader } from './animation-project-dependencies.ts';
import { assertAnimationSourcePath } from './animation-source-path.ts';

const hash = { type: 'string', pattern: '^[a-f0-9]{64}$' };
const path = {
  type: 'string',
  pattern: '^animations/lod/[a-z0-9][a-z0-9_-]*\\.bone-lod\\.json$',
  maxLength: 240,
};
const id = {
  type: 'string',
  pattern: '^bone-lod:[a-z0-9][a-z0-9_./-]*$',
  maxLength: 160,
};
export const ANIMATION_BONE_LOD_PREVIEW_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['resourcePath', 'expectedResourceHash', 'id', 'inspection'],
  properties: {
    resourcePath: path,
    expectedResourceHash: { anyOf: [hash, { type: 'null' }] },
    id,
    inspection: ANIMATION_BONE_LOD_INSPECT_SCHEMA,
  },
};
export const ANIMATION_BONE_LOD_READ_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['resourcePath', 'expectedResourceHash'],
  properties: { resourcePath: path, expectedResourceHash: hash },
};
const resourceSchema = {
  type: 'object',
  additionalProperties: false,
  required: ['schemaVersion', 'id', 'inspection', 'guards'],
  properties: {
    schemaVersion: { const: '1.0.0' },
    id,
    inspection: ANIMATION_BONE_LOD_INSPECT_SCHEMA,
    guards: {
      type: 'array',
      minItems: 1,
      maxItems: 4096,
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['path', 'sha256'],
        properties: { path: { type: 'string', maxLength: 512 }, sha256: hash },
      },
    },
  },
};
const ajv = new Ajv2020(),
  validatePreview = deferredSchemaValidator(() => ajv.compile(ANIMATION_BONE_LOD_PREVIEW_SCHEMA)),
  validateRead = deferredSchemaValidator(() => ajv.compile(ANIMATION_BONE_LOD_READ_SCHEMA)),
  validateResource = deferredSchemaValidator(() => ajv.compile(resourceSchema));
type Inspection = {
  path: string;
  expectedSourceHash: string;
  skeletonId: string;
  keepBoneIds: string[];
  maxPositionError: number;
  sampleStepTicks: number;
};
type Resource = {
  schemaVersion: '1.0.0';
  id: string;
  inspection: Inspection;
  guards: { path: string; sha256: string }[];
};

export function parseAnimationBoneLodResource(text: string): Resource {
  if (new TextEncoder().encode(text).length > 1024 * 1024)
    throw Error('ANIMATION_BONE_LOD_BUDGET: recipe exceeds 1 MiB');
  const value: unknown = JSON.parse(text);
  if (!validateResource.validate(value))
    throw Error('ANIMATION_BONE_LOD_RESOURCE: invalid recipe');
  const resource = value as Resource;
  assertAnimationSourcePath(resource.inspection.path);
  const paths = new Set<string>();
  for (const guard of resource.guards) {
    if (
      paths.has(guard.path) ||
      /[\\:]/.test(guard.path) ||
      guard.path.split('/').some((p) => !p || p === '.' || p === '..') ||
      !(
        guard.path === resource.inspection.path ||
        guard.path === 'assets/asset-manifest.json' ||
        /^models\/.+\.model\.json$/.test(guard.path)
      )
    )
      throw Error(
        'ANIMATION_BONE_LOD_RESOURCE: unsafe or duplicate dependency',
      );
    paths.add(guard.path);
  }
  return resource;
}
export function previewAnimationBoneLod(
  input: unknown,
  read: AnimationDependencyReader,
) {
  if (!validatePreview.validate(input))
    throw Error('ANIMATION_BONE_LOD_ARGUMENT: invalid preview input');
  const args = input as {
    resourcePath: string;
    expectedResourceHash: string | null;
    id: string;
    inspection: Inspection;
  };
  assertAnimationSourcePath(args.inspection.path);
  const prior = read(args.resourcePath);
  if ((prior?.hash ?? null) !== args.expectedResourceHash)
    throw Error('ANIMATION_BONE_LOD_STALE: recipe changed');
  const report = inspectAnimationBoneLod(args.inspection, read);
  if (!report.accepted)
    throw Error(
      'ANIMATION_BONE_LOD_QUALITY: measured position error exceeds limit',
    );
  const resource = parseAnimationBoneLodResource(
    JSON.stringify({
      schemaVersion: '1.0.0',
      id: args.id,
      inspection: args.inspection,
      guards: report.guards,
    }),
  );
  const guards = report.guards.map((g) => {
    const file = read(g.path);
    if (!file || file.hash !== g.sha256)
      throw Error('ANIMATION_BONE_LOD_STALE: dependency changed');
    return file;
  });
  return {
    path: args.resourcePath,
    prior: prior?.source ?? null,
    content: JSON.stringify(resource, null, 2) + '\n',
    guards,
    report,
    operations: [{ command: 'animation.bone_lod.write', input: args }],
    scope:
      'Revision-pinned derivation recipe only. No authored source replacement, scene binding or renderer activation.',
  };
}
export function readAnimationBoneLod(
  input: unknown,
  read: AnimationDependencyReader,
) {
  if (!validateRead.validate(input))
    throw Error('ANIMATION_BONE_LOD_ARGUMENT: invalid read input');
  const args = input as { resourcePath: string; expectedResourceHash: string };
  const file = read(args.resourcePath);
  if (!file || file.hash !== args.expectedResourceHash)
    throw Error('ANIMATION_BONE_LOD_STALE: recipe changed');
  const resource = parseAnimationBoneLodResource(file.source);
  for (const guard of resource.guards)
    if (read(guard.path)?.hash !== guard.sha256)
      throw Error('ANIMATION_BONE_LOD_STALE: dependency changed');
  const report = inspectAnimationBoneLod(resource.inspection, read);
  if (JSON.stringify(report.guards) !== JSON.stringify(resource.guards))
    throw Error('ANIMATION_BONE_LOD_STALE: dependency set changed');
  if (!report.accepted)
    throw Error('ANIMATION_BONE_LOD_QUALITY: recipe no longer accepted');
  if (read(args.resourcePath)?.hash !== file.hash)
    throw Error('ANIMATION_BONE_LOD_STALE: recipe changed during inspection');
  return { path: file.path, hash: file.hash, resource, report };
}
